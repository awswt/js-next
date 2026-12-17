/**
 * 音频与资源目录：逻辑事件 → manifest 中真实存在的 MP3 路径。
 * 所有路径相对于 public/assets，由 AudioManager 统一经 resolveAssetUrl 解析。
 */
import type { DirectorFrame } from '../scenes/battle/battle-director';

export const BGM_CATALOG = {
  capital: 'audio/bgm_capital/bgm_capital.mp3',
  campaign: 'audio/bgm_campaign/bgm_campaign.mp3',
} as const;
export type BgmTrack = keyof typeof BGM_CATALOG;

export const SFX_CATALOG = {
  'ui.click': 'audio/ui_sound/pickup.mp3',
  'ui.success': 'audio/ui_sound/pass.mp3',
  'ui.notify': 'audio/ui_sound/notify.mp3',
  'ui.error': 'audio/battle_sound/dodge_01.mp3',
  'battle.hit': 'audio/battle_sound/hittarget_00.mp3',
  'battle.crit': 'audio/battle_sound/special_01.mp3',
  'battle.dodge': 'audio/battle_sound/dodge_01.mp3',
  'battle.heal': 'audio/battle_sound/recover_01.mp3',
  'battle.ultimate': 'audio/battle_sound/roar_01.mp3',
  'battle.buff': 'audio/battle_sound/magic_01.mp3',
  'battle.thunder': 'audio/battle_sound/thunder_01.mp3',
} as const;
export type SfxName = keyof typeof SFX_CATALOG;

/** 每种音效的相对增益，避免受击叠音盖过技能与 UI。 */
export const SFX_GAIN: Readonly<Record<SfxName, number>> = {
  'ui.click': 0.55,
  'ui.success': 0.85,
  'ui.notify': 0.7,
  'ui.error': 0.8,
  'battle.hit': 0.72,
  'battle.crit': 1,
  'battle.dodge': 0.6,
  'battle.heal': 0.75,
  'battle.ultimate': 1,
  'battle.buff': 0.55,
  'battle.thunder': 0.9,
};

/**
 * 纯函数：把权威战报回放的当前帧映射成一次音效提示（不做任何战斗演算）。
 * 优先级：大招/暴击/闪避/治疗 > 普攻命中 > 增益；无事件返回 null。
 */
export function soundForFrame(frame: DirectorFrame | null | undefined): SfxName | null {
  if (!frame || !frame.action) return null;
  const action = frame.action;
  if (action.actionType === 'ULTIMATE_SKILL') return 'battle.ultimate';
  if (action.actionType === 'STUN_SKIP' || action.actionType === 'DEFEATED_BY_DOT') return 'battle.heal';
  const kinds = new Set(action.events.map((event) => event.kind));
  if (kinds.has('DODGE')) return 'battle.dodge';
  for (const event of action.events) {
    if (event.kind === 'DAMAGE' && event.critical) return 'battle.crit';
  }
  if (kinds.has('HEAL') || kinds.has('HOT')) return 'battle.heal';
  if (kinds.has('DAMAGE') || kinds.has('DOT')) return 'battle.hit';
  if (kinds.has('BUFF_APPLIED')) return 'battle.buff';
  return null;
}

/** Toast 语气 → 音效。 */
export function soundForToast(tone: 'success' | 'error' | 'info' | 'reward'): SfxName {
  if (tone === 'error') return 'ui.error';
  if (tone === 'success' || tone === 'reward') return 'ui.success';
  return 'ui.notify';
}
