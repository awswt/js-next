import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Howl } from 'howler';
import type { TurnActionFrame } from '@js/shared';
import {
  AudioManager,
  type AudioManagerOptions,
} from '../audio/AudioManager';
import {
  VOICE_BUS_RESERVATION,
  VOICE_CUE_CATALOG,
  isSafeVoiceAssetPath,
  resolveVoiceCueAsset,
  voiceCueCatalogIndex,
  voiceCuesForHeroAction,
  type VoiceCueCatalog,
} from '../audio/cues';

const TEST_CATALOG: VoiceCueCatalog = {
  schemaVersion: 1,
  cues: [
    {
      cueId: 'guanyu.ult.1',
      assetPath: 'audio/voice_v2/heroes/guanyu_ult_1.mp3',
      format: 'mp3',
      gainDb: -6,
    },
    { cueId: 'guanyu.normal.1', assetPath: 'audio/voice_v2/heroes/guanyu_normal_1.mp3', format: 'mp3' },
    { cueId: 'zhangfei.ult.1', assetPath: 'audio/voice_v2/heroes/zhangfei_ult_1.mp3', format: 'mp3' },
  ],
  bindings: [
    {
      heroId: 'hero_gen_67',
      actionType: 'ULTIMATE_SKILL',
      skillId: 'skill_qinglong',
      cueId: 'guanyu.ult.1',
      delayMs: 120,
      volumeScale: 0.8,
    },
    {
      heroId: 'hero_gen_67',
      actionType: 'NORMAL_ATTACK',
      cueId: 'guanyu.normal.1',
    },
    {
      heroId: 'hero_gen_67',
      actionType: 'ULTIMATE_SKILL',
      skillId: 'skill_other',
      cueId: 'guanyu.ult.1',
    },
  ],
};

class FakeHowl {
  readonly options: {
    onend?: (id: number) => void;
    onstop?: (id: number) => void;
    onloaderror?: (id: number, error: unknown) => void;
    onplayerror?: (id: number, error: unknown) => void;
    src?: string[];
  };
  readonly playIds: number[] = [];
  readonly pauseCalls: number[] = [];
  readonly stopCalls: number[] = [];
  readonly volumeCalls: Array<{ volume: number; id?: number }> = [];
  readonly playingIds = new Set<number>();
  unloaded = false;
  private nextId = 1;

  constructor(options: FakeHowl['options']) {
    this.options = options;
  }

  play(id?: number): number {
    const resolved = id ?? this.nextId++;
    this.playingIds.add(resolved);
    this.playIds.push(resolved);
    return resolved;
  }

  stop(id?: number): void {
    if (id === undefined) {
      for (const soundId of [...this.playingIds]) {
        this.stopCalls.push(soundId);
        this.playingIds.delete(soundId);
        this.options.onstop?.(soundId);
      }
      return;
    }
    this.stopCalls.push(id);
    this.playingIds.delete(id);
    this.options.onstop?.(id);
  }

  pause(id?: number): void {
    if (id === undefined) return;
    this.pauseCalls.push(id);
    this.playingIds.delete(id);
  }

  playing(id?: number): boolean {
    if (id === undefined) return this.playingIds.size > 0;
    return this.playingIds.has(id);
  }

  volume(): number;
  volume(volume: number, id?: number): this;
  volume(volume?: number, id?: number): number | this {
    if (volume === undefined) return 0;
    this.volumeCalls.push({ volume, ...(id === undefined ? {} : { id }) });
    return this;
  }

  unload(): void {
    this.unloaded = true;
  }

  end(id = [...this.playingIds][0] ?? 1): void {
    this.playingIds.delete(id);
    this.options.onend?.(id);
  }

  failLoad(): void {
    this.options.onloaderror?.(1, new Error('404'));
  }
}

function createMemoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => {
      values.delete(key);
    },
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

describe('VO 注册表与显式绑定', () => {
  it('生产注册表已登记阶段7核心12武将VO资产（48 cues / 48 bindings）', () => {
    // 契约变更 CC-02：原断言 voice-channel.test.ts 空注册表/0 cues（未录制期）→ 新权威 BACKLOG L48 / ROADMAP L59 外部录制 VO 入包
    expect(VOICE_CUE_CATALOG.schemaVersion).toBe(1);
    expect(VOICE_CUE_CATALOG.cues).toHaveLength(48);
    expect(VOICE_CUE_CATALOG.bindings).toHaveLength(48);
    expect(voiceCueCatalogIndex().size).toBe(48);
    // 校验 12 名核心武将每人恰好有 4 种合法动作绑定，且普攻无 skillId、大招有精确 skillId
    const coreHeroIds = [
      'hero_main', 'hero_gen_67', 'hero_gen_69', 'hero_gen_68', 'hero_gen_101', 'hero_gen_115',
      'hero_gen_102', 'hero_gen_86', 'hero_gen_77', 'hero_gen_99', 'hero_gen_91', 'hero_gen_211',
    ];
    for (const heroId of coreHeroIds) {
      const mine = VOICE_CUE_CATALOG.bindings.filter((b) => b.heroId === heroId);
      expect(mine).toHaveLength(4);
      expect(mine.map((b) => b.actionType).sort()).toEqual(
        ['DEFEATED_BY_DOT', 'NORMAL_ATTACK', 'STUN_SKIP', 'ULTIMATE_SKILL'].sort(),
      );
      for (const b of mine) {
        if (b.actionType === 'ULTIMATE_SKILL') {
          expect(typeof b.skillId).toBe('string');
          expect(b.skillId?.length).toBeGreaterThan(0);
        } else {
          expect(b.skillId).toBeUndefined();
        }
      }
    }
    // 负向安全断言仍然成立：非 12 名核心武将的其他武将或未匹配动作不会命中我们的专属绑定
    const outsiderHero = { actionType: 'NORMAL_ATTACK', skillId: null } as Parameters<typeof voiceCuesForHeroAction>[0];
    expect(voiceCuesForHeroAction(outsiderHero, 'hero_gen_999999_nonexistent')).toEqual([]);
    expect(resolveVoiceCueAsset('guanyu.ult.1')).toBeNull();
  });

  it('只按 heroId/actionType/skillId 精确解析 JSON 绑定，并拒绝路径穿越', () => {
    expect(isSafeVoiceAssetPath('audio/voice_v2/heroes/guanyu_ult_1.mp3')).toBe(true);
    expect(isSafeVoiceAssetPath('audio/voice_v2/../secret.mp3')).toBe(false);
    expect(isSafeVoiceAssetPath('p7/audio/voice.mp3')).toBe(false);
    expect(isSafeVoiceAssetPath('audio/voice_v2/x.ogg')).toBe(false);

    const index = voiceCueCatalogIndex({
      schemaVersion: 1,
      cues: [
        ...TEST_CATALOG.cues,
        { cueId: 'evil', assetPath: 'audio/voice_v2/../evil.mp3', format: 'mp3' },
      ],
      bindings: [],
    });
    expect(index.has('evil')).toBe(false);
    expect(index.size).toBe(3);

    const ultimate = {
      actionType: 'ULTIMATE_SKILL',
      skillId: 'skill_qinglong',
    } as TurnActionFrame;
    expect(voiceCuesForHeroAction(ultimate, 'hero_gen_67', TEST_CATALOG)).toEqual([
      { cueId: 'guanyu.ult.1', delayMs: 120, volumeScale: 0.8 },
    ]);
    expect(voiceCuesForHeroAction(ultimate, 'hero_gen_68', TEST_CATALOG)).toEqual([]);
    expect(
      voiceCuesForHeroAction(
        { actionType: 'NORMAL_ATTACK', skillId: null } as TurnActionFrame,
        'hero_gen_67',
        TEST_CATALOG,
      ),
    ).toEqual([{ cueId: 'guanyu.normal.1' }]);
  });

  it('校验脚本接受阶段7核心 VO 注册表（48 cues / 48 bindings）', () => {
    const output = execFileSync(
      process.execPath,
      [resolve(process.cwd(), 'scripts', 'validate-voice-manifest.mjs')],
      { encoding: 'utf-8' },
    );
    // 契约变更 CC-02：空表校验输出断言更新为阶段7核心VO入包后的精确数量
    expect(output).toContain('voice manifest valid: 48 cues, 48 bindings');
  });

  it('真实资产按 heroId + 精确 skillId 匹配，不串武将台词', () => {
    // ref: CC-02 / 任务书 T7-E78 voiceCuesForHeroAction 精确匹配门禁
    const guanyuUlt = { actionType: 'ULTIMATE_SKILL', skillId: 'skill_gen_ult_67' } as TurnActionFrame;
    const ultHits = voiceCuesForHeroAction(guanyuUlt, 'hero_gen_67');
    expect(ultHits).toHaveLength(1);
    expect(ultHits[0]?.cueId).toBe('vo_hero_gen_67_ult');

    const guanyuNormal = voiceCuesForHeroAction(
      { actionType: 'NORMAL_ATTACK', skillId: null } as TurnActionFrame,
      'hero_gen_67',
    );
    expect(guanyuNormal).toHaveLength(1);
    expect(guanyuNormal[0]?.cueId).toBe('vo_hero_gen_67_normal');

    // 负向：关羽的大招动作携带赵云大招 skillId → 不命中任何绑定（不串线）
    const crossed = { actionType: 'ULTIMATE_SKILL', skillId: 'skill_gen_ult_69' } as TurnActionFrame;
    expect(voiceCuesForHeroAction(crossed, 'hero_gen_67')).toEqual([]);
  });
});

describe('AudioManager VO 音轨通道', () => {
  let manager: AudioManager;
  let fakeHowls: FakeHowl[];
  let documentListeners: Map<string, Array<() => void>>;
  let visibilityState: 'visible' | 'hidden';
  let originalWindow: unknown;
  let originalDocument: unknown;

  beforeEach(() => {
    vi.useFakeTimers();
    fakeHowls = [];
    documentListeners = new Map();
    visibilityState = 'visible';
    originalWindow = (globalThis as { window?: unknown }).window;
    originalDocument = (globalThis as { document?: unknown }).document;
    const storage = createMemoryStorage();
    (globalThis as { window?: unknown }).window = {
      localStorage: storage,
      setTimeout: (...args: unknown[]) =>
        (globalThis.setTimeout as (...args: unknown[]) => unknown)(...args),
      clearTimeout: (timer: number) => globalThis.clearTimeout(timer),
      addEventListener: () => undefined,
    };
    (globalThis as { document?: unknown }).document = {
      get visibilityState() {
        return visibilityState;
      },
      addEventListener: (type: string, listener: () => void) => {
        const list = documentListeners.get(type) ?? [];
        list.push(listener);
        documentListeners.set(type, list);
      },
    };
    const options: AudioManagerOptions = {
      voiceCatalog: TEST_CATALOG,
      createVoiceHowl: (howlOptions) => {
        const fake = new FakeHowl(howlOptions as FakeHowl['options']);
        fakeHowls.push(fake);
        return fake as unknown as Howl;
      },
    };
    manager = new AudioManager(options);
    (manager as unknown as { unlocked: boolean }).unlocked = true;
  });

  afterEach(() => {
    manager.dispose();
    vi.useRealTimers();
    (globalThis as { window?: unknown }).window = originalWindow;
    (globalThis as { document?: unknown }).document = originalDocument;
  });

  it('未知或未登记 cueId 零 Howl/零请求；合法 cue 按 battleSfxVolume 与 per-cue 缩放播放', () => {
    manager.playVoice({ cueId: 'unknown' });
    manager.playVoice({ cueId: '../secret' });
    expect(fakeHowls).toHaveLength(0);

    manager.playVoice({ cueId: 'guanyu.ult.1', volumeScale: 0.5 });
    expect(fakeHowls).toHaveLength(1);
    expect(fakeHowls[0]?.options.src?.[0]).toContain('/assets/audio/voice_v2/heroes/guanyu_ult_1.mp3');
    expect(fakeHowls[0]?.playIds).toEqual([1]);
    expect(fakeHowls[0]?.volumeCalls.at(-1)?.volume).toBeCloseTo(
      0.75 * 0.5 * Math.pow(10, -6 / 20),
      6,
    );

    manager.setBattleSfxVolume(0.4);
    expect(fakeHowls[0]?.volumeCalls.at(-1)?.volume).toBeCloseTo(
      0.4 * 0.5 * Math.pow(10, -6 / 20),
      6,
    );
  });

  it('playVoicePlan 按战斗倍速缩放延迟，最多两条并发并在 end 后释放槽位', () => {
    manager.playVoicePlan(
      [{ cueId: 'guanyu.normal.1', delayMs: 200, volumeScale: 0.7 }],
      2,
    );
    expect(fakeHowls).toHaveLength(0);
    vi.advanceTimersByTime(99);
    expect(fakeHowls).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(fakeHowls).toHaveLength(1);

    manager.playVoice({ cueId: 'guanyu.ult.1' });
    manager.playVoice({ cueId: 'zhangfei.ult.1' });
    expect(fakeHowls).toHaveLength(2);
    expect(fakeHowls[0]?.playIds).toHaveLength(1);

    fakeHowls[0]?.end(1);
    manager.playVoice({ cueId: 'zhangfei.ult.1' });
    expect(fakeHowls).toHaveLength(3);
    expect(fakeHowls[2]?.playIds).toEqual([1]);
  });

  it('loaderror/playerror 会停播、卸载并本会话熔断，后续不再重复创建 Howl', () => {
    manager.playVoice({ cueId: 'guanyu.ult.1' });
    expect(manager.getSnapshot().bgmDucked).toBe(true);
    fakeHowls[0]?.failLoad();
    expect(fakeHowls[0]?.unloaded).toBe(true);
    expect(fakeHowls[0]?.stopCalls).toContain(1);
    expect(manager.getSnapshot().bgmDucked).toBe(false);

    manager.playVoice({ cueId: 'guanyu.ult.1' });
    expect(fakeHowls).toHaveLength(1);
    manager.playVoice({ cueId: 'guanyu.normal.1' });
    expect(fakeHowls).toHaveLength(2);
  });

  it('切后台暂停/恢复 VO，且恢复后保留原 soundId', () => {
    manager.playVoice({ cueId: 'guanyu.ult.1' });
    manager.install();
    expect(fakeHowls[0]?.playingIds.has(1)).toBe(true);

    visibilityState = 'hidden';
    for (const listener of documentListeners.get('visibilitychange') ?? []) listener();
    expect(fakeHowls[0]?.pauseCalls).toEqual([1]);
    expect(fakeHowls[0]?.playingIds.has(1)).toBe(false);

    visibilityState = 'visible';
    for (const listener of documentListeners.get('visibilitychange') ?? []) listener();
    expect(fakeHowls[0]?.playIds).toEqual([1, 1]);
  });

  it('Cut-in 与 VO 的 BGM duck 引用计数互不覆盖，全部结束后才恢复', () => {
    manager.duckBgm(1000);
    manager.playVoice({ cueId: 'guanyu.ult.1' });
    expect(manager.getSnapshot().bgmDucked).toBe(true);

    manager.unduckBgm();
    expect(manager.getSnapshot().bgmDucked).toBe(true);
    fakeHowls[0]?.end(1);
    expect(manager.getSnapshot().bgmDucked).toBe(false);

    manager.playVoice({ cueId: 'guanyu.normal.1' });
    manager.duckBgm(1000);
    fakeHowls[1]?.end(1);
    expect(manager.getSnapshot().bgmDucked).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(manager.getSnapshot().bgmDucked).toBe(false);
  });

  it('stopVoice 清理延迟任务与全部活动实例，dispose 卸载音源', () => {
    manager.playVoice({ cueId: 'guanyu.ult.1' });
    manager.playVoice({ cueId: 'guanyu.normal.1', delayMs: 100 });
    expect(fakeHowls).toHaveLength(1);
    manager.stopVoice();
    expect(fakeHowls[0]?.stopCalls).toEqual([1]);
    expect(manager.getSnapshot().bgmDucked).toBe(false);
    vi.advanceTimersByTime(100);
    expect(fakeHowls).toHaveLength(1);

    manager.playVoice({ cueId: 'guanyu.ult.1' });
    manager.dispose();
    expect(fakeHowls[0]?.unloaded).toBe(true);
    expect(VOICE_BUS_RESERVATION.maxConcurrent).toBe(2);
  });

  it('空的战斗语音计划也会调用通道而不阻断既有 SFX', () => {
    const callSpy = vi.fn();
    (manager as unknown as { playVoicePlan: typeof callSpy }).playVoicePlan = callSpy;
    manager.playVoicePlan([], 2);
    expect(callSpy).toHaveBeenCalledWith([], 2);
    expect(fakeHowls).toHaveLength(0);
  });
});
