/**
 * 全局 Web Audio 管理器（单例）。
 *
 * - 全站唯一允许创建 AudioContext / 解码 / 播放音频的位置，组件不得自行 new Audio()。
 * - 首次用户手势前不创建上下文（满足浏览器自动播放策略）；之后按需恢复。
 * - BGM 使用独立循环 BufferSource + 包络 GainNode 交叉淡入淡出；SFX 走并发 BufferSource。
 * - 设置变更只调整 GainNode（无爆音斜坡），并持久化到 localStorage。
 */
import { resolveAssetUrl } from '../net/endpoints';
import {
  clampVolume,
  loadAudioSettings,
  persistAudioSettings,
  type AudioSettings,
} from './audio-settings';
import { BGM_CATALOG, SFX_CATALOG, SFX_GAIN, type BgmTrack, type SfxName } from './cues';

export interface AudioSnapshot extends AudioSettings {
  unlocked: boolean;
  bgmTrack: BgmTrack | null;
  /** 已解码并缓存成功的资源数（调试用） */
  decodedCount: number;
}

type AudioContextCtor = new () => AudioContext;
type WindowWithWebkitAudio = Window & { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as WindowWithWebkitAudio;
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

class AudioManager {
  // 注意：字段顺序即生产构建（esbuild 会提升字段初始化）的真执行顺序。
  // 首个 snapshot 依赖 settings/unlocked/currentTrack/buffers，必须全部先初始化，再声明 snapshot。
  private settings: AudioSettings = loadAudioSettings();
  private readonly listeners = new Set<() => void>();
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly pending = new Map<string, Promise<AudioBuffer | null>>();
  private readonly failed = new Set<string>();
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private installed = false;
  private unlocked = false;
  private desiredTrack: BgmTrack | null = null;
  private currentTrack: BgmTrack | null = null;
  private source: AudioBufferSourceNode | null = null;
  private envelope: GainNode | null = null;
  private playToken = 0;
  private socketToken = 0;
  private sfxToken = 0;
  private snapshot: AudioSnapshot = this.makeSnapshot();

  // —— React useSyncExternalStore 接口（箭头函数保持 this 绑定） ——
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): AudioSnapshot => this.snapshot;

  readonly getServerSnapshot = (): AudioSnapshot => this.snapshot;

  private makeSnapshot(): AudioSnapshot {
    return {
      ...this.settings,
      unlocked: this.unlocked,
      bgmTrack: this.currentTrack,
      decodedCount: this.buffers.size,
    };
  }

  private emit(): void {
    this.snapshot = this.makeSnapshot();
    for (const listener of this.listeners) listener();
  }

  /** 在 App 根挂载一次：任意点击/按键都会解锁 WebAudio。幂等。 */
  install(): void {
    if (this.installed || typeof window === 'undefined') return;
    this.installed = true;
    const unlock = (event: Event): void => {
      void this.unlock();
      if (event.type !== 'pointerdown') return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const control = target.closest('button, [role="button"], a[href], input[type="range"]');
      if (!control) return;
      if (control instanceof HTMLButtonElement && control.disabled) return;
      if (control.getAttribute('aria-disabled') === 'true') return;
      this.playSfx('ui.click');
    };
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, { capture: true });
    window.addEventListener('touchstart', unlock, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      const ctx = this.ctx;
      if (!ctx) return;
      if (document.visibilityState === 'hidden') {
        void ctx.suspend().catch(() => undefined);
      } else if (this.unlocked) {
        void ctx.resume().catch(() => undefined);
      }
    });
  }

  private async unlock(): Promise<void> {
    try {
      if (!this.ctx) {
        const Ctor = getAudioContextCtor();
        if (!Ctor) return;
        const ctx = new Ctor();
        this.ctx = ctx;
        this.masterGain = ctx.createGain();
        this.bgmGain = ctx.createGain();
        this.sfxGain = ctx.createGain();
        this.bgmGain.connect(this.masterGain);
        this.sfxGain.connect(this.masterGain);
        this.masterGain.connect(ctx.destination);
        this.applyGainsToNodes(0);
      }
      const ctx = this.ctx;
      if (!ctx) return;
      if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined);
      if (ctx.state !== 'running') return;
      if (!this.unlocked) {
        this.unlocked = true;
        this.emit();
        // 手势后就绪：预解码高频 UI 音效，首次点击即可发声。
        for (const name of ['ui.click', 'ui.success', 'ui.notify', 'ui.error'] as SfxName[]) {
          void this.loadBuffer(SFX_CATALOG[name]);
        }
      }
      if (this.desiredTrack && this.currentTrack === null) this.startTrack(this.desiredTrack);
    } catch {
      // 无音频设备 / 被浏览器策略拦截时静默降级，游戏流程不受影响。
    }
  }

  /** 场景绑定：capital 播放主城 BGM，battle 播放征战 BGM。 */
  setScene(scene: 'capital' | 'battle'): void {
    this.playBgm(scene === 'capital' ? 'capital' : 'campaign');
  }

  playBgm(track: BgmTrack): void {
    this.desiredTrack = track;
    if (!this.unlocked || !this.ctx) return;
    if (this.currentTrack === track && this.source) return;
    this.startTrack(track);
  }

  private startTrack(track: BgmTrack): void {
    const ctx = this.ctx;
    const bgmBus = this.bgmGain;
    if (!ctx || !bgmBus) return;
    const token = ++this.playToken;
    this.stopSource(0.35);
    this.currentTrack = null;
    this.emit();
    void this.loadBuffer(BGM_CATALOG[track])
      .then((buffer) => {
        if (!buffer || token !== this.playToken || !this.unlocked || this.ctx !== ctx) return;
        if (this.desiredTrack !== track) return;
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        const envelope = ctx.createGain();
        source.connect(envelope);
        envelope.connect(bgmBus);
        const now = ctx.currentTime;
        envelope.gain.setValueAtTime(0.0001, now);
        envelope.gain.exponentialRampToValueAtTime(1, now + 0.6);
        source.start(now);
        this.source = source;
        this.envelope = envelope;
        this.currentTrack = track;
        this.emit();
      })
      .catch(() => undefined);
  }

  private stopSource(fadeSec: number): void {
    const ctx = this.ctx;
    const source = this.source;
    const envelope = this.envelope;
    this.source = null;
    this.envelope = null;
    if (!ctx || !source) return;
    try {
      const now = ctx.currentTime;
      if (envelope) {
        envelope.gain.cancelScheduledValues(now);
        envelope.gain.setValueAtTime(Math.max(0.0001, envelope.gain.value), now);
        envelope.gain.exponentialRampToValueAtTime(0.0001, now + fadeSec);
      }
      source.stop(now + fadeSec + 0.03);
    } catch {
      // 已停止的 source 再次 stop 会抛错，忽略即可。
    }
  }

  private loadBuffer(path: string): Promise<AudioBuffer | null> {
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve(null);
    const cached = this.buffers.get(path);
    if (cached) return Promise.resolve(cached);
    const inflight = this.pending.get(path);
    if (inflight) return inflight;
    if (this.failed.has(path)) return Promise.resolve(null);
    const task = fetch(resolveAssetUrl(path), { method: 'GET' })
      .then((response) => {
        if (!response.ok) throw new Error(`audio HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => {
        this.buffers.set(path, buffer);
        this.pending.delete(path);
        this.emit();
        return buffer;
      })
      .catch(() => {
        this.failed.add(path);
        this.pending.delete(path);
        return null;
      });
    this.pending.set(path, task);
    return task;
  }

  /** 单次音效；未解锁时为空操作，资源缺失/解码失败静默忽略。 */
  playSfx(name: SfxName): void {
    const ctx = this.ctx;
    const sfxBus = this.sfxGain;
    if (!ctx || !sfxBus || !this.unlocked || ctx.state !== 'running') return;
    if (this.settings.muted || this.settings.sfxVolume <= 0) return;
    const path = SFX_CATALOG[name];
    const ticket = ++this.sfxToken;
    void this.loadBuffer(path).then((buffer) => {
      if (!buffer || ticket < this.sfxToken - 12) return; // 极端连点时限流，避免 30 个源同时启动
      if (!this.ctx || this.ctx.state !== 'running' || this.settings.muted || this.settings.sfxVolume <= 0) return;
      try {
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        const gain = this.ctx.createGain();
        gain.gain.value = SFX_GAIN[name];
        source.connect(gain);
        gain.connect(sfxBus);
        source.start();
      } catch {
        // 忽略瞬时资源错误
      }
    });
  }

  private effectiveMaster(settings: AudioSettings): number {
    return settings.muted ? 0 : 1;
  }

  private applyGainsToNodes(rampSec = 0.08): void {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain || !this.bgmGain || !this.sfxGain) return;
    const now = ctx.currentTime;
    const set = (param: AudioParam, value: number): void => {
      param.cancelScheduledValues(now);
      param.setTargetAtTime(value, now, Math.max(0.005, rampSec / 3));
    };
    set(this.masterGain.gain, this.effectiveMaster(this.settings));
    set(this.bgmGain.gain, this.settings.bgmVolume);
    set(this.sfxGain.gain, this.settings.sfxVolume);
  }

  setBgmVolume(value: number): void {
    this.updateSettings({ ...this.settings, bgmVolume: clampVolume(value, this.settings.bgmVolume) });
  }

  setSfxVolume(value: number): void {
    this.updateSettings({ ...this.settings, sfxVolume: clampVolume(value, this.settings.sfxVolume) });
  }

  setMuted(muted: boolean): void {
    this.updateSettings({ ...this.settings, muted });
  }

  toggleMuted(): void {
    this.setMuted(!this.settings.muted);
  }

  private updateSettings(next: AudioSettings): void {
    this.settings = next;
    persistAudioSettings(next);
    this.applyGainsToNodes();
    this.emit();
  }

  /** 测试/热更新使用：释放全部音频资源并复位。 */
  dispose(): void {
    this.playToken += 1;
    this.stopSource(0.01);
    this.currentTrack = null;
    const ctx = this.ctx;
    this.ctx = null;
    this.masterGain = null;
    this.bgmGain = null;
    this.sfxGain = null;
    this.unlocked = false;
    this.installed = false;
    this.buffers.clear();
    this.pending.clear();
    this.failed.clear();
    if (ctx) void ctx.close().catch(() => undefined);
    this.emit();
  }
}

export const audioManager = new AudioManager();
export type { AudioSettings };
