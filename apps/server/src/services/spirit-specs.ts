/**
 * Phase 9.5 WP3 — 灵兽专精等级 / 解锁判定 / 战斗属性换算（纯函数，不触碰数据库）。
 *
 * - 等级与解锁谓词与 /spirits/state 面板完全一致（deriveSpecLevel / computeSpiritSpecStates）；
 * - 战斗属性统一走 @js/shared 的 resolveSpiritSpecAttributeBonuses（与 WP10 词条同口径）；
 * - 仅依赖 spirits-config（配置索引），不依赖 battle-context，避免循环引用。
 */
import {
  resolveSpiritSpecAttributeBonuses,
  type SpiritSpecState,
  type SpiritsParityData,
  type Wp10PropertyAttributeBonuses,
} from '@js/shared';
import { getSpiritIndex } from './spirits-config.js';

/** 解析 player_spirit_states.specs_json → { [specTypeId]: { exp } }；损坏字段按未培养处理。 */
export function parseSpiritSpecsJson(raw: string): Record<string, { exp: number }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const specs: Record<string, { exp: number }> = {};
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    const rawExp = value && typeof value === 'object' ? (value as { exp?: unknown }).exp : undefined;
    const exp = typeof rawExp === 'number' && Number.isFinite(rawExp) ? Math.max(0, Math.floor(rawExp)) : 0;
    if (exp > 0) specs[key] = { exp };
  }
  return specs;
}

/** 累计经验 → 特技等级（逐级扣减 spirit_spec_exps[level]）。 */
export function deriveSpecLevel(
  exp: number,
  specExpByLevel: ReadonlyMap<number, number>,
): { level: number; expToNext: number } {
  let remaining = Math.max(0, Math.floor(exp));
  let level = 0;
  for (let candidate = 1; candidate <= 100; candidate += 1) {
    const need = specExpByLevel.get(candidate) ?? 0;
    if (need <= 0) break;
    if (remaining < need) return { level, expToNext: need - remaining };
    remaining -= need;
    level = candidate;
  }
  return { level, expToNext: 0 };
}

/** 8 大特技当前状态（面板展示与战斗加成共用同一份计算）。 */
export function computeSpiritSpecStates(
  parity: SpiritsParityData,
  specs: Readonly<Record<string, { exp: number }>>,
  spiritLevel: number,
): SpiritSpecState[] {
  const index = getSpiritIndex(parity);
  return parity.spiritSpecTypes.map((specType) => {
    const entry = specs[String(specType.id)];
    const exp = entry?.exp ?? 0;
    const { level, expToNext } = deriveSpecLevel(exp, index.specExpByLevel);
    const param = index.specParamById.get(specType.id * 1000 + level) ?? 0;
    const prerequisiteLevel =
      specType.unlockSpecType != null && specType.unlockSpecLevel != null
        ? deriveSpecLevel(specs[String(specType.unlockSpecType)]?.exp ?? 0, index.specExpByLevel).level >=
          specType.unlockSpecLevel
        : true;
    return {
      specTypeId: specType.id,
      type: specType.type,
      spec: specType.spec,
      desc: specType.desc,
      level,
      exp,
      expToNext,
      param,
      unlocked: spiritLevel >= specType.unlockSpiritLevel && prerequisiteLevel,
      unlockSpiritLevel: specType.unlockSpiritLevel,
      levelCap: specType.levelCap,
    };
  });
}

/**
 * 玩家灵兽状态行 → 专精提供的全队战斗属性加成。
 * 未解锁 / 等级 0（param=0）时返回空加成，不改变任何面板与战力。
 */
export function resolveSpiritSpecBonuses(
  parity: SpiritsParityData,
  row: { level: number; specsJson: string },
): Wp10PropertyAttributeBonuses {
  const states = computeSpiritSpecStates(parity, parseSpiritSpecsJson(row.specsJson), row.level);
  return resolveSpiritSpecAttributeBonuses(states);
}
