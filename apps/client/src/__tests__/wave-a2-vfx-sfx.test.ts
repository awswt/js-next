/**
 * Wave A2（Ch.80 技能级 VFX 目录真实派发 + Ch.79 原版战斗 SFX / 经典 BGM / VO 总线预留）验收用例。
 *
 * 覆盖：
 * - 生成索引与原版表（skill_animations / battle_effects / skill_sounds）的确定性口径与覆盖率；
 * - 所有声明「已内置」的 VFX 资产（core 33 stem + skill_fx 压缩批次）GLB 与紧凑 meta 成对落盘；
 * - dispatchSkillVfx 按四槽（handle/attack/fly/hit）真实派发，未内置槽位安全丢弃、不臆造映射；
 * - OriginalFxProPlayer 在资源未就绪 / dispose 后安全返回 false；
 * - legacy.* 原版音效 cue 计划与 AudioManager 命名解析、经典 BGM 与 VO 预留接口。
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  VFX_CATALOG_RAW,
  VFX_TIER_SHARDS,
  collectSkillVfxAssets,
  dispatchSkillVfx,
  findSkillVfxAssetByGlbPath,
  skillVfxBundledAssetCount,
  skillVfxIndexStats,
} from '../scenes/battle/vfx/vfx-catalog';
import { getHeroVfxProfile } from '../scenes/battle/vfx/hero-vfx-profiles';
import { OriginalFxProPlayer } from '../scenes/battle/vfx/OriginalFxProPlayer';
import { AudioControls } from '../ui/components/AudioControls';
import {
  CLASSIC_BGM_CATALOG,
  LEGACY_SFX_GAIN,
  VOICE_BUS_RESERVATION,
  legacyBattleCuesForSkill,
  legacyBattleSfxPath,
  legacySfxSourceFromCueName,
  resolveSkillSfxAnimationId,
  soundPlanForHeroAction,
  type ScheduledSfxCue,
} from '../audio/cues';
import { audioManager } from '../audio/AudioManager';
import type { TurnActionFrame } from '@js/shared';

const ASSETS_ROOT = resolve(process.cwd(), 'public', 'assets');
const VFX_ASSETS_ROOT = resolve(ASSETS_ROOT, 'vfx');
const SFX_DIR = resolve(ASSETS_ROOT, 'audio', 'sfx_v2');

interface SkillVfxIndexFile {
  schemaVersion: string;
  stats: Record<string, number>;
  assets: Record<string, { g: string; m: string; k: boolean; t: 'core' | 'skill' }>;
  skills: Record<string, number>;
  names: Record<string, number>;
  animations: Record<string, Record<string, { s: string; d: number; dur: number }>>;
}

interface SkillSfxIndexFile {
  schemaVersion: string;
  stats: {
    skillsWithSfx: number;
    animationsWithSfx: number;
    distinctSoundNames: number;
    missingOnDisk: number;
    emptySkillSoundRows: number;
    soundNames: string[];
  };
  rows: Record<string, Record<string, { n: string; d: number }>>;
}

const vfxIndex = JSON.parse(
  readFileSync(resolve(process.cwd(), 'src', 'scenes', 'battle', 'vfx', 'skill-vfx-index.generated.json'), 'utf-8'),
) as SkillVfxIndexFile;
const sfxIndex = JSON.parse(
  readFileSync(resolve(process.cwd(), 'src', 'audio', 'skill-sfx-index.generated.json'), 'utf-8'),
) as SkillSfxIndexFile;

function actionOf(
  actionType: TurnActionFrame['actionType'],
  events: Array<Record<string, unknown>>,
  skillId: string | null,
  skillName: string | null,
): TurnActionFrame {
  return {
    actorId: 'u1',
    actorSide: 'PLAYER',
    actorSlot: 0,
    actionType,
    skillId,
    skillName,
    targetIds: ['e1'],
    events,
    actorHpAfter: 100,
    actorRageAfter: 0,
  } as unknown as TurnActionFrame;
}

describe('Wave A2 Ch.80：技能级 VFX 索引与分档资产', () => {
  it('索引由原版表数据驱动：覆盖率统计与生成器口径一致，且无中文正则分支', () => {
    const stats = skillVfxIndexStats();
    expect(vfxIndex.schemaVersion).toBe('1.0.0');
    expect(stats.modernSkills).toBeGreaterThanOrEqual(3307);
    expect(stats.mappedToOriginal).toBeGreaterThanOrEqual(3105);
    expect(stats.resolvedAnimations).toBeGreaterThanOrEqual(2858);
    expect(stats.skillsWithBundledFx).toBeGreaterThanOrEqual(1500);
    expect(stats.animationsWithBundledFx).toBeGreaterThanOrEqual(100);
    expect(stats.droppedUnbundledSlots).toBeGreaterThan(0);
    expect(Object.keys(vfxIndex.skills)).toHaveLength(stats.skillsWithBundledFx);
    expect(Object.keys(vfxIndex.names).length).toBeGreaterThan(1000);

    // 780 套目录仍是原始 780 条（未被本波次改写/扩表）
    expect(VFX_CATALOG_RAW.totalEntries).toBe(780);
    expect(VFX_CATALOG_RAW.entries).toHaveLength(780);

    // 源码级门禁：技能派发模块不包含中文技能名正则分支
    for (const rel of [
      resolve(process.cwd(), 'src', 'scenes', 'battle', 'vfx', 'vfx-catalog.ts'),
      resolve(process.cwd(), 'src', 'audio', 'cues.ts'),
    ]) {
      const src = readFileSync(rel, 'utf-8');
      expect(src).not.toMatch(/\/[^/\n]*[\u4e00-\u9fff][^/\n]*\/\.test\s*\(/);
    }
  });

  it('所有已内置 VFX 资产（core + skill 压缩批次）GLB 与紧凑 meta 成对存在且归属真实目录条目', () => {
    const assets = Object.entries(vfxIndex.assets);
    expect(assets.length).toBe(skillVfxBundledAssetCount());
    expect(assets.length).toBeGreaterThanOrEqual(110);
    const skillTier = assets.filter(([, a]) => a.t === 'skill');
    const coreTier = assets.filter(([, a]) => a.t === 'core');
    expect(skillTier.length).toBeGreaterThanOrEqual(70);
    expect(coreTier.length).toBeGreaterThanOrEqual(33);

    const catalogStems = new Set(VFX_CATALOG_RAW.entries.flatMap((e) => [e.id, e.stem]));
    let totalSkillFxBytes = 0;
    for (const [stem, asset] of assets) {
      expect(catalogStems.has(stem), `目录缺少 stem=${stem}`).toBe(true);
      expect(
        asset.g.startsWith('vfx/upgraded_pro/') ||
          asset.g.startsWith('vfx/skill_fx/') ||
          asset.g.startsWith('vfx/all_fx/') ||
          asset.g.startsWith('models/'),
        asset.g,
      ).toBe(true);
      expect(asset.g.endsWith('.glb')).toBe(true);
      expect(asset.m.endsWith('.meta.json')).toBe(true);
      const glbPath = resolve(ASSETS_ROOT, asset.g);
      const metaPath = resolve(ASSETS_ROOT, asset.m);
      expect(existsSync(glbPath), glbPath).toBe(true);
      expect(existsSync(metaPath), metaPath).toBe(true);
      expect(statSync(glbPath).size).toBeGreaterThan(0);
      const meta = JSON.parse(readFileSync(metaPath, 'utf-8')) as {
        mainClip?: string;
        particleTexFileMap?: Record<string, string>;
      };
      expect(
        typeof meta.mainClip === 'string' || meta.mainClip === undefined,
        `${stem} mainClip`,
      ).toBe(true);
      for (const pt of new Set(Object.values(meta.particleTexFileMap ?? {}))) {
        expect(existsSync(resolve(VFX_ASSETS_ROOT, 'upgraded_particles', pt)), pt).toBe(true);
      }
      if (asset.t === 'skill') totalSkillFxBytes += statSync(glbPath).size;
    }
    // 压缩批次 GLB 硬预算（默认 10MB 预算下的 glb 分项）：不把 780 套裸资产塞进 APK
    expect(totalSkillFxBytes).toBeLessThan(6 * 1024 * 1024);
  });

  it('压缩批次产出可被 GLTF 解析（含 node 动画且无 Draco/Meshopt 额外解码依赖）', () => {
    const manifestPath = resolve(VFX_ASSETS_ROOT, 'skill_fx', 'manifest.json');
    expect(existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as {
      entries: Array<{ stem: string; glb: string; extensionsUsed: string[]; animations: { src: number; out: number } }>;
      totals: { glbBytes: number; metaBytes: number };
    };
    expect(manifest.entries.length).toBeGreaterThanOrEqual(70);
    expect(manifest.totals.glbBytes).toBeLessThan(6 * 1024 * 1024);
    let animated = 0;
    for (const entry of manifest.entries) {
      expect(entry.extensionsUsed).not.toContain('KHR_draco_mesh_compression');
      expect(entry.extensionsUsed).not.toContain('EXT_meshopt_compression');
      if (entry.animations.src > 0) {
        animated += 1;
        expect(entry.animations.out, entry.stem).toBeGreaterThan(0);
      } else {
        expect(entry.animations.out, entry.stem).toBe(0);
      }
      const glbPath = resolve(ASSETS_ROOT, entry.glb);
      const buf = readFileSync(glbPath);
      expect(buf.toString('ascii', 0, 4)).toBe('glTF');
    }
    // 至少 3/4 的压缩资产保留了 node 动画（其余为纯粒子/骨骼静态特效，原样无动画）
    expect(animated).toBeGreaterThanOrEqual(60);
    // 每个压缩 stem 成对产出 .glb + .meta.json，外加一份 manifest.json
    expect(readdirSync(resolve(VFX_ASSETS_ROOT, 'skill_fx')).length).toBe(manifest.entries.length * 2 + 1);
  });

  it('780 目录分档 NDJSON 与 VFX_TIER_SHARDS 严格一致、互不重叠，且索引无冗余资产副本与孤儿攻击延迟', () => {
    const seenIds = new Set<string>();
    const tierIds = new Map<string, Set<string>>();
    for (const shard of VFX_TIER_SHARDS) {
      const rel = shard.file.replace(/^\/assets\//, '');
      const fullPath = resolve(ASSETS_ROOT, rel);
      expect(existsSync(fullPath), fullPath).toBe(true);
      const content = readFileSync(fullPath, 'utf-8').trim();
      const rows = content
        ? content
            .split(/\r?\n/)
            .filter(Boolean)
            .map((line) => JSON.parse(line) as { id: string; stem: string })
        : [];
      expect(rows.length, `${shard.id} 行数漂移`).toBe(shard.expectedCount);
      const idSet = new Set<string>();
      for (const row of rows) {
        expect(seenIds.has(row.id), `分片间重复条目: ${row.id}`).toBe(false);
        seenIds.add(row.id);
        idSet.add(row.id);
      }
      tierIds.set(shard.id, idSet);
    }
    expect(seenIds.size).toBe(VFX_CATALOG_RAW.totalEntries);

    // 所有已打包的 skill_fx 条目均不得滞留在 tier-cdn.ndjson
    const cdnIds = tierIds.get('cdn')!;
    const manifest = JSON.parse(readFileSync(resolve(VFX_ASSETS_ROOT, 'skill_fx', 'manifest.json'), 'utf-8')) as {
      entries: Array<{ stem: string; catalogId: string }>;
    };
    for (const entry of manifest.entries) {
      expect(cdnIds.has(entry.catalogId), `已打包条目滞留 CDN: ${entry.catalogId}`).toBe(false);
    }

    // 索引 stats 不得重复序列化完整 bundledAssets，避免前端打包冗余
    expect('bundledAssets' in vfxIndex.stats).toBe(false);

    // 裁剪 handle 槽后，attack 槽不得保留空等延迟（消除 2026/2047/2151/12480 孤儿延迟）
    for (const [animId, cues] of Object.entries(vfxIndex.animations)) {
      if (!cues.h && cues.a) {
        expect(cues.a.d, `anim=${animId} 无 handle 槽但 attack 槽存在空等延迟`).toBe(0);
      }
    }
  });
});

describe('Wave A2 Ch.80：dispatchSkillVfx 按 skill_animations 四槽真实派发', () => {
  it('skill_zhaoyun_ult / 七进七出 → 动画 2010 → 压缩批次 physcial_luanwu（按 skillId 或 skillName 等价命中）', () => {
    const byId = dispatchSkillVfx('skill_zhaoyun_ult', null);
    expect(byId).not.toBeNull();
    expect(byId!.animationId).toBe(2010);
    expect(byId!.cues).toHaveLength(1);
    expect(byId!.cues[0]).toMatchObject({
      role: 'fly',
      stem: 'physcial_luanwu',
      delayMs: 0,
      durationSec: 1.5,
      asset: {
        glbPath: 'vfx/skill_fx/physcial_luanwu__physcial_luanwu.glb',
        metaPath: 'vfx/skill_fx/physcial_luanwu__physcial_luanwu.meta.json',
        tier: 'skill',
      },
    });

    const byName = dispatchSkillVfx(null, '七进七出');
    expect(byName).toEqual(byId);

    // 仅空白/未知技能不命中任何索引
    expect(dispatchSkillVfx('   ', '')).toBeNull();
    expect(dispatchSkillVfx('sk_1', '技能')).toBeNull();
  });

  it('skill_huangzhong_normal / 百步穿杨 → 动画 2013 → handle + fly 两槽及 skill_animations 时间延迟', () => {
    const dispatch = dispatchSkillVfx('skill_huangzhong_normal', '百步穿杨');
    expect(dispatch?.animationId).toBe(2013);
    expect(dispatch?.cues.map((c) => c.role)).toEqual(['handle', 'fly']);
    expect(dispatch?.cues.map((c) => c.stem)).toEqual(['duomingjujicast', 'duomingjuji']);
    expect(dispatch?.cues.map((c) => c.delayMs)).toEqual([0, 700]);
    expect(dispatch?.cues.map((c) => c.asset.tier)).toEqual(['skill', 'skill']);
    for (const cue of dispatch!.cues) {
      expect(existsSync(resolve(ASSETS_ROOT, cue.asset.glbPath))).toBe(true);
    }
  });

  it('主力阵容优先批次（真机覆盖修复）：美猴王 / 张奎 / 孙坚 奥义均命中 skill_fx 压缩资产', () => {
    // 美猴王·如意金箍棒：原版 2829 的 attack 槽 ruyijingubang_cast（仅此槽有 upgraded.glb 源；hit 槽为无 GLB 的纯粒子，按口径丢弃）
    const wukong = dispatchSkillVfx('skill_gen_ult_3007', '如意金箍棒');
    expect(wukong?.animationId).toBe(2829);
    expect(wukong?.cues).toHaveLength(1);
    expect(wukong?.cues[0]).toMatchObject({
      role: 'attack',
      stem: 'ruyijingubang_cast',
      delayMs: 0,
      asset: {
        glbPath: 'vfx/skill_fx/ruyijingubang_cast__ruyijingubang_cast.glb',
        metaPath: 'vfx/skill_fx/ruyijingubang_cast__ruyijingubang_cast.meta.json',
        tier: 'skill',
      },
    });
    for (const c of wukong!.cues) expect(existsSync(resolve(ASSETS_ROOT, c.asset.glbPath))).toBe(true);

    // 张奎·声东击西 → 动画 2476 → fly 槽 sheng_dong
    const zhangkui = dispatchSkillVfx('skill_gen_ult_57', '声东击西');
    expect(zhangkui?.animationId).toBe(2476);
    expect(zhangkui?.cues.map((c) => [c.role, c.stem, c.asset.tier])).toEqual([['fly', 'sheng_dong', 'skill']]);
    expect(existsSync(resolve(ASSETS_ROOT, zhangkui!.cues[0]!.asset.glbPath))).toBe(true);

    // 孙坚·猛虎下山 → 动画 2210 → fly 槽 menghuxiashan_hit1
    const sunjian = dispatchSkillVfx('skill_gen_ult_157', '猛虎下山');
    expect(sunjian?.animationId).toBe(2210);
    expect(sunjian?.cues.map((c) => [c.role, c.stem, c.asset.tier])).toEqual([['fly', 'menghuxiashan_hit1', 'skill']]);
    expect(existsSync(resolve(ASSETS_ROOT, sunjian!.cues[0]!.asset.glbPath))).toBe(true);

    // 按中文技能名与按 skillId 等价（引擎 action 只传其一也能命中）
    expect(dispatchSkillVfx(null, '声东击西')).toEqual(zhangkui);
  });

  it('核心档（core）调度：skill_gen_ult_2 → 动画 2453 → qiankunquan_do（upgraded_pro 既有 34 套）', () => {
    const dispatch = dispatchSkillVfx('skill_gen_ult_2', null);
    expect(dispatch?.animationId).toBe(2453);
    expect(dispatch?.cues).toHaveLength(1);
    expect(dispatch?.cues[0]).toMatchObject({
      role: 'fly',
      stem: 'qiankunquan_do',
      delayMs: 0,
      asset: {
        glbPath: 'vfx/upgraded_pro/qiankunquan_do__qiankunquan_do.glb',
        metaPath: 'vfx/upgraded_pro/qiankunquan_do__qiankunquan_do.meta.json',
        tier: 'core',
      },
    });
  });

  it('未在外部表建立对应关系（改名后的核心名将技能）绝不臆造派发，交由核心 VFX 档案兜底', () => {
    expect(dispatchSkillVfx('skill_guanyu_ult', '武圣·青龙横斩')).toBeNull();
    expect(dispatchSkillVfx('skill_main_normal', '破空斩')).toBeNull();
    expect(dispatchSkillVfx(null, '武圣·青龙横斩')).toBeNull();
    // 索引中每一条动画 cue 的 stem 必须对应真实已内置资产（未内置槽位已在生成期丢弃）
    for (const [animId, cues] of Object.entries(vfxIndex.animations)) {
      for (const cue of Object.values(cues)) {
        expect(vfxIndex.assets[cue.s], `anim=${animId} stem=${cue.s}`).toBeDefined();
      }
    }
  });

  it('collectSkillVfxAssets 按本场技能集合去重收集；findSkillVfxAssetByGlbPath 可回查元信息', () => {
    const assets = collectSkillVfxAssets([
      { skillId: 'skill_zhaoyun_ult' },
      { skillId: 'skill_huangzhong_normal', skillName: '百步穿杨' },
      { skillName: '七进七出' },
      { skillId: 'skill_guanyu_ult', skillName: '武圣·青龙横斩' },
    ]);
    // 去重：七进七出 与 skill_zhaoyun_ult 同一动画只收一份；未映射的核心名将技能不产生条目
    expect(assets.map((a) => a.glbPath).sort()).toEqual([
      'vfx/skill_fx/duomingjuji__duomingjuji.glb',
      'vfx/skill_fx/duomingjujicast__duomingjujicast.glb',
      'vfx/skill_fx/physcial_luanwu__physcial_luanwu.glb',
    ]);
    const back = findSkillVfxAssetByGlbPath('vfx/skill_fx/physcial_luanwu__physcial_luanwu.glb');
    expect(back?.stem).toBe('physcial_luanwu');
    expect(findSkillVfxAssetByGlbPath('vfx/upgraded_pro/not_exists__x.glb')).toBeUndefined();
    expect(collectSkillVfxAssets([])).toEqual([]);
  });

  it('OriginalFxProPlayer 在无浏览器环境/资产尚未就绪时安全返回 false，dispose 后亦不抛异常', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const player = new OriginalFxProPlayer();
    const profile = getHeroVfxProfile('hero_zhaoyun');
    try {
      expect(() =>
        player.spawnSkillCatalog('skill_guanyu_ult', '武圣·青龙横斩', 'ULTIMATE_SKILL', profile, -3.5, 0, 0, 3, 0, 0, 0, 1),
      ).not.toThrow();
      expect(
        player.spawnSkillCatalog('skill_guanyu_ult', '武圣·青龙横斩', 'ULTIMATE_SKILL', profile, -3.5, 0, 0, 3, 0, 0, 0, 1),
      ).toBe(false);
      // 命中的技能在资产尚未加载完成时同样返回 false（当帧回退核心特效），但不抛异常
      let ready = false;
      expect(() => {
        ready = player.spawnSkillCatalog('skill_gen_ult_2', null, 'ULTIMATE_SKILL', profile, -3.5, 0, 0, 3, 0, 0, 0, 1);
      }).not.toThrow();
      expect(ready).toBe(false);
      expect(() => player.update(0.016)).not.toThrow();
      await new Promise((r) => setTimeout(r, 0));
      player.dispose();
      expect(() =>
        player.spawnSkillCatalog('skill_zhaoyun_ult', '七进七出', 'ULTIMATE_SKILL', profile, -3.5, 0, 0, 3, 0, 0, 0, 1),
      ).not.toThrow();
    } finally {
      warn.mockRestore();
    }
  });
});

describe('Wave A2 Ch.79：原版 skill_sounds / 88 战斗 SFX / 经典 BGM / VO 总线', () => {
  it('SFX 索引与源表口径一致：1332 技能命中 180 条 skill_animations 音频行，62 个原版短名全部落盘', () => {
    expect(sfxIndex.schemaVersion).toBe('1.0.0');
    expect(sfxIndex.stats.skillsWithSfx).toBeGreaterThanOrEqual(1332);
    expect(sfxIndex.stats.animationsWithSfx).toBe(180);
    expect(sfxIndex.stats.distinctSoundNames).toBe(62);
    expect(sfxIndex.stats.missingOnDisk).toBe(0);
    expect(sfxIndex.stats.emptySkillSoundRows).toBe(110);
    expect(sfxIndex.stats.soundNames).toHaveLength(62);
    expect(sfxIndex.stats.soundNames).not.toContain('winds_07');

    const sfxManifest = JSON.parse(readFileSync(resolve(SFX_DIR, 'manifest.json'), 'utf-8')) as {
      legacyBattleEvents: Array<{ sourceName: string; path: string }>;
      skillSoundMappings: { rows: Array<{ cues: Array<{ path: string; sourceName: string; fallback: boolean }> }> };
    };
    expect(sfxManifest.legacyBattleEvents).toHaveLength(88);
    const legacyNames = new Set(sfxManifest.legacyBattleEvents.map((e) => e.sourceName));
    for (const name of sfxIndex.stats.soundNames) {
      expect(legacyNames.has(name), name).toBe(true);
      expect(existsSync(resolve(SFX_DIR, `${name}.mp3`)), name).toBe(true);
    }
    for (const row of Object.values(sfxIndex.rows)) {
      for (const cue of Object.values(row)) {
        expect(cue.n).toMatch(/^[a-z][a-z0-9_]*$/);
        expect(legacyBattleSfxPath(cue.n)).toBe(`audio/sfx_v2/${cue.n}.mp3`);
      }
    }
    // resolveSkillSoundPaths 口径同源：已激活的每条路径都在 manifest 注册表中
    for (const row of sfxManifest.skillSoundMappings.rows) {
      for (const cue of row.cues) {
        if (!cue.fallback) expect(legacyNames.has(cue.sourceName), cue.sourceName).toBe(true);
      }
    }
  });

  it('legacyBattleCuesForSkill 按 skill_animations 时间给出四槽 cue（含别名残留清理、无臆造）', () => {
    expect(resolveSkillSfxAnimationId('skill_huangzhong_normal', '百步穿杨')).toBe(2013);
    expect(resolveSkillSfxAnimationId(null, '百步穿杨')).toBe(2013);
    expect(resolveSkillSfxAnimationId('skill_guanyu_ult', '武圣·青龙横斩')).toBeNull();

    const hz = legacyBattleCuesForSkill('skill_huangzhong_normal', null);
    expect(hz).toEqual<ScheduledSfxCue[]>([
      { name: 'legacy.care_01', delayMs: 2000, volumeScale: 0.9 },
      { name: 'legacy.thunder_07', delayMs: 500, volumeScale: 0.92 },
    ]);
    // 同一技能按中文名查询得到相同计划（skillId 优先，其次 skillName）
    expect(legacyBattleCuesForSkill(null, '百步穿杨')).toEqual(hz);

    expect(legacyBattleCuesForSkill('skill_zhaoyun_ult', null)).toEqual<ScheduledSfxCue[]>([
      { name: 'legacy.chop_03', delayMs: 120, volumeScale: 0.92 },
    ]);

    // 改名的核心名将技能不靠中文名模糊匹配硬凑：
    expect(legacyBattleCuesForSkill('skill_guanyu_ult', '武圣·青龙横斩')).toEqual([]);
    expect(legacyBattleCuesForSkill(null, '武圣·青龙横斩')).toEqual([]);
    expect(legacyBattleCuesForSkill('sk_1', '技能')).toEqual([]);

    // 每条 legacy cue 名都能还原为原版 sfx_v2 路径
    for (const cue of [...hz, ...legacyBattleCuesForSkill('skill_zhaoyun_ult', null)]) {
      const source = legacySfxSourceFromCueName(String(cue.name));
      expect(source).not.toBeNull();
      const path = legacyBattleSfxPath(source!);
      expect(path).not.toBeNull();
      expect(existsSync(resolve(ASSETS_ROOT, path!))).toBe(true);
    }
  });

  it('soundPlanForHeroAction 只为命中 skill_sounds 的技能叠加原版层，既有三段计划与早退分支保持不变', () => {
    const events = [{ kind: 'DAMAGE', critical: false, blocked: false, killed: false }];
    const unknownAction = actionOf('NORMAL_ATTACK', events, 'sk_1', '技能');
    const basePlan = soundPlanForHeroAction(unknownAction, 'hero_huangzhong');
    expect(basePlan.length).toBeGreaterThan(0);
    expect(basePlan.every((c) => !String(c.name).startsWith('legacy.'))).toBe(true);

    const knownAction = actionOf('NORMAL_ATTACK', events, 'skill_huangzhong_normal', '百步穿杨');
    const knownPlan = soundPlanForHeroAction(knownAction, 'hero_huangzhong');
    expect(knownPlan.slice(0, basePlan.length)).toEqual(basePlan);
    expect(knownPlan.slice(basePlan.length)).toEqual(legacyBattleCuesForSkill('skill_huangzhong_normal', '百步穿杨'));

    // 无音效字段的动画行：即使命中索引也不追加 chop_03 兜底
    const mappedWithoutSfx = Object.keys(sfxIndex.rows).length;
    expect(mappedWithoutSfx).toBe(180);

    // STUN_SKIP / DEFEATED_BY_DOT 早退分支不变
    const stunPlan = soundPlanForHeroAction(
      actionOf('STUN_SKIP', [], 'skill_huangzhong_normal', '百步穿杨'),
      'hero_huangzhong',
    );
    expect(stunPlan.map((c) => c.name)).toEqual(['battle.stun']);
    const dotPlan = soundPlanForHeroAction(
      actionOf('DEFEATED_BY_DOT', [], 'skill_huangzhong_normal', '百步穿杨'),
      'hero_huangzhong',
    );
    expect(dotPlan.map((c) => c.name)).toEqual(['battle.dot', 'battle.death']);
  });

  it('原版经典 BGM 与 Ch.78 VO 总线接口预留：常量、落盘资产与 AudioManager 场景切换互斥', () => {
    expect(CLASSIC_BGM_CATALOG).toEqual({
      campaign: 'p7/audio/bgm_campaign.mp3',
      capital: 'p7/audio/bgm_capital.mp3',
    });
    for (const relative of Object.values(CLASSIC_BGM_CATALOG)) {
      expect(existsSync(resolve(ASSETS_ROOT, relative)), relative).toBe(true);
    }
    expect(LEGACY_SFX_GAIN).toBeGreaterThan(0);
    expect(VOICE_BUS_RESERVATION).toEqual({ bus: 'voice', channel: 'battle', maxConcurrent: 2 });

    const originalWindow = (globalThis as { window?: unknown }).window;
    const storage = new Map<string, string>();
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => void storage.set(k, v),
        removeItem: (k: string) => void storage.delete(k),
      },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    };
    try {
      audioManager.setScene('capital');
      expect(audioManager.getSnapshot().bgmTrack).toBe('capital');
      expect(audioManager.getSnapshot().classicBgmTrack).toBeNull();

      audioManager.playClassicBgm('campaign');
      expect(audioManager.getSnapshot().classicBgmTrack).toBe('campaign');
      expect(audioManager.getSnapshot().bgmTrack).toBeNull();
      expect(audioManager.getSnapshot().battleLayer).toBe('base');

      audioManager.setScene('battle');
      expect(audioManager.getSnapshot().bgmTrack).toBe('battle');
      expect(audioManager.getSnapshot().classicBgmTrack).toBeNull();

      // 在 battle 切经典 BGM 后调用 resumeSceneBgm 应恢复回 battle，而非错切 capital
      audioManager.playClassicBgm('capital');
      expect(audioManager.getSnapshot().classicBgmTrack).toBe('capital');
      expect(audioManager.getSnapshot().bgmTrack).toBeNull();
      audioManager.resumeSceneBgm();
      expect(audioManager.getSnapshot().bgmTrack).toBe('battle');
      expect(audioManager.getSnapshot().classicBgmTrack).toBeNull();

      expect(() => audioManager.playVoice({ cueId: '' })).not.toThrow();
      expect(() => audioManager.playVoice({ cueId: '   ', delayMs: 10 })).not.toThrow();
      expect(() => audioManager.stopClassicBgm()).not.toThrow();
      expect(audioManager.getSnapshot().classicBgmTrack).toBeNull();
      expect(() => audioManager.playVoice({ cueId: '' })).not.toThrow();
      expect(legacySfxSourceFromCueName('legacy.')).toBeNull();
      expect(legacySfxSourceFromCueName('legacy.../../evil')).toBeNull();
      expect(legacySfxSourceFromCueName('battle.hit')).toBeNull();
    } finally {
      audioManager.dispose();
      audioManager.setMuted(false);
      audioManager.setScene('capital');
      audioManager.dispose();
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it('AudioManager 经典 BGM 支持未解锁排队同步、音量实时联动、切后台暂停恢复，且 AudioControls 渲染切换入口', () => {
    const html = renderToStaticMarkup(createElement(AudioControls));
    expect(html).toContain('配乐风格');
    expect(html).toContain('现代配乐');
    expect(html).toContain('主城怀旧');
    expect(html).toContain('征战怀旧');

    const originalWindow = (globalThis as { window?: unknown }).window;
    const originalDocument = (globalThis as { document?: unknown }).document;
    const storage = new Map<string, string>();
    const docListeners = new Map<string, Array<() => void>>();
    let visibilityState: 'visible' | 'hidden' = 'visible';

    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => void storage.set(k, v),
        removeItem: (k: string) => void storage.delete(k),
      },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
    (globalThis as { document?: unknown }).document = {
      get visibilityState() {
        return visibilityState;
      },
      addEventListener: (type: string, fn: () => void) => {
        const list = docListeners.get(type) ?? [];
        list.push(fn);
        docListeners.set(type, list);
      },
    };

    try {
      audioManager.dispose();
      // 1) 未解锁前请求经典 BGM：仅记状态不抛错
      audioManager.playClassicBgm('capital');
      expect(audioManager.getSnapshot().unlocked).toBe(false);
      expect(audioManager.getSnapshot().classicBgmTrack).toBe('capital');
      const countBeforeUnlock = audioManager.getSnapshot().decodedCount;

      // 2) install 解锁后应自动同步创建并起播 classicBgmHowl
      audioManager.install();
      expect(audioManager.getSnapshot().unlocked).toBe(true);
      expect(audioManager.getSnapshot().classicBgmTrack).toBe('capital');
      expect(audioManager.getSnapshot().decodedCount).toBeGreaterThan(countBeforeUnlock);

      // 3) 注入 spy 校验 setBgmVolume 实时同步与 visibilitychange 暂停/恢复
      const mgr = audioManager as unknown as {
        classicBgmHowl: { volume: (v?: number) => number; pause: () => void; play: () => number; playing: () => boolean } | null;
      };
      expect(mgr.classicBgmHowl).not.toBeNull();
      const volSpy = vi.spyOn(mgr.classicBgmHowl!, 'volume');
      const pauseSpy = vi.spyOn(mgr.classicBgmHowl!, 'pause').mockImplementation(() => mgr.classicBgmHowl as never);
      const playSpy = vi.spyOn(mgr.classicBgmHowl!, 'play').mockReturnValue(1);
      vi.spyOn(mgr.classicBgmHowl!, 'playing').mockReturnValue(false);

      audioManager.setBgmVolume(0.32);
      expect(volSpy).toHaveBeenCalledWith(0.32);

      visibilityState = 'hidden';
      for (const fn of docListeners.get('visibilitychange') ?? []) fn();
      expect(pauseSpy).toHaveBeenCalledTimes(1);

      visibilityState = 'visible';
      for (const fn of docListeners.get('visibilitychange') ?? []) fn();
      expect(playSpy).toHaveBeenCalledTimes(1);
    } finally {
      audioManager.dispose();
      (globalThis as { window?: unknown }).window = originalWindow;
      (globalThis as { document?: unknown }).document = originalDocument;
    }
  });
});
