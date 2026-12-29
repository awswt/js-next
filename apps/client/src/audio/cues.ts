/**
 * 音频与资源目录：逻辑事件 → public/assets 中真实存在的 v2 MP3 路径。
 * 所有路径相对于 public/assets，由 AudioManager 统一经 resolveAssetUrl 解析。
 */
import type { TurnActionFrame } from '@js/shared';
import type { DirectorFrame } from '../scenes/battle/battle-director';
import SKILL_SFX_INDEX_JSON from './skill-sfx-index.generated.json';
import VOICE_CUES_JSON from './voice-cues.json';
import {
  HERO_AUDIO_PROFILES,
  HERO_AUDIO_PROFILE_COUNT,
  getHeroAudioProfile,
  type HeroAudioProfile,
  type HeroBurstSfx,
  type HeroCastSfx,
  type PersonaPalette,
} from './hero-audio-profiles';

export {
  HERO_AUDIO_PROFILES,
  HERO_AUDIO_PROFILE_COUNT,
  getHeroAudioProfile,
  type HeroAudioProfile,
  type HeroBurstSfx,
  type HeroCastSfx,
  type PersonaPalette,
};

export const BGM_CATALOG = {
  capital: 'audio/bgm_v2/bgm_capital_base.mp3',
  'capital.prosperity': 'audio/bgm_v2/bgm_capital_prosperity.mp3',
  campaign: 'audio/bgm_v2/bgm_campaign_base.mp3',
  'campaign.tension': 'audio/bgm_v2/bgm_campaign_tension.mp3',
  battle: 'audio/bgm_v2/bgm_battle_base.mp3',
  'battle.tension': 'audio/bgm_v2/bgm_battle_tension.mp3',
  'battle.release': 'audio/bgm_v2/bgm_battle_release.mp3',
  'stinger.victory': 'audio/bgm_v2/stinger_victory.mp3',
  'stinger.defeat': 'audio/bgm_v2/stinger_defeat.mp3',
} as const;
export type BgmTrack = keyof typeof BGM_CATALOG;
export type LoopingBgmTrack = 'capital' | 'campaign' | 'battle';
export type BattleBgmLayer = 'base' | 'tension' | 'release';
export type StingerTrack = 'stinger.victory' | 'stinger.defeat';

/**
 * Ch.79 原版经典怀旧 BGM 目录（`public/assets/p7/audio/bgm_*.mp3` 原版提取曲目，
 * 与 v2 分层战斗 BGM 的 `BGM_CATALOG` 分属两套轨道，互不混入 `BgmTrack` 联合类型）。
 */
export const CLASSIC_BGM_CATALOG = {
  campaign: 'p7/audio/bgm_campaign.mp3',
  capital: 'p7/audio/bgm_capital.mp3',
} as const;
export type ClassicBgmTrack = keyof typeof CLASSIC_BGM_CATALOG;

/**
 * Ch.78 角色语音（VO）音轨总线：
 * 语音资源与动作绑定由 `voice-cues.json` 显式登记，业务只投递 cueId。
 * 当前原版 APK 不含语音文件，生产注册表为空；音频通道与缺失容错已就绪。
 */
export interface VoiceLineCue {
  readonly cueId: string;
  readonly delayMs?: number;
  readonly volumeScale?: number;
}
export interface VoiceCueAsset {
  readonly cueId: string;
  readonly assetPath: string;
  readonly format: 'mp3';
  readonly gainDb?: number;
}
export type VoiceBindingActionType =
  | 'NORMAL_ATTACK'
  | 'ULTIMATE_SKILL'
  | 'STUN_SKIP'
  | 'DEFEATED_BY_DOT';
export interface VoiceCueBinding {
  readonly heroId: string;
  readonly actionType: VoiceBindingActionType;
  readonly skillId?: string;
  readonly cueId: string;
  readonly delayMs?: number;
  readonly volumeScale?: number;
}
export interface VoiceCueCatalog {
  readonly schemaVersion: number;
  readonly cues: readonly VoiceCueAsset[];
  readonly bindings: readonly VoiceCueBinding[];
}
export const VOICE_BUS_RESERVATION = {
  bus: 'voice',
  channel: 'battle',
  maxConcurrent: 2,
} as const;
export const VOICE_ASSET_PREFIX = 'audio/voice_v2/';
// JSON 模块导入会把 format / actionType / skillId 等字面量 widen 成 string；
// 运行时仍由 isSafeVoiceAssetPath 与 voiceCuesForHeroAction 的精确匹配做校验（CC-02 非空注册表）。
export const VOICE_CUE_CATALOG: VoiceCueCatalog = VOICE_CUES_JSON as unknown as VoiceCueCatalog;

export function isSafeVoiceAssetPath(assetPath: string): boolean {
  if (!assetPath.startsWith(VOICE_ASSET_PREFIX) || !assetPath.endsWith('.mp3')) return false;
  if (assetPath.includes('\\') || assetPath.includes('..')) return false;
  return /^audio\/voice_v2\/[a-z0-9][a-z0-9/_-]*\.mp3$/.test(assetPath);
}

export function voiceCueCatalogIndex(
  catalog: VoiceCueCatalog = VOICE_CUE_CATALOG,
): ReadonlyMap<string, VoiceCueAsset> {
  const index = new Map<string, VoiceCueAsset>();
  for (const cue of catalog.cues) {
    if (!cue.cueId || index.has(cue.cueId) || !isSafeVoiceAssetPath(cue.assetPath)) continue;
    index.set(cue.cueId, cue);
  }
  return index;
}

export function resolveVoiceCueAsset(
  cueId: string,
  catalog: VoiceCueCatalog = VOICE_CUE_CATALOG,
): VoiceCueAsset | null {
  if (!cueId) return null;
  return voiceCueCatalogIndex(catalog).get(cueId) ?? null;
}

export function voiceCuesForHeroAction(
  action: TurnActionFrame | null | undefined,
  templateId: string,
  catalog: VoiceCueCatalog = VOICE_CUE_CATALOG,
): VoiceLineCue[] {
  if (!action || !templateId) return [];
  return catalog.bindings
    .filter(
      (binding) =>
        (binding.heroId === templateId || binding.heroId === '*') &&
        binding.actionType === action.actionType &&
        (!binding.skillId || binding.skillId === action.skillId) &&
        resolveVoiceCueAsset(binding.cueId, catalog) !== null,
    )
    .map((binding) => ({
      cueId: binding.cueId,
      ...(binding.delayMs === undefined ? {} : { delayMs: binding.delayMs }),
      ...(binding.volumeScale === undefined ? {} : { volumeScale: binding.volumeScale }),
    }));
}

export const BATTLE_BGM_LAYERS: Readonly<Record<BattleBgmLayer, BgmTrack>> = {
  base: 'battle',
  tension: 'battle.tension',
  release: 'battle.release',
};

export const STINGER_CATALOG: Readonly<Record<StingerTrack, string>> = {
  'stinger.victory': BGM_CATALOG['stinger.victory'],
  'stinger.defeat': BGM_CATALOG['stinger.defeat'],
};

export const SFX_CATALOG = {
  'ui.click': 'audio/sfx_v2/ui_click.mp3',
  'ui.success': 'audio/sfx_v2/ui_success.mp3',
  'ui.notify': 'audio/sfx_v2/ui_notify.mp3',
  'ui.error': 'audio/sfx_v2/ui_error.mp3',
  'ui.reward': 'audio/sfx_v2/battle_reward.mp3',
  'battle.start': 'audio/sfx_v2/battle_start.mp3',
  'battle.cast.blade': 'audio/sfx_v2/battle_cast_blade.mp3',
  'battle.cast.spear': 'audio/sfx_v2/battle_cast_spear.mp3',
  'battle.cast.halberd': 'audio/sfx_v2/battle_cast_halberd.mp3',
  'battle.cast.bow': 'audio/sfx_v2/battle_cast_bow.mp3',
  'battle.cast.fan': 'audio/sfx_v2/battle_cast_fan.mp3',
  'battle.cast.dance': 'audio/sfx_v2/battle_cast_dance.mp3',
  'battle.cast.twin': 'audio/sfx_v2/battle_cast_twin.mp3',
  'battle.cast.decree': 'audio/sfx_v2/battle_cast_decree.mp3',
  'battle.ultimate': 'audio/sfx_v2/battle_ultimate_cast.mp3',
  'battle.ultimate.cast': 'audio/sfx_v2/battle_ultimate_cast.mp3',
  'battle.cutin.in': 'audio/sfx_v2/battle_cutin_in.mp3',
  'battle.burst.blade': 'audio/sfx_v2/battle_burst_blade.mp3',
  'battle.burst.spear': 'audio/sfx_v2/battle_burst_spear.mp3',
  'battle.burst.arrow': 'audio/sfx_v2/battle_burst_arrow.mp3',
  'battle.burst.fire': 'audio/sfx_v2/battle_burst_fire.mp3',
  'battle.burst.thunder': 'audio/sfx_v2/battle_burst_thunder.mp3',
  'battle.burst.wind': 'audio/sfx_v2/battle_burst_wind.mp3',
  'battle.burst.star': 'audio/sfx_v2/battle_burst_star.mp3',
  'battle.burst.petal': 'audio/sfx_v2/battle_burst_petal.mp3',
  'battle.burst.stone': 'audio/sfx_v2/battle_burst_stone.mp3',
  'battle.burst.lvbu_ult': 'audio/sfx_v2/battle_burst_lvbu_ult.mp3',
  'battle.hit': 'audio/sfx_v2/battle_hit.mp3',
  'battle.hit_heavy': 'audio/sfx_v2/battle_hit_heavy.mp3',
  'battle.crit': 'audio/sfx_v2/battle_crit.mp3',
  'battle.block': 'audio/sfx_v2/battle_block.mp3',
  'battle.dodge': 'audio/sfx_v2/battle_dodge.mp3',
  'battle.heal': 'audio/sfx_v2/battle_heal.mp3',
  'battle.buff': 'audio/sfx_v2/battle_buff.mp3',
  'battle.debuff': 'audio/sfx_v2/battle_debuff.mp3',
  'battle.shield': 'audio/sfx_v2/battle_shield.mp3',
  'battle.stun': 'audio/sfx_v2/battle_stun.mp3',
  'battle.dot': 'audio/sfx_v2/battle_dot.mp3',
  'battle.death': 'audio/sfx_v2/battle_death.mp3',
  'battle.reward': 'audio/sfx_v2/battle_reward.mp3',
  'battle.victory': 'audio/bgm_v2/stinger_victory.mp3',
  'battle.defeat': 'audio/bgm_v2/stinger_defeat.mp3',
} as const;
export type SfxName = keyof typeof SFX_CATALOG;

/** 每种音效的相对增益（sfx_v2 已按 -12/-6/-3 dBFS 分档母带，这里仅做细微混音平衡）。 */
export const SFX_GAIN: Readonly<Record<SfxName, number>> = {
  'ui.click': 0.72,
  'ui.success': 0.88,
  'ui.notify': 0.8,
  'ui.error': 0.85,
  'ui.reward': 0.9,
  'battle.start': 0.95,
  'battle.cast.blade': 0.82,
  'battle.cast.spear': 0.82,
  'battle.cast.halberd': 0.86,
  'battle.cast.bow': 0.82,
  'battle.cast.fan': 0.8,
  'battle.cast.dance': 0.8,
  'battle.cast.twin': 0.82,
  'battle.cast.decree': 0.82,
  'battle.ultimate': 0.96,
  'battle.ultimate.cast': 0.96,
  'battle.cutin.in': 0.95,
  'battle.burst.blade': 0.96,
  'battle.burst.spear': 0.96,
  'battle.burst.arrow': 0.94,
  'battle.burst.fire': 0.96,
  'battle.burst.thunder': 0.98,
  'battle.burst.wind': 0.92,
  'battle.burst.star': 0.96,
  'battle.burst.petal': 0.92,
  'battle.burst.stone': 0.96,
  'battle.burst.lvbu_ult': 1.0,
  'battle.hit': 0.78,
  'battle.hit_heavy': 0.9,
  'battle.crit': 1.0,
  'battle.block': 0.82,
  'battle.dodge': 0.72,
  'battle.heal': 0.82,
  'battle.buff': 0.75,
  'battle.debuff': 0.78,
  'battle.shield': 0.82,
  'battle.stun': 0.82,
  'battle.dot': 0.8,
  'battle.death': 0.9,
  'battle.reward': 0.9,
  'battle.victory': 0.95,
  'battle.defeat': 0.92,
};

export const LEGACY_SKILL_SOUND_DEFAULT = 'chop_03' as const;
export const LEGACY_SKILL_SOUND_ALIASES = {
  winds_07: 'winds_06',
} as const;

export interface LegacySkillSoundRow {
  id?: string | number;
  handle?: string;
  attack?: string;
  fly_effect?: string;
  hit_effect?: string;
}

const LEGACY_SKILL_SOUND_ROLES = ['handle', 'attack', 'fly_effect', 'hit_effect'] as const;
const LEGACY_SKILL_SOUND_SOURCE_PATTERN = /^[a-z][a-z0-9_]*$/;

/** 原版音频短名 → sfx_v2 相对路径；`winds_07` 是源表已知悬空引用，显式回退到 winds_06。 */
export function legacyBattleSfxPath(sourceName: string): string | null {
  const normalized = sourceName.trim();
  if (!normalized || normalized === '-') return null;
  const resolvedName =
    LEGACY_SKILL_SOUND_ALIASES[normalized as keyof typeof LEGACY_SKILL_SOUND_ALIASES] ??
    normalized;
  if (!LEGACY_SKILL_SOUND_SOURCE_PATTERN.test(resolvedName)) return null;
  return `audio/sfx_v2/${resolvedName}.mp3`;
}

/**
 * 把一条原版 skill_sounds 记录解析为可播放的 sfx_v2 路径。
 * 源表 291 行中有 111 行没有任何音频字段，这里统一落到显式登记的战斗默认音 chop_03。
 */
export function resolveSkillSoundPaths(
  row: LegacySkillSoundRow | null | undefined,
): string[] {
  if (!row) return [];
  const paths: string[] = [];
  const seen = new Set<string>();

  for (const role of LEGACY_SKILL_SOUND_ROLES) {
    const rawValue = row[role];
    if (typeof rawValue !== 'string') continue;
    const path = legacyBattleSfxPath(rawValue);
    if (!path || seen.has(path)) continue;
    seen.add(path);
    paths.push(path);
  }

  if (paths.length === 0) {
    const fallbackPath = legacyBattleSfxPath(LEGACY_SKILL_SOUND_DEFAULT);
    if (fallbackPath) paths.push(fallbackPath);
  }
  return paths;
}

export interface ScheduledSfxCue {
  name: SfxCueName;
  delayMs: number;
  volumeScale?: number;
  playbackRate?: number;
}

/**
 * SFX 提示名：既有 v2 音效名，或原版 88 战斗音效别名 `legacy.<sourceName>`
 * （`legacy.chop_01` → `audio/sfx_v2/chop_01.mp3`，由 `AudioManager` 解析路径并走独立 howl 缓存）。
 */
export type SfxCueName = SfxName | `legacy.${string}`;

/** 原版战斗音效默认增益（AudioManager 对 `legacy.*` 逐条查 SFX_GAIN 之前使用）。 */
export const LEGACY_SFX_GAIN = 0.8;

interface RawSkillSfxCue {
  /** 已做别名归一（winds_07 → winds_06）的原版音效短名 */
  readonly n: string;
  /** 相对动作起手的延迟（毫秒，取自 skill_animations 时序字段） */
  readonly d: number;
}

interface RawSkillSfxRow {
  readonly h?: RawSkillSfxCue;
  readonly a?: RawSkillSfxCue;
  readonly f?: RawSkillSfxCue;
  readonly i?: RawSkillSfxCue;
}

interface RawSkillSfxIndex {
  readonly schemaVersion: string;
  readonly skills: Readonly<Record<string, number>>;
  readonly names: Readonly<Record<string, number>>;
  readonly rows: Readonly<Record<string, RawSkillSfxRow>>;
}

const SKILL_SFX_INDEX = SKILL_SFX_INDEX_JSON as unknown as RawSkillSfxIndex;
const SKILL_SFX_ROLE_ORDER = ['h', 'a', 'f', 'i'] as const;
const SKILL_SFX_ROLE_VOLUME: Readonly<Record<(typeof SKILL_SFX_ROLE_ORDER)[number], number>> = {
  h: 0.82,
  a: 0.9,
  f: 0.86,
  i: 0.92,
};

/** `legacy.<音效短名>` → 已归一化的源短名（用于 AudioManager 解析 sfx_v2 路径）。 */
export function legacySfxSourceFromCueName(name: string): string | null {
  if (!name.startsWith('legacy.')) return null;
  const source = name.slice('legacy.'.length).trim();
  if (!source || !LEGACY_SKILL_SOUND_SOURCE_PATTERN.test(source)) return null;
  return source;
}

/** 解析技能（现代 `skillId` 优先，其次 `skillName`）在 skill_sounds 索引中的 `skill_animations.id`。 */
export function resolveSkillSfxAnimationId(
  skillId: string | null | undefined,
  skillName: string | null | undefined,
): number | null {
  const id = (skillId ?? '').trim();
  if (id && Object.prototype.hasOwnProperty.call(SKILL_SFX_INDEX.skills, id)) {
    return SKILL_SFX_INDEX.skills[id] ?? null;
  }
  const name = (skillName ?? '').trim();
  if (name && Object.prototype.hasOwnProperty.call(SKILL_SFX_INDEX.names, name)) {
    return SKILL_SFX_INDEX.names[name] ?? null;
  }
  return null;
}

/**
 * Ch.79：为命中 `skill_sounds` 的现代技能追加原版 88 战斗音效提示（handle → attack → fly_effect → hit_effect）。
 * - 每条 cue 的路径仍由 `legacyBattleSfxPath` 统一解析（与 `resolveSkillSoundPaths` 同源，别名/非法值一致）；
 * - 未命中索引或无任何音频字段返回空数组（不改动调用方既有三段计划）；
 * - 无音频字段的 111 行不追加 chop_03 兜底，避免每个无音效技能都叠一声通用斩击。
 */
export function legacyBattleCuesForSkill(
  skillId: string | null | undefined,
  skillName: string | null | undefined,
): ScheduledSfxCue[] {
  const animationId = resolveSkillSfxAnimationId(skillId, skillName);
  if (animationId === null) return [];
  const row = SKILL_SFX_INDEX.rows[String(animationId)];
  if (!row) return [];
  const cues: ScheduledSfxCue[] = [];
  const seenPaths = new Set<string>();
  for (const role of SKILL_SFX_ROLE_ORDER) {
    const rawCue = row[role];
    if (!rawCue) continue;
    const path = legacyBattleSfxPath(rawCue.n);
    if (!path || seenPaths.has(path)) continue;
    seenPaths.add(path);
    const resolvedName = path.split('/').pop()?.replace(/\.mp3$/, '') ?? rawCue.n;
    cues.push({
      name: `legacy.${resolvedName}`,
      delayMs: rawCue.d,
      volumeScale: SKILL_SFX_ROLE_VOLUME[role],
    });
  }
  return cues;
}

const DEBUFF_BUFF_TYPES = new Set<string>([
  'ATK_DOWN',
  'DEF_DOWN',
  'CRIT_DOWN',
  'DODGE_DOWN',
  'RAGE_DOWN',
  'POISON',
  'POISON_DOT',
  'BURN_DOT',
  'STUN',
  'SILENCE',
]);

/**
 * 纯函数：把权威战报回放的当前帧映射成一次音效提示（不做任何战斗演算）。
 * 优先级：大招/眩晕/DOT致死 > 闪避/暴击/格挡/阵亡 > 治疗/DOT/普攻命中 > 护盾/减益/增益；无事件返回 null。
 */
export function soundForFrame(frame: DirectorFrame | null | undefined): SfxName | null {
  if (!frame) return null;
  if (frame.spiritAction) return soundForSpiritFrame(frame.spiritAction);
  if (!frame.action) return null;
  const action = frame.action;
  if (action.actionType === 'ULTIMATE_SKILL') return 'battle.ultimate';
  if (action.actionType === 'STUN_SKIP') return 'battle.stun';
  if (action.actionType === 'DEFEATED_BY_DOT') return 'battle.dot';

  let hasStunSkipped = false;
  let hasDodge = false;
  let hasCrit = false;
  let hasBlock = false;
  let hasKill = false;
  let hasHeal = false;
  let hasDot = false;
  let hasDamage = false;
  let hasShield = false;
  let hasDebuff = false;
  let hasBuff = false;

  for (const event of action.events) {
    if (event.kind === 'STUN_SKIPPED') {
      hasStunSkipped = true;
    } else if (event.kind === 'DODGE') {
      hasDodge = true;
    } else if (event.kind === 'DAMAGE') {
      hasDamage = true;
      if (event.critical) hasCrit = true;
      if (event.blocked) hasBlock = true;
      if (event.killed) hasKill = true;
    } else if (event.kind === 'HEAL' || event.kind === 'HOT') {
      hasHeal = true;
    } else if (event.kind === 'DOT') {
      hasDot = true;
      if (event.killed) hasKill = true;
    } else if (event.kind === 'BUFF_APPLIED') {
      if (event.buffType === 'SHIELD') {
        hasShield = true;
      } else if (DEBUFF_BUFF_TYPES.has(event.buffType)) {
        hasDebuff = true;
      } else {
        hasBuff = true;
      }
    }
  }

  if (hasStunSkipped) return 'battle.stun';
  if (hasDodge) return 'battle.dodge';
  if (hasCrit) return 'battle.crit';
  if (hasBlock) return 'battle.block';
  if (hasKill && !hasDamage && hasDot) return 'battle.death';
  if (hasKill && hasDamage) return 'battle.death';
  if (hasHeal) return 'battle.heal';
  if (hasDot) return 'battle.dot';
  if (hasDamage) return 'battle.hit';
  if (hasShield) return 'battle.shield';
  if (hasDebuff) return 'battle.debuff';
  if (hasBuff) return 'battle.buff';
  return null;
}

/** 灵兽施法步音效：按战报实际效果给出治疗 / 击杀 / 伤害 / 增益提示。 */
export function soundForSpiritFrame(spiritAction: {
  events: readonly { kind: string }[];
}): SfxName | null {
  let hasDamage = false;
  let hasHeal = false;
  let hasKill = false;
  for (const event of spiritAction.events) {
    if (event.kind === 'DAMAGE' || event.kind === 'DOT') hasDamage = true;
    if (event.kind === 'HEAL' || event.kind === 'HOT') hasHeal = true;
    if (event.kind === 'DAMAGE' && (event as { killed?: boolean }).killed) hasKill = true;
  }
  if (hasKill) return 'battle.death';
  if (hasHeal) return 'battle.heal';
  if (hasDamage) return 'battle.cast.decree';
  return 'battle.buff';
}

/**
 * 按 395 武将显式 audioProfile 编排多段层次音效（起手 cast → 爆发 burst → 命中/状态反馈 hit）。
 * 零技能名正则回退，所有武将均从 hero-design-cards.json 生成的显式画像表解析。
 */
export function soundPlanForHeroAction(
  action: TurnActionFrame | null | undefined,
  templateId: string,
): ScheduledSfxCue[] {
  if (!action) return [];

  if (action.actionType === 'STUN_SKIP') {
    return [{ name: 'battle.stun', delayMs: 0, volumeScale: 0.85 }];
  }
  if (action.actionType === 'DEFEATED_BY_DOT') {
    return [
      { name: 'battle.dot', delayMs: 0, volumeScale: 0.88 },
      { name: 'battle.death', delayMs: 180, volumeScale: 0.9 },
    ];
  }

  const isUlt = action.actionType === 'ULTIMATE_SKILL';
  const profile = getHeroAudioProfile(templateId);
  const cues: ScheduledSfxCue[] = [];

  // Stage 1: 起手音（cast）
  if (isUlt) {
    cues.push(
      { name: 'battle.ultimate.cast', delayMs: 0, volumeScale: 0.92 },
      { name: profile.cast, delayMs: 35, playbackRate: profile.pitchScale },
    );
    // Stage 2: 绝技爆发音（burst）
    cues.push({ name: profile.burst, delayMs: 200, playbackRate: profile.pitchScale });
  } else {
    cues.push({ name: profile.cast, delayMs: 40, playbackRate: profile.pitchScale });
  }

  // Stage 3: 命中 / 暴击 / 格挡 / 闪避 / 治疗 / 持续伤害 / 护盾 / 减益 / 增益 / 阵亡反馈音
  let hasCrit = false;
  let hasBlock = false;
  let hasDamage = false;
  let hasDodge = false;
  let hasHeal = false;
  let hasDot = false;
  let hasShield = false;
  let hasDebuff = false;
  let hasBuff = false;
  let hasKill = false;

  for (const event of action.events) {
    if (event.kind === 'DAMAGE') {
      hasDamage = true;
      if (event.critical) hasCrit = true;
      if (event.blocked) hasBlock = true;
      if (event.killed) hasKill = true;
    } else if (event.kind === 'DODGE') {
      hasDodge = true;
    } else if (event.kind === 'HEAL' || event.kind === 'HOT') {
      hasHeal = true;
    } else if (event.kind === 'DOT') {
      hasDot = true;
      if (event.killed) hasKill = true;
    } else if (event.kind === 'BUFF_APPLIED') {
      if (event.buffType === 'SHIELD') {
        hasShield = true;
      } else if (DEBUFF_BUFF_TYPES.has(event.buffType)) {
        hasDebuff = true;
      } else {
        hasBuff = true;
      }
    }
  }

  const impactDelay = isUlt ? 300 : 185;
  if (hasCrit) {
    cues.push({ name: 'battle.crit', delayMs: impactDelay, volumeScale: 0.95 });
  } else if (hasBlock) {
    cues.push({ name: 'battle.block', delayMs: impactDelay, volumeScale: 0.9 });
  } else if (hasDamage) {
    cues.push({ name: isUlt ? 'battle.hit_heavy' : 'battle.hit', delayMs: impactDelay, volumeScale: 0.85 });
  } else if (hasDodge) {
    cues.push({ name: 'battle.dodge', delayMs: impactDelay });
  } else if (hasHeal) {
    cues.push({ name: 'battle.heal', delayMs: impactDelay });
  } else if (hasDot) {
    cues.push({ name: 'battle.dot', delayMs: impactDelay });
  } else if (hasShield) {
    cues.push({ name: 'battle.shield', delayMs: impactDelay });
  } else if (hasDebuff) {
    cues.push({ name: 'battle.debuff', delayMs: impactDelay });
  } else if (hasBuff) {
    cues.push({ name: 'battle.buff', delayMs: impactDelay });
  }

  if (hasKill) {
    cues.push({ name: 'battle.death', delayMs: impactDelay + 120, volumeScale: 0.9 });
  }

  // Ch.79：命中原版 skill_sounds 的现代技能，叠加原版 88 战斗 SFX 层（未命中技能保持既有计划不变）。
  for (const legacyCue of legacyBattleCuesForSkill(action.skillId, action.skillName)) {
    cues.push(legacyCue);
  }

  return cues;
}

/** Toast 语气 → 音效。 */
export function soundForToast(tone: 'success' | 'error' | 'info' | 'reward'): SfxName {
  if (tone === 'error') return 'ui.error';
  if (tone === 'reward') return 'ui.reward';
  if (tone === 'success') return 'ui.success';
  return 'ui.notify';
}
