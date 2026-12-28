/**
 * Stage-5 hero dedupe canonicalization.
 *
 * Canonical hero template ids are the original `general_templates` ids mapped as
 * `hero_gen_<gid>`. This map covers:
 * - 12 hand-written seed heroes that collided with original full-roster heroes;
 * - 15 original placeholder / same-quality stub rows.
 *
 * Legitimate cross-quality same-name heroes (e.g. low-tier campaign version and
 * high-tier collectible version) are intentionally NOT remapped.
 */
export const HERO_TEMPLATE_ID_REMAP: Readonly<Record<string, string>> = {
  hero_guanyu: 'hero_gen_67',
  hero_zhangfei: 'hero_gen_68',
  hero_zhaoyun: 'hero_gen_69',
  hero_zhugeliang: 'hero_gen_101',
  hero_huangzhong: 'hero_gen_96',
  hero_caocao: 'hero_gen_102',
  hero_dianwei: 'hero_gen_95',
  hero_zhangliao: 'hero_gen_76',
  hero_zhouyu: 'hero_gen_77',
  hero_sunshangxiang: 'hero_gen_3003',
  hero_lvbu: 'hero_gen_86',
  hero_diaochan: 'hero_gen_99',
  hero_gen_231: 'hero_gen_39',
  hero_gen_245: 'hero_gen_43',
  hero_gen_290: 'hero_gen_46',
  hero_gen_291: 'hero_gen_50',
  hero_gen_249: 'hero_gen_256',
  hero_gen_278: 'hero_gen_1119',
  hero_gen_279: 'hero_gen_209',
  hero_gen_280: 'hero_gen_1216',
  hero_gen_281: 'hero_gen_272',
  hero_gen_289: 'hero_gen_211',
  hero_gen_292: 'hero_gen_293',
  hero_gen_1219: 'hero_gen_1220',
  hero_gen_2018: 'hero_gen_1107',
  hero_gen_2021: 'hero_gen_1112',
  hero_gen_2024: 'hero_gen_1218',
};

/** Numeric general_templates id remap for dirty original rows. */
export const HERO_GID_REMAP: Readonly<Record<number, number>> = {
  231: 39,
  245: 43,
  290: 46,
  291: 50,
  249: 256,
  278: 1119,
  279: 209,
  280: 1216,
  281: 272,
  289: 211,
  292: 293,
  1219: 1220,
  2018: 1107,
  2021: 1112,
  2024: 1218,
};

export function canonicalizeHeroTemplateId(templateId: string): string {
  return HERO_TEMPLATE_ID_REMAP[templateId] ?? templateId;
}

export function canonicalizeHeroGid(gid: number): number {
  return HERO_GID_REMAP[gid] ?? gid;
}

/**
 * Canonicalizes `hero_gen_<gid>` ids only when they use a legacy numeric gid.
 * Clean canonical ids are returned unchanged.
 */
export function canonicalizeHeroTemplateNumericId(templateId: string): string {
  const direct = canonicalizeHeroTemplateId(templateId);
  if (direct !== templateId) return direct;
  const match = /^hero_gen_(\d+)$/.exec(templateId);
  if (!match) return templateId;
  const gid = Number(match[1]);
  const mapped = canonicalizeHeroGid(gid);
  return mapped === gid ? templateId : `hero_gen_${mapped}`;
}

/**
 * Persisted `player_general_upgrades.general_id` uses `general_<gid>`.
 * Accepts both `general_<gid>` and bare numeric ids, preserving the original shape.
 */
export function canonicalizeGeneralUpgradeId(generalId: string): string {
  const hasPrefix = generalId.startsWith('general_');
  const raw = hasPrefix ? generalId.slice('general_'.length) : generalId;
  if (!/^\d+$/.test(raw)) return generalId;
  const gid = Number(raw);
  const mapped = canonicalizeHeroGid(gid);
  if (mapped === gid) return generalId;
  return `${hasPrefix ? 'general_' : ''}${mapped}`;
}

/**
 * Persisted reward currency ids may reference hero templates:
 * `hero:<templateId>` or `hero_fragment:<templateId>`.
 */
export function canonicalizeHeroCurrencyId(currencyId: string): string {
  for (const prefix of ['hero_fragment:', 'hero:'] as const) {
    if (currencyId.startsWith(prefix)) {
      const templateId = currencyId.slice(prefix.length);
      return `${prefix}${canonicalizeHeroTemplateNumericId(templateId)}`;
    }
  }
  return currencyId;
}

/** Returns true when the template id is an old id that must be canonicalized. */
export function isLegacyHeroTemplateId(templateId: string): boolean {
  return templateId in HERO_TEMPLATE_ID_REMAP;
}
