import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TurnActionFrame } from '@js/shared';
import {
  AUDIO_STORAGE_KEY,
  DEFAULT_AUDIO_SETTINGS,
  LEGACY_AUDIO_STORAGE_KEY,
  clampVolume,
  loadAudioSettings,
  parseAudioSettings,
  percentToVolume,
  serializeAudioSettings,
  volumeToPercent,
} from '../audio/audio-settings';
import {
  CUTIN_DUCK_ATTACK_MS,
  CUTIN_DUCK_DB,
  CUTIN_DUCK_GAIN,
  CUTIN_DUCK_RELEASE_MS,
  audioManager,
  sfxChannel,
} from '../audio/AudioManager';
import {
  BGM_CATALOG,
  HERO_AUDIO_PROFILES,
  HERO_AUDIO_PROFILE_COUNT,
  LEGACY_SKILL_SOUND_ALIASES,
  LEGACY_SKILL_SOUND_DEFAULT,
  SFX_CATALOG,
  legacyBattleSfxPath,
  resolveSkillSoundPaths,
  soundForFrame,
  soundForToast,
  soundPlanForHeroAction,
} from '../audio/cues';
import type { DirectorFrame } from '../scenes/battle/battle-director';

function frameOf(actionType: string, events: Array<Record<string, unknown>>): DirectorFrame {
  return {
    cursor: 1,
    actionIndex: 0,
    round: 1,
    action: { actionType, events },
    flat: null,
    caption: null,
    vitals: {},
    isUltimate: actionType === 'ULTIMATE_SKILL',
    isTerminal: false,
  } as unknown as DirectorFrame;
}

function actionOf(
  actionType: TurnActionFrame['actionType'],
  events: Array<Record<string, unknown>>,
  skillName = '技能',
): TurnActionFrame {
  return {
    actorId: 'u1',
    actorSide: 'PLAYER',
    actorSlot: 0,
    actionType,
    skillId: 'sk_1',
    skillName,
    targetIds: ['e1'],
    events,
    actorHpAfter: 100,
    actorRageAfter: 0,
  } as unknown as TurnActionFrame;
}

describe('audio-settings 纯函数', () => {
  it('越界/非法数据按字段回退且不抛异常', () => {
    expect(parseAudioSettings(null)).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(parseAudioSettings('{坏 json')).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(parseAudioSettings('[1,2,3]')).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(parseAudioSettings('{"bgmVolume":2.5,"sfxVolume":-1,"muted":"yes"}')).toEqual({
      bgmVolume: 1,
      battleSfxVolume: 0,
      uiSfxVolume: 0,
      muted: false,
    });
    expect(
      parseAudioSettings('{"bgmVolume":0.4,"battleSfxVolume":0.2,"uiSfxVolume":0.9,"muted":true}'),
    ).toEqual({
      bgmVolume: 0.4,
      battleSfxVolume: 0.2,
      uiSfxVolume: 0.9,
      muted: true,
    });
    expect(clampVolume(NaN, 0.4)).toBe(0.4);
    expect(clampVolume('0.3', 0.4)).toBe(0.4);
    expect(
      parseAudioSettings(
        serializeAudioSettings({ bgmVolume: 0.2, battleSfxVolume: 0.8, uiSfxVolume: 0.6, muted: true }),
      ),
    ).toEqual({
      bgmVolume: 0.2,
      battleSfxVolume: 0.8,
      uiSfxVolume: 0.6,
      muted: true,
    });
  });

  it('v1 旧配置自动迁移为 v2 三通道配置并写入 v2 key', () => {
    const store = new Map<string, string>([
      [LEGACY_AUDIO_STORAGE_KEY, JSON.stringify({ bgmVolume: 0.42, sfxVolume: 0.63, muted: true })],
    ]);
    const origWin = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
      },
    };
    try {
      const loaded = loadAudioSettings();
      expect(loaded).toEqual({
        bgmVolume: 0.42,
        battleSfxVolume: 0.63,
        uiSfxVolume: 0.63,
        muted: true,
      });
      expect(JSON.parse(store.get(AUDIO_STORAGE_KEY) ?? '{}')).toEqual(loaded);
    } finally {
      (globalThis as { window?: unknown }).window = origWin;
    }
  });

  it('sfxChannel 按前缀将 ui.* / battle.* / stinger.* 准确分流到对应通道', () => {
    expect(sfxChannel('ui.click')).toBe('ui');
    expect(sfxChannel('ui.reward')).toBe('ui');
    expect(sfxChannel('battle.hit')).toBe('battle');
    expect(sfxChannel('battle.cast.blade')).toBe('battle');
    expect(sfxChannel('stinger.victory')).toBe('bgm');
  });

  it('百分比与增益互转保持边界', () => {
    expect(percentToVolume(0)).toBe(0);
    expect(percentToVolume(55)).toBeCloseTo(0.55);
    expect(percentToVolume(150)).toBe(1);
    expect(percentToVolume(NaN)).toBe(0);
    expect(volumeToPercent(0.755)).toBe(76);
    expect(volumeToPercent(2)).toBe(100);
  });
});

describe('cues 目录、v2 资产与事件映射', () => {
  it('所有 BGM_CATALOG 与 SFX_CATALOG 条目均指向 v2 真实存在的文件（无旧破损/重复音频）', () => {
    const assetRoot = resolve(process.cwd(), 'public', 'assets');
    for (const relative of Object.values(BGM_CATALOG)) {
      expect(relative.startsWith('audio/bgm_v2/'), relative).toBe(true);
      expect(existsSync(resolve(assetRoot, relative)), relative).toBe(true);
    }
    for (const relative of Object.values(SFX_CATALOG)) {
      expect(
        relative.startsWith('audio/sfx_v2/') || relative.startsWith('audio/bgm_v2/stinger_'),
        relative,
      ).toBe(true);
      expect(existsSync(resolve(assetRoot, relative)), relative).toBe(true);
    }
    expect(SFX_CATALOG['ui.error']).toBe('audio/sfx_v2/ui_error.mp3');
    expect(SFX_CATALOG['ui.click']).toBe('audio/sfx_v2/ui_click.mp3');
    expect(SFX_CATALOG['ui.success']).toBe('audio/sfx_v2/ui_success.mp3');
    expect(SFX_CATALOG['ui.reward']).toBe('audio/sfx_v2/battle_reward.mp3');
  });

  it('public/assets/manifest.json 准确注册全部 135 个 v2 音频资产（126 sfx_v2 + 9 bgm_v2）', () => {
    const manifestPath = resolve(process.cwd(), 'public', 'assets', 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as {
      counts: { audio: number; audioV2?: number; total: number };
      assets: Array<{ bundle?: string; path?: string }>;
    };
    const sfxV2 = manifest.assets.filter((a) => a.bundle === 'sfx_v2');
    const bgmV2 = manifest.assets.filter((a) => a.bundle === 'bgm_v2');
    expect(sfxV2.length).toBe(126);
    expect(bgmV2.length).toBe(9);
    expect(manifest.counts.audio).toBe(135);
    expect(manifest.counts.audioV2).toBe(135);
    expect(manifest.counts.total).toBe(684);
  });

  it('88 条原版战斗音效全部转码落盘，哈希/字节数与 sfx_v2、根 manifest 一致', () => {
    const assetRoot = resolve(process.cwd(), 'public', 'assets');
    const sfxDir = resolve(assetRoot, 'audio', 'sfx_v2');
    const sfxManifest = JSON.parse(readFileSync(resolve(sfxDir, 'manifest.json'), 'utf-8')) as {
      legacyBattleEvents: Array<{
        eventKey: string;
        sourceName: string;
        file: string;
        path: string;
        bytes: number;
        sha256: string;
        sampleRate: number;
        channels: number;
        bitrateKbps: number;
        selfCheckPassed: boolean;
      }>;
      legacyBattleSelfCheck: {
        expectedSourceCount: number;
        generatedCount: number;
        expectedSkillSoundRows: number;
        mappedSkillSoundRows: number;
        missingReferences: string[];
        allPassed: boolean;
      };
    };
    const rootManifest = JSON.parse(
      readFileSync(resolve(assetRoot, 'manifest.json'), 'utf-8'),
    ) as {
      assets: Array<{
        id: string;
        bundle?: string;
        path?: string;
        bytes?: number;
        sha256?: string;
        legacyBattleSound?: boolean;
        sourceName?: string;
      }>;
    };

    const legacyEvents = sfxManifest.legacyBattleEvents;
    expect(legacyEvents).toHaveLength(88);
    expect(new Set(legacyEvents.map((event) => event.sourceName)).size).toBe(88);
    expect(new Set(legacyEvents.map((event) => event.file)).size).toBe(88);
    expect(sfxManifest.legacyBattleSelfCheck).toMatchObject({
      expectedSourceCount: 88,
      generatedCount: 88,
      expectedSkillSoundRows: 291,
      mappedSkillSoundRows: 291,
      missingReferences: [],
      allPassed: true,
    });

    const rootLegacyEntries = rootManifest.assets.filter((asset) => asset.legacyBattleSound);
    expect(rootLegacyEntries).toHaveLength(88);
    const rootByPath = new Map(rootLegacyEntries.map((entry) => [entry.path, entry]));

    for (const event of legacyEvents) {
      expect(event.eventKey).toBe(`legacy.${event.sourceName}`);
      expect(event.path).toBe(`audio/sfx_v2/${event.file}`);
      expect(event.sampleRate).toBe(44100);
      expect(event.channels).toBe(1);
      expect(event.bitrateKbps).toBe(128);
      expect(event.selfCheckPassed).toBe(true);

      const filePath = resolve(sfxDir, event.file);
      expect(existsSync(filePath), filePath).toBe(true);
      const bytes = readFileSync(filePath);
      expect(bytes.length).toBeGreaterThan(0);
      expect(bytes.length).toBe(event.bytes);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(event.sha256);

      expect(rootByPath.get(event.path)).toMatchObject({
        id: event.path,
        bundle: 'sfx_v2',
        bytes: event.bytes,
        sha256: event.sha256,
        sourceName: event.sourceName,
      });
    }

    const diskMp3 = readdirSync(sfxDir).filter((name) => name.endsWith('.mp3'));
    expect(diskMp3).toHaveLength(126);
  });

  it('skill_sounds 291/291 解析到已登记且非空的 MP3，并显式处理空白与悬空引用', () => {
    const assetRoot = resolve(process.cwd(), 'public', 'assets');
    const sfxDir = resolve(assetRoot, 'audio', 'sfx_v2');
    const manifest = JSON.parse(readFileSync(resolve(sfxDir, 'manifest.json'), 'utf-8')) as {
      legacyBattleEvents: Array<{ path: string }>;
      skillSoundMappings: {
        rowCount: number;
        mappedRowCount: number;
        unresolvedRowCount: number;
        defaultFallback: { sourceName: string; file: string };
        aliases: Record<string, string>;
        rows: Array<{
          index: number;
          id?: number | null;
          resolved: boolean;
          cues: Array<{ path: string; sourceName: string; fallback: boolean; aliasOf?: string }>;
        }>;
      };
      legacyBattleSelfCheck: {
        fallbackRowCount: number;
        defaultFallbackRowCount: number;
        aliasReferenceCount: number;
        aliasReferences: Array<{
          index: number;
          skillSoundId: number;
          sourceName: string;
          aliasOf: string;
        }>;
      };
    };
    const seed = JSON.parse(
      readFileSync(
        resolve(process.cwd(), '..', '..', 'data', 'tables', 'seed', 'battle-parity.json'),
        'utf-8',
      ),
    ) as {
      tables: {
        skill_sounds: Array<{
          id?: number;
          handle?: string;
          attack?: string;
          fly_effect?: string;
          hit_effect?: string;
        }>;
      };
    };

    const skillRows = seed.tables.skill_sounds;
    const mapping = manifest.skillSoundMappings;
    const registeredPaths = new Set(
      manifest.legacyBattleEvents.map((event) => event.path),
    );
    expect(skillRows).toHaveLength(291);
    expect(mapping).toMatchObject({
      rowCount: 291,
      mappedRowCount: 291,
      unresolvedRowCount: 0,
      defaultFallback: { sourceName: 'chop_03', file: 'chop_03.mp3' },
      aliases: { winds_07: 'winds_06' },
    });
    expect(LEGACY_SKILL_SOUND_DEFAULT).toBe('chop_03');
    expect(LEGACY_SKILL_SOUND_ALIASES).toEqual({ winds_07: 'winds_06' });
    expect(mapping.rows).toHaveLength(291);

    for (let index = 0; index < skillRows.length; index += 1) {
      const sourceRow = skillRows[index];
      const mappedRow = mapping.rows[index];
      expect(sourceRow).toBeDefined();
      expect(mappedRow).toBeDefined();
      if (!sourceRow || !mappedRow) continue;
      const resolvedPaths = resolveSkillSoundPaths(sourceRow);
      expect(mappedRow.index).toBe(index);
      expect(mappedRow.id).toBe(sourceRow.id ?? null);
      expect(mappedRow.resolved).toBe(true);
      expect(mappedRow.cues.map((cue) => cue.path)).toEqual(resolvedPaths);
      expect(resolvedPaths.length).toBeGreaterThan(0);

      for (const path of resolvedPaths) {
        expect(registeredPaths.has(path), path).toBe(true);
        const diskPath = resolve(assetRoot, path);
        expect(existsSync(diskPath), diskPath).toBe(true);
        expect(readFileSync(diskPath).length).toBeGreaterThan(0);
      }
    }

    expect(mapping.rows[0]?.cues).toEqual([
      expect.objectContaining({
        sourceName: 'chop_03',
        path: 'audio/sfx_v2/chop_03.mp3',
        fallback: true,
      }),
    ]);
    const windRow = mapping.rows.find((row) => row.id === 2018);
    expect(windRow?.cues).toEqual([
      expect.objectContaining({
        sourceName: 'winds_07',
        aliasOf: 'winds_06',
        path: 'audio/sfx_v2/winds_06.mp3',
        fallback: true,
      }),
      expect.objectContaining({
        sourceName: 'bomb_01',
        path: 'audio/sfx_v2/bomb_01.mp3',
        fallback: false,
      }),
    ]);
    expect(
      mapping.rows.map((row) => resolveSkillSoundPaths(skillRows[row.index])),
    ).toEqual(mapping.rows.map((row) => row.cues.map((cue) => cue.path)));
    expect(
      mapping.rows.filter((row) => row.cues.some((cue) => cue.fallback)),
    ).toHaveLength(manifest.legacyBattleSelfCheck.fallbackRowCount);
    expect(manifest.legacyBattleSelfCheck).toMatchObject({
      fallbackRowCount: 112,
      defaultFallbackRowCount: 111,
      aliasReferenceCount: 1,
    });
    expect(manifest.legacyBattleSelfCheck.aliasReferences).toEqual([
      {
        index: 85,
        skillSoundId: 2018,
        sourceName: 'winds_07',
        aliasOf: 'winds_06',
      },
    ]);
    expect(legacyBattleSfxPath('')).toBeNull();
    expect(legacyBattleSfxPath('-')).toBeNull();
    expect(legacyBattleSfxPath('../../evil')).toBeNull();
  });

  it('按权威帧事件优先级选择音效（含 stun/dot/block/debuff/shield/death 语义修复）', () => {
    expect(soundForFrame(null)).toBeNull();
    expect(soundForFrame({ action: null } as unknown as DirectorFrame)).toBeNull();
    expect(soundForFrame(frameOf('NORMAL_ATTACK', []))).toBeNull();
    expect(soundForFrame(frameOf('ULTIMATE_SKILL', [{ kind: 'DAMAGE', critical: true }]))).toBe('battle.ultimate');
    expect(soundForFrame(frameOf('STUN_SKIP', []))).toBe('battle.stun');
    expect(soundForFrame(frameOf('DEFEATED_BY_DOT', []))).toBe('battle.dot');
    expect(soundForFrame(frameOf('NORMAL_ATTACK', [{ kind: 'DAMAGE', critical: false }, { kind: 'DODGE' }]))).toBe(
      'battle.dodge',
    );
    expect(soundForFrame(frameOf('NORMAL_ATTACK', [{ kind: 'DAMAGE', critical: true }]))).toBe('battle.crit');
    expect(soundForFrame(frameOf('NORMAL_ATTACK', [{ kind: 'DAMAGE', critical: false, blocked: true }]))).toBe(
      'battle.block',
    );
    expect(soundForFrame(frameOf('NORMAL_ATTACK', [{ kind: 'DAMAGE', critical: false, killed: true }]))).toBe(
      'battle.death',
    );
    expect(soundForFrame(frameOf('NORMAL_ATTACK', [{ kind: 'DAMAGE', critical: false }]))).toBe('battle.hit');
    expect(soundForFrame(frameOf('NORMAL_ATTACK', [{ kind: 'DOT' }]))).toBe('battle.dot');
    expect(soundForFrame(frameOf('NORMAL_ATTACK', [{ kind: 'HOT' }]))).toBe('battle.heal');
    expect(soundForFrame(frameOf('NORMAL_ATTACK', [{ kind: 'BUFF_APPLIED', buffType: 'SHIELD' }]))).toBe(
      'battle.shield',
    );
    expect(soundForFrame(frameOf('NORMAL_ATTACK', [{ kind: 'BUFF_APPLIED', buffType: 'ATK_DOWN' }]))).toBe(
      'battle.debuff',
    );
    expect(soundForFrame(frameOf('NORMAL_ATTACK', [{ kind: 'BUFF_APPLIED', buffType: 'ATK_UP' }]))).toBe(
      'battle.buff',
    );
    expect(
      soundForFrame({
        action: null,
        spiritAction: { events: [{ kind: 'DAMAGE', killed: false }] },
      } as unknown as DirectorFrame),
    ).toBe('battle.cast.decree');
    expect(
      soundForFrame({
        action: null,
        spiritAction: { events: [{ kind: 'HEAL' }] },
      } as unknown as DirectorFrame),
    ).toBe('battle.heal');
    expect(
      soundForFrame({
        action: null,
        spiritAction: { events: [{ kind: 'DAMAGE', killed: true }] },
      } as unknown as DirectorFrame),
    ).toBe('battle.death');
    expect(soundForToast('error')).toBe('ui.error');
    expect(soundForToast('reward')).toBe('ui.reward');
    expect(soundForToast('success')).toBe('ui.success');
    expect(soundForToast('info')).toBe('ui.notify');
  });

  it('soundPlanForHeroAction 统一处理 STUN_SKIP / DEFEATED_BY_DOT / block / debuff / death', () => {
    const stunPlan = soundPlanForHeroAction(actionOf('STUN_SKIP', []), 'hero_main');
    expect(stunPlan.map((c) => c.name)).toEqual(['battle.stun']);

    const dotDeathPlan = soundPlanForHeroAction(actionOf('DEFEATED_BY_DOT', []), 'hero_main');
    expect(dotDeathPlan.map((c) => c.name)).toEqual(['battle.dot', 'battle.death']);

    const blockPlan = soundPlanForHeroAction(
      actionOf('NORMAL_ATTACK', [{ kind: 'DAMAGE', critical: false, blocked: true, killed: false }]),
      'hero_zhaoyun',
    );
    expect(blockPlan.map((c) => c.name)).toEqual(['battle.cast.spear', 'battle.block']);

    const debuffPlan = soundPlanForHeroAction(
      actionOf('NORMAL_ATTACK', [{ kind: 'BUFF_APPLIED', buffType: 'DEF_DOWN' }]),
      'hero_caocao',
    );
    expect(debuffPlan.map((c) => c.name)).toEqual(['battle.cast.decree', 'battle.debuff']);

    const killPlan = soundPlanForHeroAction(
      actionOf('NORMAL_ATTACK', [{ kind: 'DAMAGE', critical: false, blocked: false, killed: true }]),
      'hero_guanyu',
    );
    expect(killPlan.map((c) => c.name)).toEqual(['battle.cast.blade', 'battle.hit', 'battle.death']);
  });

  it('395/395 武将显式 audioProfile 解析完整三段音效（cast -> burst -> hit），零正则回退', () => {
    expect(HERO_AUDIO_PROFILE_COUNT).toBe(395);
    const cardsPath = resolve(process.cwd(), '..', '..', 'data', 'tables', 'seed', 'hero-design-cards.json');
    const cards = JSON.parse(readFileSync(cardsPath, 'utf-8')) as Array<{ heroId: string }>;
    expect(cards.length).toBe(395);

    for (const card of cards) {
      expect(HERO_AUDIO_PROFILES[card.heroId], card.heroId).toBeDefined();

      const ultPlanA = soundPlanForHeroAction(
        actionOf('ULTIMATE_SKILL', [{ kind: 'DAMAGE', critical: false, blocked: false, killed: false }], '普通名'),
        card.heroId,
      );
      const ultPlanB = soundPlanForHeroAction(
        actionOf(
          'ULTIMATE_SKILL',
          [{ kind: 'DAMAGE', critical: false, blocked: false, killed: false }],
          '雷电火炎箭弓愈花盾龙',
        ),
        card.heroId,
      );
      // 零技能名正则回退：不同技能名产生完全一致的显式三段计划
      expect(ultPlanA).toEqual(ultPlanB);
      expect(ultPlanA.some((c) => c.name.startsWith('battle.cast.')), `${card.heroId} cast`).toBe(true);
      expect(ultPlanA.some((c) => c.name.startsWith('battle.burst.')), `${card.heroId} burst`).toBe(true);
      expect(ultPlanA.some((c) => c.name === 'battle.hit_heavy'), `${card.heroId} hit`).toBe(true);
    }
  });
});

describe('AudioManager 增益设置、场景切换、战斗分层与 Cut-in Duck', () => {
  const memory = new Map<string, string>();
  const originalWindow = (globalThis as { window?: unknown }).window;

  beforeAll(() => {
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => memory.get(key) ?? null,
        setItem: (key: string, value: string) => void memory.set(key, value),
        removeItem: (key: string) => void memory.delete(key),
      },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    };
  });

  afterAll(() => {
    audioManager.dispose();
    (globalThis as { window?: unknown }).window = originalWindow;
  });

  it('调节三通道音量实时更新快照并写入本地存储，各通道互不干扰，静音不覆盖滑杆值', () => {
    audioManager.setBgmVolume(0.3);
    audioManager.setBattleSfxVolume(0.85);
    audioManager.setUiSfxVolume(0.45);
    expect(audioManager.getSnapshot()).toMatchObject({
      bgmVolume: 0.3,
      battleSfxVolume: 0.85,
      uiSfxVolume: 0.45,
      muted: false,
    });
    expect(JSON.parse(memory.get(AUDIO_STORAGE_KEY) ?? '{}')).toMatchObject({
      bgmVolume: 0.3,
      battleSfxVolume: 0.85,
      uiSfxVolume: 0.45,
      muted: false,
    });

    // 单独修改战斗音效不影响 BGM 与界面音效
    audioManager.setBattleSfxVolume(0.2);
    expect(audioManager.getSnapshot()).toMatchObject({
      bgmVolume: 0.3,
      battleSfxVolume: 0.2,
      uiSfxVolume: 0.45,
    });

    // 单独修改界面音效不影响战斗音效
    audioManager.setUiSfxVolume(0.95);
    expect(audioManager.getSnapshot()).toMatchObject({
      bgmVolume: 0.3,
      battleSfxVolume: 0.2,
      uiSfxVolume: 0.95,
    });

    // 兼容别名 setSfxVolume 同时更新两路并截断到 0..1
    audioManager.setSfxVolume(2);
    expect(audioManager.getSnapshot()).toMatchObject({
      bgmVolume: 0.3,
      battleSfxVolume: 1,
      uiSfxVolume: 1,
      muted: false,
    });

    audioManager.setBgmVolume(Number.NaN);
    expect(audioManager.getSnapshot().bgmVolume).toBe(0.3);

    audioManager.toggleMuted();
    expect(audioManager.getSnapshot()).toMatchObject({
      muted: true,
      bgmVolume: 0.3,
      battleSfxVolume: 1,
      uiSfxVolume: 1,
    });
    audioManager.toggleMuted();
    expect(audioManager.getSnapshot().muted).toBe(false);

    let notifications = 0;
    const unsubscribe = audioManager.subscribe(() => {
      notifications += 1;
    });
    audioManager.setSfxVolume(0.5);
    unsubscribe();
    expect(notifications).toBe(1);
    expect(audioManager.getSnapshot()).toMatchObject({
      battleSfxVolume: 0.5,
      uiSfxVolume: 0.5,
    });
  });

  it('支持 capital / campaign / battle BGM 切换、三层战斗分层与 Cut-in -6 dB duck', () => {
    expect(CUTIN_DUCK_DB).toBe(-6);
    expect(CUTIN_DUCK_GAIN).toBeCloseTo(0.5012, 3);
    expect(CUTIN_DUCK_ATTACK_MS).toBe(80);
    expect(CUTIN_DUCK_RELEASE_MS).toBe(250);

    audioManager.setScene('capital');
    expect(audioManager.getSnapshot().bgmTrack).toBe('capital');
    expect(audioManager.getSnapshot().battleLayer).toBe('base');

    audioManager.setScene('campaign');
    expect(audioManager.getSnapshot().bgmTrack).toBe('campaign');

    audioManager.setScene('battle');
    expect(audioManager.getSnapshot().bgmTrack).toBe('battle');

    audioManager.setBattleLayer('tension');
    expect(audioManager.getSnapshot().battleLayer).toBe('tension');

    audioManager.setBattleLayer('release');
    expect(audioManager.getSnapshot().battleLayer).toBe('release');

    audioManager.duckBgm();
    expect(audioManager.getSnapshot().bgmDucked).toBe(true);

    audioManager.unduckBgm();
    expect(audioManager.getSnapshot().bgmDucked).toBe(false);

    audioManager.setScene('capital');
    expect(audioManager.getSnapshot().bgmTrack).toBe('capital');
    expect(audioManager.getSnapshot().battleLayer).toBe('base');
  });
});
