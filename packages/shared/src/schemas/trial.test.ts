import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseTrialSeed, TrialSeedSchema, validateTrialSeed } from './trial.schema.js';

const raw = JSON.parse(readFileSync(path.resolve(process.cwd(), '../../data/tables/seed/trial.json'), 'utf8'));

describe('trial seed schema', () => {
  it('accepts trial.json and anchors origin literals', () => {
    const seed = TrialSeedSchema.parse(raw);
    expect(seed.campaigns).toHaveLength(7); // ref: campaigns idcampaign_type=3
    expect(seed.categories).toHaveLength(60); // ref: campaign_copy_categorys type3
    expect(seed.bonusLevels).toHaveLength(5); // ref: trial_battle_bonuss
    expect(seed.serverOpenAwards).toHaveLength(14); // ref: server_open_trial_awards
    expect(seed.campaigns[2]).toEqual({ id: 125, name: '晋级挑战', troopCount: 56 }); // ref: campaigns id=125
    expect(seed.bonusLevels[0]!.exp).toBe('4*l*5*l'); // ref: trial_battle_bonuss exp
    expect(seed.serverOpenAwards[0]).toEqual({ day: 0, exp: 50000 }); // ref: server_open_trial_awards day=0
    expect(seed.serverOpenAwards[13]).toEqual({ day: 13, exp: 700000 }); // ref: server_open_trial_awards day=13
    for (const st of seed.stages) expect(st.troops).toHaveLength(3);
  });

  it('rejects wrong row counts, bad FK, unmapped heroId and eval injection', () => {
    expect(TrialSeedSchema.safeParse({ ...raw, categories: raw.categories.slice(1) }).success).toBe(false);
    const badCat = structuredClone(raw);
    badCat.categories[0].categoryId = badCat.categories[1].categoryId; // duplicate (campaignId,categoryId)
    expect(() => validateTrialSeed(badCat)).toThrow();
    const badHero = structuredClone(raw);
    badHero.stages[0].troops[0].armys[0].heroId = 'hero_missing_xyz';
    expect(() => parseTrialSeed(badHero, new Set(['hero_gen_70']))).toThrow();
    const badMain = structuredClone(raw);
    badMain.stages[0].troops[0].armys[0].heroId = 'hero_main';
    expect(() => validateTrialSeed(badMain)).toThrow();
    const badFormula = structuredClone(raw);
    badFormula.bonusLevels[0].exp = 'constructor.constructor("return process")()';
    expect(TrialSeedSchema.safeParse(badFormula).success).toBe(false);
  });
});
