/**
 * Stage-5 武将同名去重：存档迁移与旧备份归一化回归。
 * - 旧种子武将 id / 旧脏行 id 重复拥有时合并保留行并迁移全部行 uuid 引用；
 * - 碎片、将魂、天赋、羁绊套装、符文槽、通用升级、英雄货币与 JSON 奖励同步归一；
 * - migrateDatabase 启动时自动执行，重复执行幂等；
 * - 旧备份导入前 canonicalizeBackupRows 纯函数同样归一。
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import {
  arenaRankings,
  formationSetHeroes,
  formationSets,
  playerAmulets,
  playerEquipment,
  playerFormations,
  playerFragments,
  playerGeneralUpgrades,
  playerHeroes,
  playerMails,
  players,
  users,
  wp7PlayerCurrencies,
  wp9HeroTalents,
  wp9Souls,
  wp9SoulTransforms,
} from '../db/schema.js';
import { getP7Tables } from '../db/p7-artifact-gem.schema.js';
import { getWp10Tables } from '../db/wp10-equipment-tech.schema.js';
import { createDatabase, migrateDatabase, type DatabaseHandle } from '../db/client.js';
import {
  canonicalizeBackupRows,
  canonicalizePersistedHeroSaves,
} from '../db/hero-id-migration.js';

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

async function openMigratedDb(): Promise<DatabaseHandle> {
  const dir = await mkdtemp(path.join(tmpdir(), 'js-hero-dedupe-'));
  tempDirs.push(dir);
  const handle = await createDatabase({ dialect: 'sqlite', url: `file:${path.join(dir, 'test.db')}` });
  await migrateDatabase(handle);
  return handle;
}

async function seedPlayer(handle: DatabaseHandle): Promise<void> {
  await handle.withTransaction(async (tx) => {
    await tx.insert(users).values({
      id: 'u1',
      username: 'hero_dedupe_user',
      passwordHash: null,
      createdAt: 1,
      lastLoginAt: 1,
    });
    await tx.insert(players).values({
      id: 'p1',
      userId: 'u1',
      name: 'hero-dedupe-player',
      lastStaminaAt: 1,
      createdAt: 1,
      updatedAt: 1,
    });
  });
}

async function rowsOf(handle: DatabaseHandle, table: string): Promise<Array<Record<string, unknown>>> {
  return (await handle.db.all(sql.raw(`SELECT * FROM "${table}"`))) as Array<
    Record<string, unknown>
  >;
}

describe('Stage-5 hero dedupe save migration', () => {
  it('merges duplicate heroes, transfers row-uuid refs and canonicalizes JSON/rewards idempotently', async () => {
    const handle = await openMigratedDb();
    try {
      await seedPlayer(handle);
      const p7 = getP7Tables();
      const wp10 = getWp10Tables();
      await handle.withTransaction(async (tx) => {
        await tx.insert(playerHeroes).values([
          {
            id: 'hero-old',
            playerId: 'p1',
            templateId: 'hero_guanyu',
            level: 30,
            star: 3,
            exp: 100,
            isMainHero: false,
            equipmentJson: '{"weapon":"w1"}',
            amuletId: 'am1',
            createdAt: 100,
            updatedAt: 200,
          },
          {
            id: 'hero-new',
            playerId: 'p1',
            templateId: 'hero_gen_67',
            level: 20,
            star: 5,
            exp: 50,
            isMainHero: true,
            equipmentJson: '{}',
            amuletId: null,
            createdAt: 150,
            updatedAt: 180,
          },
          {
            id: 'hero-dirty',
            playerId: 'p1',
            templateId: 'hero_gen_249',
            level: 10,
            star: 2,
            exp: 0,
            isMainHero: false,
            createdAt: 120,
            updatedAt: 130,
          },
          {
            id: 'hero-lubu',
            playerId: 'p1',
            templateId: 'hero_lvbu',
            level: 5,
            star: 1,
            exp: 0,
            isMainHero: false,
            createdAt: 110,
            updatedAt: 110,
          },
        ]);
        await tx.insert(playerFormations).values({
          playerId: 'p1',
          slot0: 'hero-old',
          slot1: 'hero-new',
          slot2: 'hero-dirty',
          slot3: 'hero-lubu',
          updatedAt: 200,
        });
        await tx.insert(formationSets).values([
          {
            id: 'set1',
            playerId: 'p1',
            idset: 1,
            name: 'set-one',
            createdAt: 1,
            updatedAt: 1,
          },
          {
            id: 'set2',
            playerId: 'p1',
            idset: 2,
            name: 'set-two',
            createdAt: 1,
            updatedAt: 1,
          },
        ]);
        await tx.insert(formationSetHeroes).values([
          { playerId: 'p1', setId: 'set1', heroId: 'hero-old', slot: 0, createdAt: 1 },
          { playerId: 'p1', setId: 'set1', heroId: 'hero-new', slot: 1, createdAt: 1 },
          { playerId: 'p1', setId: 'set2', heroId: 'hero-old', slot: 0, createdAt: 1 },
        ]);
        await tx.insert(playerEquipment).values({
          id: 'eq1',
          playerId: 'p1',
          itemId: 'item-1',
          equippedHeroId: 'hero-old',
          createdAt: 1,
          updatedAt: 1,
        });
        await tx.insert(playerAmulets).values({
          id: 'amu1',
          playerId: 'p1',
          amuletId: 'amulet-1',
          equippedHeroId: 'hero-old',
          createdAt: 1,
        });
        await tx.insert(p7.p7PlayerArtifacts).values({
          id: 'art1',
          playerId: 'p1',
          templateId: 'artifact-1',
          equippedHeroId: 'hero-old',
          createdAt: 1,
          updatedAt: 1,
        });
        await tx.insert(p7.p7HeroGemSuits).values([
          {
            id: 'p1:hero-old',
            playerId: 'p1',
            heroId: 'hero-old',
            activeSuitId: 'suit-old',
            updatedAt: 10,
          },
          {
            id: 'p1:hero-new',
            playerId: 'p1',
            heroId: 'hero-new',
            activeSuitId: '',
            updatedAt: 5,
          },
        ]);
        await tx.insert(wp10.wp10Runes).values([
          {
            id: 'rune-old-conflict',
            playerId: 'p1',
            templateId: 1,
            runeType: 1,
            equippedHeroId: 'hero-old',
            slotIndex: 0,
            createdAt: 1,
            updatedAt: 1,
          },
          {
            id: 'rune-new',
            playerId: 'p1',
            templateId: 2,
            runeType: 1,
            equippedHeroId: 'hero-new',
            slotIndex: 0,
            createdAt: 1,
            updatedAt: 1,
          },
          {
            id: 'rune-old-free',
            playerId: 'p1',
            templateId: 3,
            runeType: 1,
            equippedHeroId: 'hero-old',
            slotIndex: 1,
            createdAt: 1,
            updatedAt: 1,
          },
        ]);
        await tx.insert(wp9Souls).values([
          {
            id: 'soul-old',
            playerId: 'p1',
            heroId: 'hero-old',
            blue: 3,
            purple: 2,
            orange: 1,
            red: 0,
            soulLevel: 5,
            soulExp: 10,
            skillPoints: 4,
            gatherLevel: 2,
            gatherUsedToday: 2,
            gatherDate: '2026-12-27',
            updatedAt: 50,
          },
          {
            id: 'soul-new',
            playerId: 'p1',
            heroId: 'hero-new',
            blue: 1,
            purple: 7,
            orange: 0,
            red: 1,
            soulLevel: 8,
            soulExp: 5,
            skillPoints: 5,
            gatherLevel: 3,
            gatherUsedToday: 3,
            gatherDate: '2026-12-27',
            updatedAt: 40,
          },
        ]);
        await tx.insert(wp9HeroTalents).values([
          {
            id: 'talent-old',
            playerId: 'p1',
            heroId: 'hero-old',
            rank: 2,
            attemptsUsed: 1,
            attemptsDate: '2026-12-27',
            updatedAt: 20,
          },
          {
            id: 'talent-new',
            playerId: 'p1',
            heroId: 'hero-new',
            rank: 4,
            attemptsUsed: 2,
            attemptsDate: '2026-12-27',
            updatedAt: 30,
          },
        ]);
        await tx.insert(wp9SoulTransforms).values({
          id: 'transform-1',
          playerId: 'p1',
          heroId: 'hero-old',
          sourceColor: 'blue',
          targetColor: 'purple',
          sourceAmount: 3,
          targetAmount: 1,
          reason: 'test',
          createdAt: 1,
        });
        await tx.insert(playerFragments).values([
          { playerId: 'p1', templateId: 'hero_guanyu', quantity: 10, updatedAt: 10 },
          { playerId: 'p1', templateId: 'hero_gen_67', quantity: 5, updatedAt: 20 },
          { playerId: 'p1', templateId: 'hero_gen_249', quantity: 2, updatedAt: 30 },
        ]);
        await tx.insert(playerGeneralUpgrades).values([
          { playerId: 'p1', generalId: 'general_231', level: 10, exp: 50, updatedAt: 10 },
          { playerId: 'p1', generalId: 'general_39', level: 8, exp: 70, updatedAt: 20 },
          { playerId: 'p1', generalId: 'general_2021', level: 3, exp: 5, updatedAt: 30 },
        ]);
        await tx.insert(wp7PlayerCurrencies).values([
          { playerId: 'p1', currency: 'hero:hero_guanyu', amount: 4, updatedAt: 10 },
          { playerId: 'p1', currency: 'hero:hero_gen_67', amount: 6, updatedAt: 20 },
          { playerId: 'p1', currency: 'hero_fragment:hero_gen_249', amount: 2, updatedAt: 30 },
        ]);
        await tx.insert(playerMails).values({
          id: 'mail-1',
          playerId: 'p1',
          senderName: 'system',
          title: 'reward',
          attachmentsJson: JSON.stringify([
            { type: 'CURRENCY', amount: 1, currencyId: 'hero:hero_guanyu' },
            { type: 'CURRENCY', amount: 1, currencyId: 'hero_fragment:hero_gen_249' },
          ]),
          createdAt: 1,
        });
        await tx.insert(arenaRankings).values({
          playerId: 'p1',
          rank: 1,
          defenseFormationJson: JSON.stringify([{ slot: 0, heroId: 'hero-old' }]),
          updatedAt: 1,
        });
      });

      await canonicalizePersistedHeroSaves(handle);
      const assertMigrated = async (): Promise<void> => {
        const heroes = await rowsOf(handle, 'player_heroes');
        expect(heroes).toHaveLength(3);
        const byId = new Map(heroes.map((row) => [String(row.id), row]));
        expect(byId.has('hero-old')).toBe(false);
        const merged = byId.get('hero-new')!;
        expect(merged.template_id).toBe('hero_gen_67');
        expect(merged.level).toBe(30);
        expect(merged.star).toBe(5);
        expect(merged.exp).toBe(100);
        expect(Number(merged.is_main_hero)).toBe(1);
        expect(merged.equipment_json).toBe('{"weapon":"w1"}');
        expect(merged.amulet_id).toBe('am1');
        expect(merged.created_at).toBe(100);
        expect(merged.updated_at).toBe(200);
        expect(byId.get('hero-dirty')?.template_id).toBe('hero_gen_256');
        expect(byId.get('hero-lubu')?.template_id).toBe('hero_gen_86');

        const formation = (await rowsOf(handle, 'player_formations'))[0]!;
        expect(formation.slot0).toBeNull();
        expect(formation.slot1).toBe('hero-new');
        expect(formation.slot2).toBe('hero-dirty');
        expect(formation.slot3).toBe('hero-lubu');

        const setHeroes = await rowsOf(handle, 'formation_set_heroes');
        expect(setHeroes).toHaveLength(2);
        expect(setHeroes.map((row) => `${row.set_id}:${row.hero_id}:${row.slot}`).sort()).toEqual([
          'set1:hero-new:1',
          'set2:hero-new:0',
        ]);

        expect((await rowsOf(handle, 'player_equipment'))[0]?.equipped_hero_id).toBe('hero-new');
        expect((await rowsOf(handle, 'player_amulets'))[0]?.equipped_hero_id).toBe('hero-new');
        expect((await rowsOf(handle, 'p7_player_artifacts'))[0]?.equipped_hero_id).toBe(
          'hero-new',
        );
        const suits = await rowsOf(handle, 'p7_hero_gem_suits');
        expect(suits).toHaveLength(1);
        expect(suits[0]).toMatchObject({
          id: 'p1:hero-new',
          hero_id: 'hero-new',
          active_suit_id: 'suit-old',
        });
        const runes = await rowsOf(handle, 'p9_wp10_player_runes');
        const runeById = new Map(runes.map((row) => [String(row.id), row]));
        expect(runeById.get('rune-old-conflict')?.equipped_hero_id).toBeNull();
        expect(runeById.get('rune-old-free')?.equipped_hero_id).toBe('hero-new');

        const souls = await rowsOf(handle, 'player_souls');
        expect(souls).toHaveLength(1);
        expect(souls[0]).toMatchObject({
          id: 'soul-new',
          hero_id: 'hero-new',
          blue: 4,
          purple: 9,
          orange: 1,
          red: 1,
          soul_level: 8,
          soul_exp: 10,
          skill_points: 9,
          gather_level: 3,
          gather_used_today: 5,
        });
        const talents = await rowsOf(handle, 'player_hero_talents');
        expect(talents).toHaveLength(1);
        expect(talents[0]).toMatchObject({
          id: 'talent-new',
          hero_id: 'hero-new',
          rank: 4,
          attempts_used: 3,
        });
        expect((await rowsOf(handle, 'player_soul_transforms'))[0]?.hero_id).toBe('hero-new');

        const fragments = await rowsOf(handle, 'player_fragments');
        expect(fragments).toHaveLength(2);
        const fragByTemplate = new Map(fragments.map((row) => [String(row.template_id), row]));
        expect(fragByTemplate.get('hero_gen_67')?.quantity).toBe(15);
        expect(fragByTemplate.get('hero_gen_256')?.quantity).toBe(2);

        const upgrades = await rowsOf(handle, 'player_general_upgrades');
        expect(upgrades).toHaveLength(2);
        const upgradeByGeneral = new Map(upgrades.map((row) => [String(row.general_id), row]));
        expect(upgradeByGeneral.get('general_39')).toMatchObject({ level: 10, exp: 70 });
        expect(upgradeByGeneral.get('general_1112')).toMatchObject({ level: 3, exp: 5 });

        const currencies = await rowsOf(handle, 'wp7_player_currencies');
        const currencyMap = new Map(currencies.map((row) => [String(row.currency), row.amount]));
        expect(currencyMap.size).toBe(2);
        expect(currencyMap.get('hero:hero_gen_67')).toBe(10);
        expect(currencyMap.get('hero_fragment:hero_gen_256')).toBe(2);

        const mail = (await rowsOf(handle, 'player_mails'))[0]!;
        expect(JSON.parse(String(mail.attachments_json))).toEqual([
          { type: 'CURRENCY', amount: 1, currencyId: 'hero:hero_gen_67' },
          { type: 'CURRENCY', amount: 1, currencyId: 'hero_fragment:hero_gen_256' },
        ]);
        const arena = (await rowsOf(handle, 'arena_rankings'))[0]!;
        expect(JSON.parse(String(arena.defense_formation_json))).toEqual([
          { slot: 0, heroId: 'hero-new' },
        ]);
      };

      await assertMigrated();
      await canonicalizePersistedHeroSaves(handle);
      await assertMigrated();
    } finally {
      await handle.close();
    }
  });

  it('runs automatically from migrateDatabase on startup', async () => {
    const handle = await openMigratedDb();
    try {
      await seedPlayer(handle);
      await handle.withTransaction(async (tx) => {
        await tx.insert(playerHeroes).values({
          id: 'startup-hero',
          playerId: 'p1',
          templateId: 'hero_zhugeliang',
          level: 1,
          star: 1,
          exp: 0,
          isMainHero: false,
          createdAt: 1,
          updatedAt: 1,
        });
        await tx.insert(playerFragments).values({
          playerId: 'p1',
          templateId: 'hero_zhugeliang',
          quantity: 3,
          updatedAt: 1,
        });
      });
      await migrateDatabase(handle);
      const heroes = await rowsOf(handle, 'player_heroes');
      expect(heroes).toHaveLength(1);
      expect(heroes[0]?.template_id).toBe('hero_gen_101');
      const fragments = await rowsOf(handle, 'player_fragments');
      expect(fragments[0]?.template_id).toBe('hero_gen_101');
    } finally {
      await handle.close();
    }
  });

  it('canonicalizes legacy backup rows before restore', () => {
    const rows: Record<string, Record<string, unknown>[]> = {
      players: [{ id: 'p1' }],
      heroes: [
        {
          id: 'old',
          playerId: 'p1',
          templateId: 'hero_guanyu',
          level: 10,
          star: 2,
          exp: 3,
          isMainHero: false,
          equipmentJson: '{}',
          amuletId: null,
          createdAt: 1,
          updatedAt: 2,
        },
        {
          id: 'new',
          playerId: 'p1',
          templateId: 'hero_gen_67',
          level: 5,
          star: 4,
          exp: 9,
          isMainHero: true,
          equipmentJson: '{"weapon":"w1"}',
          amuletId: 'am1',
          createdAt: 3,
          updatedAt: 4,
        },
        {
          id: 'dirty',
          playerId: 'p1',
          templateId: 'hero_gen_249',
          level: 1,
          star: 1,
          exp: 0,
          isMainHero: false,
          equipmentJson: '{}',
          amuletId: null,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      formations: [{ playerId: 'p1', slot0: 'old', slot1: 'new', slot2: 'dirty' }],
      formationSetHeroes: [
        { playerId: 'p1', setId: 's1', heroId: 'old', slot: 0 },
        { playerId: 'p1', setId: 's1', heroId: 'new', slot: 1 },
      ],
      equipment: [{ playerId: 'p1', id: 'e1', equippedHeroId: 'old' }],
      fragments: [
        { playerId: 'p1', templateId: 'hero_guanyu', quantity: 2, updatedAt: 1 },
        { playerId: 'p1', templateId: 'hero_gen_67', quantity: 3, updatedAt: 2 },
        { playerId: 'p1', templateId: 'hero_gen_249', quantity: 4, updatedAt: 3 },
      ],
      playerGeneralUpgrades: [
        { playerId: 'p1', generalId: 'general_231', level: 3, exp: 1, updatedAt: 1 },
        { playerId: 'p1', generalId: 'general_39', level: 5, exp: 9, updatedAt: 2 },
      ],
      wp7PlayerCurrencies: [
        { playerId: 'p1', currency: 'hero:hero_guanyu', amount: 2, updatedAt: 1 },
        { playerId: 'p1', currency: 'hero:hero_gen_67', amount: 5, updatedAt: 2 },
      ],
      playerMails: [
        {
          playerId: 'p1',
          id: 'mail',
          attachmentsJson: JSON.stringify([{ currencyId: 'hero:hero_lvbu' }]),
        },
      ],
      p7DongtianDispatches: [{ playerId: 'p1', id: 'dis', heroIdsJson: JSON.stringify(['old']) }],
      p7HeroGemSuits: [
        {
          playerId: 'p1',
          id: 'p1:old',
          heroId: 'old',
          activeSuitId: 'suit',
          updatedAt: 5,
        },
        {
          playerId: 'p1',
          id: 'p1:new',
          heroId: 'new',
          activeSuitId: '',
          updatedAt: 1,
        },
      ],
      wp9Souls: [
        { playerId: 'p1', heroId: 'old', blue: 1, purple: 2, orange: 0, red: 0, skillPoints: 2 },
        { playerId: 'p1', heroId: 'new', blue: 3, purple: 4, orange: 1, red: 0, skillPoints: 1 },
      ],
      wp10Runes: [
        { playerId: 'p1', id: 'r1', equippedHeroId: 'old', slotIndex: 0 },
        { playerId: 'p1', id: 'r2', equippedHeroId: 'new', slotIndex: 0 },
      ],
    };
    canonicalizeBackupRows(rows);

    expect(rows.heroes?.map((row) => row.id)).toEqual(['new', 'dirty']);
    expect(rows.heroes?.find((row) => row.id === 'new')).toMatchObject({
      templateId: 'hero_gen_67',
      level: 10,
      star: 4,
      exp: 9,
      isMainHero: true,
      equipmentJson: '{"weapon":"w1"}',
      amuletId: 'am1',
    });
    expect(rows.heroes?.find((row) => row.id === 'dirty')?.templateId).toBe('hero_gen_256');
    expect(rows.formations?.[0]).toMatchObject({ slot0: null, slot1: 'new', slot2: 'dirty' });
    expect(rows.formationSetHeroes).toEqual([{ playerId: 'p1', setId: 's1', heroId: 'new', slot: 1 }]);
    expect(rows.equipment?.[0]?.equippedHeroId).toBe('new');
    const fragments = new Map(rows.fragments?.map((row) => [row.templateId, row.quantity]));
    expect(fragments.get('hero_gen_67')).toBe(5);
    expect(fragments.get('hero_gen_256')).toBe(4);
    const upgrades = new Map(rows.playerGeneralUpgrades?.map((row) => [row.generalId, row]));
    expect(upgrades.get('general_39')).toMatchObject({ level: 5, exp: 9 });
    const currencies = new Map(rows.wp7PlayerCurrencies?.map((row) => [row.currency, row.amount]));
    expect(currencies.get('hero:hero_gen_67')).toBe(7);
    expect(JSON.parse(String(rows.playerMails?.[0]?.attachmentsJson))).toEqual([
      { currencyId: 'hero:hero_gen_86' },
    ]);
    expect(JSON.parse(String(rows.p7DongtianDispatches?.[0]?.heroIdsJson))).toEqual(['new']);
    expect(rows.p7HeroGemSuits).toHaveLength(1);
    expect(rows.p7HeroGemSuits?.[0]).toMatchObject({
      id: 'p1:new',
      heroId: 'new',
      activeSuitId: 'suit',
    });
    expect(rows.wp9Souls).toHaveLength(1);
    expect(rows.wp9Souls?.[0]).toMatchObject({ heroId: 'new', blue: 4, purple: 6, skillPoints: 3 });
    const runes = new Map(rows.wp10Runes?.map((row) => [row.id, row]));
    expect(runes.get('r1')?.equippedHeroId).toBeNull();
    expect(runes.get('r1')?.slotIndex).toBeNull();
    expect(runes.get('r2')?.equippedHeroId).toBe('new');

    const snapshot = JSON.stringify(rows);
    canonicalizeBackupRows(rows);
    expect(JSON.stringify(rows)).toBe(snapshot);
  });

  it('prevents equipment/amulet slot collision, prefix corruption, and daily counter reset', () => {
    const rows: Record<string, Record<string, unknown>[]> = {
      players: [{ id: 'p1' }],
      heroes: [
        { id: 'old', playerId: 'p1', templateId: 'hero_guanyu', level: 5, star: 2, exp: 0, isMainHero: false, equipmentJson: '{}', amuletId: null, createdAt: 1, updatedAt: 1 },
        { id: 'new', playerId: 'p1', templateId: 'hero_gen_67', level: 10, star: 4, exp: 0, isMainHero: false, equipmentJson: '{}', amuletId: null, createdAt: 2, updatedAt: 2 },
      ],
      wp10Equipment: [
        { playerId: 'p1', id: 'e-old-w', equippedHeroId: 'old', slot: 'WEAPON' },
        { playerId: 'p1', id: 'e-new-w', equippedHeroId: 'new', slot: 'WEAPON' },
        { playerId: 'p1', id: 'e-old-a', equippedHeroId: 'old', slot: 'ARMOR' },
      ],
      wp10Amulets: [
        { playerId: 'p1', id: 'am-old', equippedHeroId: 'old' },
        { playerId: 'p1', id: 'am-new', equippedHeroId: 'new' },
      ],
      wp14aGodListState: [
        { playerId: 'p1', slotEquipsJson: JSON.stringify({ '1': 'old', '2': 'new' }) },
      ],
      dongtianDispatches: [
        { playerId: 'p1', heroIdsJson: JSON.stringify(['old', 'new']) },
      ],
      playerMails: [
        {
          playerId: 'p1',
          attachmentsJson: JSON.stringify([
            { note: 'hero_gen_2490', extra: 'general_2491', real: 'hero_gen_249' },
          ]),
        },
      ],
      wp9Souls: [
        { playerId: 'p1', heroId: 'new', blue: 1, purple: 0, orange: 0, red: 0, soulLevel: 1, soulExp: 0, skillPoints: 0, gatherLevel: 1, gatherDate: null, gatherUsedToday: 0, updatedAt: 1 },
        { playerId: 'p1', heroId: 'old', blue: 2, purple: 0, orange: 0, red: 0, soulLevel: 1, soulExp: 0, skillPoints: 0, gatherLevel: 1, gatherDate: '2026-12-28', gatherUsedToday: 3, updatedAt: 2 },
      ],
      p7HeroGemSuits: [
        { id: 'p1:old', playerId: 'p1', heroId: 'old', activeSuitId: 'suit_old', updatedAt: 5 },
        { id: 'p1:new', playerId: 'p1', heroId: 'new', activeSuitId: 'suit_new', updatedAt: 4 },
      ],
      p7Gems: [
        { id: 'gem-old-null', playerId: 'p1', equippedHeroId: 'old', socketIndex: null },
        { id: 'gem-new-null', playerId: 'p1', equippedHeroId: 'new', socketIndex: null },
      ],
    };

    canonicalizeBackupRows(rows);

    const eqById = new Map(rows.wp10Equipment?.map((r) => [r.id, r]));
    expect(eqById.get('e-new-w')?.equippedHeroId).toBe('new');
    expect(eqById.get('e-old-w')?.equippedHeroId).toBeNull();
    expect(eqById.get('e-old-a')?.equippedHeroId).toBe('new');

    const amById = new Map(rows.wp10Amulets?.map((r) => [r.id, r]));
    expect(amById.get('am-new')?.equippedHeroId).toBe('new');
    expect(amById.get('am-old')?.equippedHeroId).toBeNull();

    expect(JSON.parse(String(rows.wp14aGodListState?.[0]?.slotEquipsJson))).toEqual({ '2': 'new' });
    expect(JSON.parse(String(rows.dongtianDispatches?.[0]?.heroIdsJson))).toEqual(['new']);
    expect(JSON.parse(String(rows.playerMails?.[0]?.attachmentsJson))).toEqual([
      { note: 'hero_gen_2490', extra: 'general_2491', real: 'hero_gen_256' },
    ]);
    expect(rows.wp9Souls).toHaveLength(1);
    expect(rows.wp9Souls?.[0]).toMatchObject({
      heroId: 'new',
      gatherDate: '2026-12-28',
      gatherUsedToday: 3,
    });
    expect(rows.p7HeroGemSuits).toHaveLength(1);
    expect(rows.p7HeroGemSuits?.[0]).toMatchObject({
      id: 'p1:new',
      heroId: 'new',
      activeSuitId: 'suit_new',
    });
    const gemById = new Map(rows.p7Gems?.map((r) => [r.id, r]));
    expect(gemById.get('gem-new-null')?.equippedHeroId).toBe('new');
    expect(gemById.get('gem-old-null')?.equippedHeroId).toBeNull();
  });
});
