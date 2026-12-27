/**
 * 基于 goldfire/howler.js 的全局游戏音频管理器（单例）。
 *
 * - 严格使用 Howl / Howler 驱动 BGM 与 SFX：
 *   - BGM 采用 WebAudio（html5: false）实现采样级无缝循环 + 3 层战斗分层（base / tension / release）+ Cut-in -6 dB duck（80ms 压低 / 250ms 恢复）；
 *   - Stinger（stinger.victory / stinger.defeat）独立非循环播放并压低 BGM；
 *   - SFX 采用 sfx_v2 预加载并发池 + rate() 音高微调 + 延迟节拍编排，支持 395 武将“起手 → 爆发 → 命中”三段音效；
 * - 设置变更实时同步至 Howler 全局静音与各通道音量，并持久化到 localStorage。
 */
import { Howl, Howler } from 'howler';
import { resolveAssetUrl } from '../net/endpoints';
import { getClassicBgmUrl, type ClassicBgmKey } from '../lib/p7-assets';
import {
  clampVolume,
  loadAudioSettings,
  persistAudioSettings,
  type AudioSettings,
} from './audio-settings';
import {
  BATTLE_BGM_LAYERS,
  BGM_CATALOG,
  LEGACY_SFX_GAIN,
  SFX_CATALOG,
  SFX_GAIN,
  STINGER_CATALOG,
  VOICE_BUS_RESERVATION,
  VOICE_CUE_CATALOG,
  legacyBattleSfxPath,
  legacySfxSourceFromCueName,
  resolveVoiceCueAsset,
  type BattleBgmLayer,
  type BgmTrack,
  type ClassicBgmTrack,
  type ScheduledSfxCue,
  type SfxCueName,
  type SfxName,
  type StingerTrack,
  type VoiceCueCatalog,
  type VoiceLineCue,
} from './cues';

export const CUTIN_DUCK_DB = -6;
export const CUTIN_DUCK_GAIN = Math.pow(10, CUTIN_DUCK_DB / 20);
export const CUTIN_DUCK_ATTACK_MS = 80;
export const CUTIN_DUCK_RELEASE_MS = 250;

export type AudioChannel = 'bgm' | 'battle' | 'ui';

/** 按 cues 命名前缀分流音效通道：ui.* → 界面音效，stinger.* → 背景音乐，其余（battle.*）→ 战斗音效。 */
export function sfxChannel(name: SfxName | string): AudioChannel {
  if (name.startsWith('stinger.')) return 'bgm';
  if (name.startsWith('ui.')) return 'ui';
  return 'battle';
}

export interface AudioSnapshot extends AudioSettings {
  unlocked: boolean;
  bgmTrack: BgmTrack | null;
  /** Ch.79 原版经典 BGM 当前曲目（与 v2 分层战斗 BGM 互斥；未播放时为 null）。 */
  classicBgmTrack: ClassicBgmTrack | null;
  battleLayer: BattleBgmLayer;
  bgmDucked: boolean;
  /** 已创建并缓存的 Howl 音源数量（调试用） */
  decodedCount: number;
}

export interface PlaySfxOptions {
  delayMs?: number;
  volumeScale?: number;
  playbackRate?: number;
}

export interface AudioManagerOptions {
  readonly voiceCatalog?: VoiceCueCatalog;
  readonly createVoiceHowl?: (options: ConstructorParameters<typeof Howl>[0]) => Howl;
}

interface ActiveVoicePlayback {
  readonly cueId: string;
  readonly howl: Howl;
  readonly soundId: number;
  readonly volumeScale: number;
  pausedByVisibility: boolean;
}

export class AudioManager {
  private settings: AudioSettings = loadAudioSettings();
  private readonly voiceCatalog: VoiceCueCatalog;
  private readonly createVoiceHowl?: (
    options: ConstructorParameters<typeof Howl>[0],
  ) => Howl;
  private readonly listeners = new Set<() => void>();
  private readonly sfxHowls = new Map<SfxCueName, Howl>();
  private readonly bgmHowls = new Map<BgmTrack, Howl>();
  private readonly stingerHowls = new Map<StingerTrack, Howl>();
  private readonly voiceHowls = new Map<string, Howl>();
  private readonly unavailableVoiceCueIds = new Set<string>();
  private readonly activeVoices: ActiveVoicePlayback[] = [];
  private readonly voiceTimers = new Set<number>();
  private readonly duckSources = new Set<string>();
  private readonly duckTimers = new Map<string, number>();
  private classicBgmHowl: Howl | null = null;
  private classicBgmTrack: ClassicBgmTrack | null = null;
  private readonly scheduledTimers = new Set<number>();
  private installed = false;
  private unlocked = false;
  private desiredTrack: BgmTrack | null = null;
  private currentTrack: BgmTrack | null = null;
  private lastScene: 'capital' | 'campaign' | 'battle' = 'capital';
  private currentBgmId: number | null = null;
  private battleLayer: BattleBgmLayer = 'base';
  private bgmDucked = false;
  private snapshot: AudioSnapshot = this.makeSnapshot();

  constructor(options: AudioManagerOptions = {}) {
    this.voiceCatalog = options.voiceCatalog ?? VOICE_CUE_CATALOG;
    this.createVoiceHowl = options.createVoiceHowl;
  }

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
      classicBgmTrack: this.classicBgmTrack,
      battleLayer: this.battleLayer,
      bgmDucked: this.bgmDucked,
      decodedCount:
        this.sfxHowls.size +
        this.bgmHowls.size +
        this.stingerHowls.size +
        this.voiceHowls.size +
        (this.classicBgmHowl ? 1 : 0),
    };
  }

  private emit(): void {
    this.snapshot = this.makeSnapshot();
    for (const listener of this.listeners) listener();
  }

  private effectiveBgmVolume(): number {
    if (this.settings.muted) return 0;
    return this.settings.bgmVolume * (this.bgmDucked ? CUTIN_DUCK_GAIN : 1);
  }

  private channelVolumeFor(name: SfxCueName): number {
    const channel = sfxChannel(name);
    if (channel === 'ui') return this.settings.uiSfxVolume;
    if (channel === 'bgm') return this.settings.bgmVolume;
    return this.settings.battleSfxVolume;
  }

  /** 原版战斗音效（`legacy.*`）统一走显式默认增益；v2 音效查 SFX_GAIN。 */
  private sfxGainFor(name: SfxCueName): number {
    if (name.startsWith('legacy.')) return LEGACY_SFX_GAIN;
    return SFX_GAIN[name as SfxName] ?? 0.8;
  }

  private activeBattleLayerTracks(): BgmTrack[] {
    if (this.currentTrack !== 'battle') return [];
    if (this.battleLayer === 'release') return ['battle.tension', 'battle.release'];
    if (this.battleLayer === 'tension') return ['battle.tension'];
    return [];
  }

  /** 在 App 根挂载一次：初始化 Howler、尝试立即解锁并监听用户交互。幂等。 */
  install(): void {
    if (this.installed || typeof window === 'undefined') return;
    this.installed = true;

    Howler.autoUnlock = true;
    Howler.mute(this.settings.muted);

    // Android WebView 开启 setMediaPlaybackRequiresUserGesture(false) 时可直接解锁起播
    this.markUnlockedAndSync();

    const handleGesture = (event: Event): void => {
      this.markUnlockedAndSync();
      if (event.type !== 'pointerdown') return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const control = target.closest('button, [role="button"], a[href], input[type="range"]');
      if (!control) return;
      if (control instanceof HTMLButtonElement && control.disabled) return;
      if (control.getAttribute('aria-disabled') === 'true') return;
      this.playSfx('ui.click');
    };

    window.addEventListener('pointerdown', handleGesture, { capture: true, passive: true });
    window.addEventListener('touchend', handleGesture, { capture: true, passive: true });
    window.addEventListener('click', handleGesture, { capture: true, passive: true });
    window.addEventListener('keydown', handleGesture, { capture: true });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        if (this.currentTrack) {
          this.bgmHowls.get(this.currentTrack)?.pause();
          for (const overlay of this.activeBattleLayerTracks()) {
            this.bgmHowls.get(overlay)?.pause();
          }
        }
        if (this.classicBgmHowl) {
          try {
            this.classicBgmHowl.pause();
          } catch {
            // ignore
          }
        }
        this.pauseVoicesForVisibility();
      } else if (this.unlocked && !this.settings.muted) {
        this.resumeVoicesForVisibility();
        if (this.currentTrack) {
          const howl = this.bgmHowls.get(this.currentTrack);
          if (howl && !howl.playing()) {
            this.currentBgmId = howl.play(this.currentBgmId ?? undefined);
          }
          for (const overlay of this.activeBattleLayerTracks()) {
            const oh = this.bgmHowls.get(overlay);
            if (oh && !oh.playing()) oh.play();
          }
        } else if (this.classicBgmTrack && this.classicBgmHowl) {
          try {
            if (!this.classicBgmHowl.playing()) {
              this.classicBgmHowl.play();
            }
          } catch {
            // ignore
          }
        }
      } else {
        this.releasePausedVoices();
      }
    });
  }

  private markUnlockedAndSync(): void {
    try {
      if (Howler.ctx && Howler.ctx.state === 'suspended') {
        void Howler.ctx.resume().catch(() => undefined);
      }
    } catch {
      // 无 WebAudio 环境安全忽略
    }
    if (!this.unlocked) {
      this.unlocked = true;
      for (const name of [
        'ui.click',
        'ui.success',
        'ui.notify',
        'ui.error',
        'battle.cast.blade',
        'battle.hit',
        'battle.crit',
        'battle.ultimate.cast',
      ] as SfxName[]) {
        this.ensureSfxHowl(name);
      }
      this.emit();
    }
    if (this.desiredTrack && this.currentTrack !== this.desiredTrack) {
      this.startTrack(this.desiredTrack);
    } else if (this.classicBgmTrack && !this.desiredTrack && !this.classicBgmHowl) {
      this.startClassicBgmTrack(this.classicBgmTrack);
    }
  }

  private ensureBgmHowl(track: BgmTrack): Howl | null {
    if (typeof window === 'undefined') return null;
    const cached = this.bgmHowls.get(track);
    if (cached) return cached;
    const isStinger = track === 'stinger.victory' || track === 'stinger.defeat';
    try {
      const howl = new Howl({
        src: [resolveAssetUrl(BGM_CATALOG[track])],
        format: ['mp3'],
        loop: !isStinger,
        html5: false,
        preload: true,
        volume: 0,
      });
      this.bgmHowls.set(track, howl);
      this.emit();
      return howl;
    } catch {
      return null;
    }
  }

  private ensureStingerHowl(stinger: StingerTrack): Howl | null {
    if (typeof window === 'undefined') return null;
    const cached = this.stingerHowls.get(stinger);
    if (cached) return cached;
    try {
      const howl = new Howl({
        src: [resolveAssetUrl(STINGER_CATALOG[stinger])],
        format: ['mp3'],
        loop: false,
        html5: false,
        preload: true,
        volume: this.settings.muted ? 0 : this.settings.bgmVolume,
      });
      this.stingerHowls.set(stinger, howl);
      this.emit();
      return howl;
    } catch {
      return null;
    }
  }

  private ensureSfxHowl(name: SfxCueName): Howl | null {
    if (typeof window === 'undefined') return null;
    const cached = this.sfxHowls.get(name);
    if (cached) return cached;
    let assetPath: string | undefined;
    if (name.startsWith('legacy.')) {
      const source = legacySfxSourceFromCueName(name);
      assetPath = source ? legacyBattleSfxPath(source) ?? undefined : undefined;
    } else {
      assetPath = SFX_CATALOG[name as SfxName];
    }
    if (!assetPath) return null;
    try {
      const howl = new Howl({
        src: [resolveAssetUrl(assetPath)],
        format: ['mp3'],
        preload: true,
        pool: 8,
        volume: this.sfxGainFor(name),
      });
      this.sfxHowls.set(name, howl);
      return howl;
    } catch {
      return null;
    }
  }

  /** Ch.78 VO：只接受注册表中的 cueId，运行时再校验资源路径；不存在时零 Howl 创建。 */
  private ensureVoiceHowl(cueId: string): Howl | null {
    if (typeof window === 'undefined') return null;
    if (this.unavailableVoiceCueIds.has(cueId)) return null;
    const asset = resolveVoiceCueAsset(cueId, this.voiceCatalog);
    if (!asset) {
      this.unavailableVoiceCueIds.add(cueId);
      return null;
    }
    const cached = this.voiceHowls.get(cueId);
    if (cached) return cached;
    try {
      let howlRef: Howl | null = null;
      let failedSync = false;
      const howlOptions: ConstructorParameters<typeof Howl>[0] = {
        src: [resolveAssetUrl(asset.assetPath)],
        format: ['mp3'],
        preload: true,
        pool: VOICE_BUS_RESERVATION.maxConcurrent,
        volume: this.settings.battleSfxVolume,
        onend: (soundId: number) => {
          if (howlRef) this.finishVoicePlayback(howlRef, soundId);
        },
        onstop: (soundId: number) => {
          if (howlRef) this.finishVoicePlayback(howlRef, soundId);
        },
        onloaderror: () => {
          if (howlRef) this.discardUnavailableVoice(cueId, howlRef);
          else failedSync = true;
        },
        onplayerror: () => {
          if (howlRef) this.discardUnavailableVoice(cueId, howlRef);
          else failedSync = true;
        },
      };
      const howl = this.createVoiceHowl
        ? this.createVoiceHowl(howlOptions)
        : new Howl(howlOptions);
      howlRef = howl;
      if (failedSync) {
        this.discardUnavailableVoice(cueId, howl);
        return null;
      }
      this.voiceHowls.set(cueId, howl);
      return howl;
    } catch {
      this.unavailableVoiceCueIds.add(cueId);
      return null;
    }
  }

  private voiceVolumeFor(volumeScale: number): number {
    return Math.min(1, Math.max(0, this.settings.battleSfxVolume * volumeScale));
  }

  private finishVoicePlayback(howl: Howl, soundId: number): void {
    const index = this.activeVoices.findIndex(
      (entry) => entry.howl === howl && entry.soundId === soundId,
    );
    if (index < 0) return;
    this.activeVoices.splice(index, 1);
    if (this.activeVoices.length === 0) this.releaseBgmDuck('voice');
  }

  private discardUnavailableVoice(cueId: string, howl: Howl): void {
    this.unavailableVoiceCueIds.add(cueId);
    if (this.voiceHowls.get(cueId) === howl) this.voiceHowls.delete(cueId);
    for (let index = this.activeVoices.length - 1; index >= 0; index -= 1) {
      const entry = this.activeVoices[index];
      if (entry?.howl !== howl) continue;
      this.activeVoices.splice(index, 1);
      try {
        howl.stop(entry.soundId);
      } catch {
        // 失败音源直接淘汰，避免重复 404/解码失败。
      }
    }
    try {
      howl.unload();
    } catch {
      // ignore
    }
    if (this.activeVoices.length === 0) this.releaseBgmDuck('voice');
  }

  private pauseVoicesForVisibility(): void {
    for (const entry of this.activeVoices) {
      try {
        if (!entry.howl.playing(entry.soundId)) continue;
        entry.pausedByVisibility = true;
        entry.howl.pause(entry.soundId);
      } catch {
        // ignore
      }
    }
  }

  private releasePausedVoices(): void {
    let removed = false;
    for (let index = this.activeVoices.length - 1; index >= 0; index -= 1) {
      const entry = this.activeVoices[index];
      if (!entry?.pausedByVisibility) continue;
      this.activeVoices.splice(index, 1);
      removed = true;
      try {
        entry.howl.stop(entry.soundId);
      } catch {
        // ignore
      }
    }
    if (removed && this.activeVoices.length === 0) {
      this.releaseBgmDuck('voice');
    }
  }

  private resumeVoicesForVisibility(): void {
    const entries = [...this.activeVoices];
    for (const entry of entries) {
      if (!entry.pausedByVisibility) continue;
      try {
        const result = entry.howl.play(entry.soundId);
        entry.pausedByVisibility = false;
        if (typeof result === 'number' && !Number.isFinite(result)) {
          this.finishVoicePlayback(entry.howl, entry.soundId);
        }
      } catch {
        entry.pausedByVisibility = false;
        this.finishVoicePlayback(entry.howl, entry.soundId);
      }
    }
    if (this.activeVoices.length === 0) {
      this.releaseBgmDuck('voice');
    }
  }

  setScene(scene: 'capital' | 'campaign' | 'battle'): void {
    this.lastScene = scene;
    if (scene !== 'battle') this.stopVoice();
    if (scene === 'battle') {
      this.playBgm('battle');
    } else if (scene === 'campaign') {
      this.playBgm('campaign');
    } else {
      this.playBgm('capital');
    }
  }

  /** 从经典怀旧配乐切回当前场景的现代分层配乐。 */
  resumeSceneBgm(): void {
    this.setScene(this.lastScene);
  }

  playBgm(track: BgmTrack): void {
    this.stopClassicBgmInternal(240);
    this.desiredTrack = track;
    if (track !== 'battle') {
      this.stopBattleOverlays(240);
      this.battleLayer = 'base';
    }
    if (!this.unlocked) {
      this.currentTrack = track;
      this.emit();
      return;
    }
    if (this.currentTrack === track && this.bgmHowls.get(track)?.playing()) return;
    this.startTrack(track);
  }

  /**
   * 切换战斗 BGM 分层（base / tension / release）。
   * 仅通过增益淡入淡出叠加同步层，保持小节相位一致。
   */
  setBattleLayer(layer: BattleBgmLayer): void {
    const prev = this.battleLayer;
    this.battleLayer = layer;
    if (this.currentTrack !== 'battle') {
      if (prev !== layer) this.emit();
      return;
    }
    const targetVol = this.effectiveBgmVolume();
    const baseHowl = this.bgmHowls.get('battle');
    const baseSeek = baseHowl && typeof baseHowl.seek() === 'number' ? (baseHowl.seek() as number) : 0;

    for (const overlayLayer of ['tension', 'release'] as const) {
      const overlayTrack = BATTLE_BGM_LAYERS[overlayLayer];
      const shouldPlay =
        (overlayLayer === 'tension' && (layer === 'tension' || layer === 'release')) ||
        (overlayLayer === 'release' && layer === 'release');
      const howl = shouldPlay ? this.ensureBgmHowl(overlayTrack) : this.bgmHowls.get(overlayTrack);
      if (!howl) continue;
      try {
        if (shouldPlay) {
          if (!howl.playing()) {
            const id = howl.play();
            if (baseSeek > 0) howl.seek(baseSeek, id);
            howl.fade(0, targetVol, 320, id);
          } else {
            howl.fade(howl.volume(), targetVol, 280);
          }
        } else if (howl.playing()) {
          howl.fade(howl.volume(), 0, 280);
          if (typeof window !== 'undefined') {
            window.setTimeout(() => {
              if (!this.activeBattleLayerTracks().includes(overlayTrack)) {
                howl.stop();
              }
            }, 320);
          }
        }
      } catch {
        // 静默容错
      }
    }
    this.emit();
  }

  /** Cut-in / 绝技演出时将 BGM 组压低 -6 dB（80ms 压低 / 250ms 恢复）。 */
  duckBgm(holdMs?: number): void {
    this.holdBgmDuck('cutin', holdMs);
  }

  /** 恢复被 Cut-in 压低的 BGM 音量（250ms 淡回）。 */
  unduckBgm(): void {
    this.releaseBgmDuck('cutin');
  }

  private holdBgmDuck(source: string, holdMs?: number): void {
    this.clearBgmDuckTimer(source);
    this.duckSources.add(source);
    this.syncBgmDuckState();
    if (typeof holdMs === 'number' && holdMs > 0 && typeof window !== 'undefined') {
      const timer = window.setTimeout(() => {
        this.duckTimers.delete(source);
        this.releaseBgmDuck(source);
      }, holdMs);
      this.duckTimers.set(source, timer);
    }
  }

  private clearBgmDuckTimer(source: string): void {
    const timer = this.duckTimers.get(source);
    if (timer !== undefined && typeof window !== 'undefined') window.clearTimeout(timer);
    this.duckTimers.delete(source);
  }

  private releaseBgmDuck(source: string): void {
    this.clearBgmDuckTimer(source);
    if (!this.duckSources.delete(source)) {
      if (!this.bgmDucked && this.duckSources.size === 0) this.syncBgmDuckState();
      return;
    }
    this.syncBgmDuckState();
  }

  private syncBgmDuckState(): void {
    const next = this.duckSources.size > 0;
    if (next === this.bgmDucked) return;
    this.bgmDucked = next;
    this.fadeActiveBgmTo(
      this.effectiveBgmVolume(),
      next ? CUTIN_DUCK_ATTACK_MS : CUTIN_DUCK_RELEASE_MS,
    );
    this.emit();
  }

  /** 触发绝技 Cut-in 音效并自动对 BGM 做 -6 dB duck。 */
  playCutIn(holdMs = 900): void {
    this.holdBgmDuck('cutin', holdMs);
    this.playSfx('battle.cutin.in');
  }

  /** 播放胜负 Stinger（非循环），播放期间短暂压低当前 BGM。 */
  playStinger(stinger: StingerTrack): void {
    if (this.settings.muted || this.settings.bgmVolume <= 0) return;
    this.holdBgmDuck('stinger', 2800);
    const howl = this.ensureStingerHowl(stinger);
    if (!howl) return;
    try {
      howl.stop();
      howl.volume(this.settings.bgmVolume);
      howl.play();
    } catch {
      // 静默容错
    }
  }

  private fadeActiveBgmTo(targetVol: number, durationMs: number): void {
    if (this.classicBgmHowl) {
      try {
        const cur =
          typeof this.classicBgmHowl.volume() === 'number'
            ? (this.classicBgmHowl.volume() as number)
            : targetVol;
        this.classicBgmHowl.fade(cur, targetVol, durationMs);
      } catch {
        // 静默容错
      }
    }
    if (!this.currentTrack) return;
    const tracks: BgmTrack[] = [this.currentTrack, ...this.activeBattleLayerTracks()];
    for (const track of tracks) {
      const howl = this.bgmHowls.get(track);
      if (!howl) continue;
      try {
        const cur = typeof howl.volume() === 'number' ? howl.volume() : targetVol;
        howl.fade(cur, targetVol, durationMs);
      } catch {
        // 静默容错
      }
    }
  }

  private stopBattleOverlays(fadeMs: number): void {
    for (const overlay of ['battle.tension', 'battle.release'] as const) {
      const howl = this.bgmHowls.get(overlay);
      if (!howl) continue;
      try {
        if (howl.playing()) {
          howl.fade(howl.volume(), 0, fadeMs);
          if (typeof window !== 'undefined') {
            window.setTimeout(() => {
              if (this.currentTrack !== 'battle') howl.stop();
            }, fadeMs + 40);
          }
        }
      } catch {
        // ignore
      }
    }
  }

  private startTrack(track: BgmTrack): void {
    const prevTrack = this.currentTrack;
    if (prevTrack && prevTrack !== track) {
      const prevHowl = this.bgmHowls.get(prevTrack);
      if (prevHowl) {
        const prevVol = prevHowl.volume();
        prevHowl.fade(prevVol, 0, 320);
        if (typeof window !== 'undefined') {
          window.setTimeout(() => {
            if (this.currentTrack !== prevTrack) prevHowl.stop();
          }, 360);
        }
      }
      if (prevTrack === 'battle') {
        this.stopBattleOverlays(240);
      }
    }

    const nextHowl = this.ensureBgmHowl(track);
    if (!nextHowl) {
      this.currentTrack = track;
      this.emit();
      return;
    }

    this.currentTrack = track;
    const targetVol = this.effectiveBgmVolume();
    try {
      nextHowl.stop();
      const id = nextHowl.play();
      this.currentBgmId = id;
      // 不传单声道 id，确保 Howl 实例级 volume() 同步更新（避免后续 duckBgm/切歌淡出误读为 0）。
      nextHowl.fade(0, targetVol, 550);
    } catch {
      // 忽略瞬时播放拦截
    }
    this.emit();
  }

  playSfx(name: SfxCueName, options: PlaySfxOptions = {}): void {
    const channelVol = this.channelVolumeFor(name);
    if (this.settings.muted || channelVol <= 0) return;
    const delayMs = options.delayMs ?? 0;
    if (delayMs > 0 && typeof window !== 'undefined') {
      const timer = window.setTimeout(() => {
        this.scheduledTimers.delete(timer);
        this.playSfx(name, { ...options, delayMs: 0 });
      }, delayMs);
      this.scheduledTimers.add(timer);
      return;
    }

    if (!this.unlocked) this.markUnlockedAndSync();
    const howl = this.ensureSfxHowl(name);
    if (!howl) return;

    const volumeScale = options.volumeScale ?? 1;
    const playbackRate = options.playbackRate ?? 1;
    try {
      const id = howl.play();
      howl.volume(Math.min(1, Math.max(0, this.sfxGainFor(name) * channelVol * volumeScale)), id);
      if (playbackRate !== 1) howl.rate(playbackRate, id);
    } catch {
      // 静默容错
    }
  }

  playSfxPlan(plan: readonly ScheduledSfxCue[], speed = 1): void {
    const divisor = speed > 0 ? speed : 1;
    for (const cue of plan) {
      this.playSfx(cue.name, {
        delayMs: Math.round(cue.delayMs / divisor),
        volumeScale: cue.volumeScale,
        playbackRate: cue.playbackRate,
      });
    }
  }

  /**
   * Ch.79：切换为原版经典怀旧 BGM（`public/assets/p7/audio/bgm_campaign.mp3` / `bgm_capital.mp3`）。
   * 与 v2 `BGM_CATALOG` 分层战斗 BGM 互斥：进入时淡出当前 v2 轨并清空 `bgmTrack` 快照。
   */
  playClassicBgm(track: ClassicBgmTrack): void {
    this.desiredTrack = null;
    const prevV2Track = this.currentTrack;
    if (prevV2Track) {
      const prevHowl = this.bgmHowls.get(prevV2Track);
      if (prevHowl) {
        try {
          prevHowl.fade(prevHowl.volume(), 0, 240);
          if (typeof window !== 'undefined') {
            window.setTimeout(() => {
              if (this.currentTrack !== prevV2Track) prevHowl.stop();
            }, 280);
          }
        } catch {
          // ignore
        }
      }
      this.currentTrack = null;
      this.currentBgmId = null;
    }
    this.stopBattleOverlays(240);
    this.battleLayer = 'base';
    if (!this.unlocked) {
      this.classicBgmTrack = track;
      this.emit();
      return;
    }
    this.startClassicBgmTrack(track);
  }

  private startClassicBgmTrack(track: ClassicBgmTrack): void {
    const howl = this.ensureClassicBgmHowl(track);
    if (!howl) {
      this.classicBgmTrack = track;
      this.emit();
      return;
    }
    try {
      const prevClassic = this.classicBgmHowl;
      if (prevClassic && prevClassic !== howl) {
        try {
          if (prevClassic.playing()) {
            prevClassic.fade(prevClassic.volume(), 0, 240);
            if (typeof window !== 'undefined') {
              window.setTimeout(() => {
                try {
                  prevClassic.stop();
                  prevClassic.unload();
                } catch {
                  // ignore
                }
              }, 300);
            }
          } else {
            prevClassic.unload();
          }
        } catch {
          // ignore
        }
      }
      this.classicBgmHowl = howl;
      this.classicBgmTrack = track;
      howl.stop();
      howl.play();
      // 不传单声道 id，使 classicBgmHowl.volume() 同步到达目标音量。
      howl.fade(0, this.effectiveBgmVolume(), 400);
    } catch {
      // 静默容错
    }
    this.emit();
  }

  private ensureClassicBgmHowl(track: ClassicBgmTrack): Howl | null {
    if (typeof window === 'undefined') return null;
    if (this.classicBgmHowl && this.classicBgmTrack === track) return this.classicBgmHowl;
    try {
      const howl = new Howl({
        src: [getClassicBgmUrl(track)],
        format: ['mp3'],
        loop: true,
        html5: false,
        preload: true,
        volume: 0,
      });
      return howl;
    } catch {
      return null;
    }
  }

  private stopClassicBgmInternal(fadeMs: number): void {
    if (!this.classicBgmHowl) {
      this.classicBgmTrack = null;
      return;
    }
    const howl = this.classicBgmHowl;
    this.classicBgmHowl = null;
    this.classicBgmTrack = null;
    try {
      if (howl.playing()) {
        howl.fade(howl.volume(), 0, fadeMs);
        if (typeof window !== 'undefined') {
          window.setTimeout(() => {
            try {
              howl.stop();
              howl.unload();
            } catch {
              // ignore
            }
          }, fadeMs + 60);
        }
      } else {
        howl.unload();
      }
    } catch {
      // ignore
    }
  }

  /** Ch.79：停止原版经典 BGM（纯函数无副作用于 v2 轨）。 */
  stopClassicBgm(): void {
    this.stopClassicBgmInternal(240);
    this.emit();
  }

  /** Ch.78 VO：按注册 cueId 播放，最多两条并发；缺失/失败资源会本会话内熔断。 */
  playVoice(cue: VoiceLineCue): void {
    const cueId = (cue.cueId ?? '').trim();
    if (!cueId || typeof window === 'undefined') return;
    if (this.settings.muted || this.settings.battleSfxVolume <= 0) return;
    const delayMs = Math.max(0, cue.delayMs ?? 0);
    if (delayMs > 0) {
      const timer = window.setTimeout(() => {
        this.scheduledTimers.delete(timer);
        this.voiceTimers.delete(timer);
        this.playVoice({ ...cue, delayMs: 0 });
      }, delayMs);
      this.scheduledTimers.add(timer);
      this.voiceTimers.add(timer);
      return;
    }
    if (this.activeVoices.length >= VOICE_BUS_RESERVATION.maxConcurrent) return;
    const asset = resolveVoiceCueAsset(cueId, this.voiceCatalog);
    if (!asset || this.unavailableVoiceCueIds.has(cueId)) return;
    if (!this.unlocked) this.markUnlockedAndSync();
    const howl = this.ensureVoiceHowl(cueId);
    if (!howl) return;
    const cueGain = asset.gainDb === undefined ? 1 : Math.pow(10, asset.gainDb / 20);
    const volumeScale = Math.min(1, Math.max(0, (cue.volumeScale ?? 1) * cueGain));
    try {
      const soundId = howl.play();
      if (!Number.isFinite(soundId)) return;
      if (this.unavailableVoiceCueIds.has(cueId) || this.voiceHowls.get(cueId) !== howl) return;
      this.activeVoices.push({
        cueId,
        howl,
        soundId,
        volumeScale,
        pausedByVisibility: false,
      });
      howl.volume(this.voiceVolumeFor(volumeScale), soundId);
      this.holdBgmDuck('voice');
    } catch {
      this.discardUnavailableVoice(cueId, howl);
    }
  }

  playVoicePlan(plan: readonly VoiceLineCue[], speed = 1): void {
    const divisor = speed > 0 ? speed : 1;
    for (const cue of plan) {
      this.playVoice({
        ...cue,
        delayMs: Math.round((cue.delayMs ?? 0) / divisor),
      });
    }
  }

  stopVoice(): void {
    for (const timer of this.voiceTimers) {
      if (typeof window !== 'undefined') window.clearTimeout(timer);
      this.scheduledTimers.delete(timer);
    }
    this.voiceTimers.clear();
    const entries = this.activeVoices.splice(0);
    for (const entry of entries) {
      try {
        entry.howl.stop(entry.soundId);
      } catch {
        // ignore
      }
    }
    this.releaseBgmDuck('voice');
  }

  private applyVolumes(): void {
    try {
      Howler.mute(this.settings.muted);
    } catch {
      // 测试环境无 DOM Audio 时安全跳过
    }
    const bgmVol = this.effectiveBgmVolume();
    if (this.currentTrack) {
      const bgm = this.bgmHowls.get(this.currentTrack);
      if (bgm) bgm.volume(bgmVol);
      for (const overlay of this.activeBattleLayerTracks()) {
        this.bgmHowls.get(overlay)?.volume(bgmVol);
      }
    }
    if (this.classicBgmHowl) {
      try {
        this.classicBgmHowl.volume(bgmVol);
      } catch {
        // ignore
      }
    }
    for (const stinger of this.stingerHowls.values()) {
      stinger.volume(this.settings.muted ? 0 : this.settings.bgmVolume);
    }
    for (const [name, howl] of this.sfxHowls.entries()) {
      howl.volume(this.sfxGainFor(name) * this.channelVolumeFor(name));
    }
    for (const entry of this.activeVoices) {
      try {
        entry.howl.volume(this.voiceVolumeFor(entry.volumeScale), entry.soundId);
      } catch {
        // ignore
      }
    }
  }

  setBgmVolume(value: number): void {
    this.updateSettings({ ...this.settings, bgmVolume: clampVolume(value, this.settings.bgmVolume) });
  }

  setBattleSfxVolume(value: number): void {
    this.updateSettings({
      ...this.settings,
      battleSfxVolume: clampVolume(value, this.settings.battleSfxVolume),
    });
  }

  setUiSfxVolume(value: number): void {
    this.updateSettings({
      ...this.settings,
      uiSfxVolume: clampVolume(value, this.settings.uiSfxVolume),
    });
  }

  /** 兼容别名：同时设置战斗音效与界面音效音量。 */
  setSfxVolume(value: number): void {
    const nextBattle = clampVolume(value, this.settings.battleSfxVolume);
    const nextUi = clampVolume(value, this.settings.uiSfxVolume);
    this.updateSettings({
      ...this.settings,
      battleSfxVolume: nextBattle,
      uiSfxVolume: nextUi,
    });
  }

  setMuted(muted: boolean): void {
    if (muted) this.stopVoice();
    this.updateSettings({ ...this.settings, muted });
  }

  toggleMuted(): void {
    this.setMuted(!this.settings.muted);
  }

  /** 获取原版怀旧经典 BGM URL（接入 P7 资产解析器）。 */
  getClassicBgmTrackUrl(track: ClassicBgmKey): string {
    return getClassicBgmUrl(track);
  }

  private updateSettings(next: AudioSettings): void {
    this.settings = next;
    persistAudioSettings(next);
    this.applyVolumes();
    this.emit();
  }

  dispose(): void {
    this.stopVoice();
    for (const source of [...this.duckTimers.keys()]) {
      this.clearBgmDuckTimer(source);
    }
    this.duckSources.clear();
    for (const timer of this.scheduledTimers) {
      if (typeof window !== 'undefined') window.clearTimeout(timer);
    }
    this.scheduledTimers.clear();
    for (const howl of this.bgmHowls.values()) {
      try {
        howl.unload();
      } catch {
        // ignore
      }
    }
    for (const howl of this.stingerHowls.values()) {
      try {
        howl.unload();
      } catch {
        // ignore
      }
    }
    for (const howl of this.sfxHowls.values()) {
      try {
        howl.unload();
      } catch {
        // ignore
      }
    }
    for (const howl of this.voiceHowls.values()) {
      try {
        howl.unload();
      } catch {
        // ignore
      }
    }
    if (this.classicBgmHowl) {
      try {
        this.classicBgmHowl.unload();
      } catch {
        // ignore
      }
      this.classicBgmHowl = null;
    }
    this.bgmHowls.clear();
    this.stingerHowls.clear();
    this.sfxHowls.clear();
    this.voiceHowls.clear();
    this.unavailableVoiceCueIds.clear();
    this.classicBgmTrack = null;
    this.desiredTrack = null;
    this.currentTrack = null;
    this.lastScene = 'capital';
    this.currentBgmId = null;
    this.battleLayer = 'base';
    this.bgmDucked = false;
    this.unlocked = false;
    this.installed = false;
    this.emit();
  }
}

export const audioManager = new AudioManager();
export type { AudioSettings };
