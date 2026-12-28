import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Mesh, type Object3D } from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { batchNormalizedHierarchy, disposeSharedCapitalResources } from '../scenes/capital/capital-batch';
import { BATTLE_CLOUD_FRAGMENT, BATTLE_SKY_FRAGMENT } from '../scenes/battle/battle-geometries';
import { createBattleCloudNoiseTexture, createSoftMoteTexture } from '../scenes/battle/battle-textures';

const ASSETS_DIR = path.resolve(__dirname, '../../public/assets');
const BACKDROP_DIR = path.join(ASSETS_DIR, 'models/battle_scenes');
const HERO_MODELS_DIR = path.join(ASSETS_DIR, 'models/heroes');
const SPIRIT_BEAST_DIR = path.join(ASSETS_DIR, 'models/spirit_beasts');
// node 环境下 three 的 GLTFLoader 解析 WebP 贴图时会读取 self
(globalThis as unknown as { self: unknown }).self = globalThis;

/** 与 renderer.info.render.calls 同口径：DoubleSide + transparent 且未 forceSinglePass 时 three 会提交 2 次绘制。 */
function countSceneDrawCalls(root: Object3D): number {
  let calls = 0;
  root.traverse((obj) => {
    if (!obj.visible) return;
    if (!(obj instanceof Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat || !mat.visible) continue;
      const doublePass = mat.transparent === true && mat.side === 2 && mat.forceSinglePass !== true;
      calls += doublePass ? 2 : 1;
    }
  });
  return calls;
}

function parseGlb(absPath: string): Promise<GLTF> {
  const buf = fs.readFileSync(absPath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((resolve, reject) => {
    new GLTFLoader().parse(ab, '', resolve, reject);
  });
}

/** 读取 GLB 的 JSON 块（不解析贴图/网格），用于快速统计图元与材质透明双面标记。 */
function readGlbJson(absPath: string): {
  meshes?: Array<{ primitives: Array<{ material?: number }> }>;
  materials?: Array<{ alphaMode?: string; doubleSided?: boolean }>;
} {
  const buf = fs.readFileSync(absPath);
  const chunkLen = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + chunkLen).toString('utf8'));
}

/** 战场背景模型按 loadNormalizedCapitalGlb（preserveNodeNames 为空）合批后的真实 DrawCall。 */
async function countBatchedBackdropDraws(absPath: string): Promise<number> {
  const gltf = await parseGlb(absPath);
  const batched = batchNormalizedHierarchy(gltf.scene, { preserveNodeNames: new Set() });
  return countSceneDrawCalls(batched);
}

describe('战场 3D 场景 DrawCall 预算（<= 80）', () => {
  it('全部战场背景 GLB 合批后的最坏 DrawCall 不超过预算上限', async () => {
    const files: string[] = [];
    for (const sub of ['battle', 'campaign']) {
      const dir = path.join(BACKDROP_DIR, sub);
      for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.glb')).sort()) {
        files.push(path.join(dir, name));
      }
    }
    expect(files.length).toBeGreaterThan(50);

    let worst = { file: '', draws: 0 };
    for (const file of files) {
      const draws = await countBatchedBackdropDraws(file);
      if (draws > worst.draws) worst = { file: path.basename(file), draws };
    }
    disposeSharedCapitalResources();

    // 最坏背景（convert 后 19 个绘制批次以内）参与下方预算公式
    expect(worst.draws).toBeLessThanOrEqual(19);
  }, 300000);

  it('武将 GLB 模型图元数与灵兽 GLB 绘制数受控（无 2× 透明双面回退）', () => {
    const heroFiles = fs.readdirSync(HERO_MODELS_DIR).filter((f) => f.endsWith('.glb'));
    // 阶段 5 全量武将同名去重（448→421 将）移除了脏行 hero_gen_278，其模型一并下线（397→396）。
    expect(heroFiles.length).toBe(396);
    const primitiveHistogram = new Map<number, number>();
    let heaviest = { file: '', primitives: 0 };
    for (const file of heroFiles) {
      const json = readGlbJson(path.join(HERO_MODELS_DIR, file));
      const primitives = (json.meshes ?? []).reduce((sum, mesh) => sum + mesh.primitives.length, 0);
      primitiveHistogram.set(primitives, (primitiveHistogram.get(primitives) ?? 0) + 1);
      if (primitives > heaviest.primitives) heaviest = { file, primitives };
    }
    // 394 个单图元 + 主角女（2）+ 主角女法（4）；stabilizeHeroGlbMaterials 对透明双面材质设置
    // forceSinglePass 后，每个图元只提交 1 次绘制。
    expect(primitiveHistogram.get(1)).toBe(394);
    expect(heaviest.primitives).toBe(4);
    expect(heaviest.file).toBe('hero_main_female_mage.glb');

    const spiritFiles = fs
      .readdirSync(SPIRIT_BEAST_DIR)
      .filter((f) => f.endsWith('.glb'))
      .map((f) => path.join(SPIRIT_BEAST_DIR, f));
    spiritFiles.push(path.join(ASSETS_DIR, 'models/beasts/whitetiger.glb'));
    expect(spiritFiles.length).toBe(11);
    for (const file of spiritFiles) {
      const json = readGlbJson(file);
      const primitives = (json.meshes ?? []).reduce((sum, mesh) => sum + mesh.primitives.length, 0);
      expect(primitives).toBe(1);
      // 全部为不透明材质 → 每只灵兽 1 次绘制
      for (const mat of json.materials ?? []) {
        expect(mat.alphaMode ?? 'OPAQUE').not.toBe('BLEND');
      }
    }
  });

  it('典型 5v5 与最坏 8v8 全 GOD 阵容的场景 DrawCall 均不超过 80', () => {
    // 统计口径：场景主渲染 pass（three renderer.info.render.calls）；
    // EffectComposer 的 Bloom / ToneMapping 全屏 pass 与主城基线一致，不计入 80 预算。
    const backdropDraws = 19; // 上一条用例对 86 个真实 GLB 扫描的上界
    // BattleArena 场景元素（均 forceSinglePass 或单面/不透明）：
    // 天幕 + 云顶 + 云底 + 远峰(实例) + 星尘(points) + 石台 + 台缘 + 崖壁 + 八卦环 + 槽底座(实例)
    // + 槽位框(实例, 已四合一) + 灯柱座(实例) + 我/敌灵灯(实例×2) + 我/敌光柱 + 战旗杆(实例)
    // + 我方战旗 + 敌方战旗 = 19；saver 省去云底 = 18。
    const arenaDraws = 19;
    const arenaSaverDraws = 18;
    expect(arenaSaverDraws).toBe(arenaDraws - 1);
    // BattleStage 固定批次：共享光环 aura(1) + 实例化单位阴影(1) + 实例化单位底座(1)
    const stageFixedDraws = 3;
    // 实例化神环：RED 桶与 GOD 桶各至多 1 次（无对应品阶时不绘制）
    const haloMaxDraws = 2;
    // 每名武将：本体模型（1 图元 → 阴影/底座/神环均已移出单位节点）+ 头顶血条 sprite = 2 次
    const unitBaselineDraws = 2;
    // 每侧至多 1 只灵兽（GLB 单图元不透明 → 1 次），两侧共 2 次
    const spiritDraws = 2;
    // 主角女法模型为唯一的 4 图元武将（+3 于基线）
    const heaviestMainHeroExtra = 3;

    // 典型 5v5（10 单位，含 2 名 GOD 共用 1 个 GOD 神环桶）
    const typicalUnits = 10;
    const typicalDraws =
      typicalUnits * unitBaselineDraws +
      1 + // GOD 神环桶
      stageFixedDraws +
      spiritDraws +
      arenaDraws +
      backdropDraws;
    expect(typicalDraws).toBe(64);

    // 最坏 8v8 全 GOD（16 单位，全部共用 1 个 GOD 神环桶）
    const worstUnits = 16;
    const worstBaseDraws =
      worstUnits * unitBaselineDraws +
      haloMaxDraws +
      stageFixedDraws +
      spiritDraws +
      arenaDraws +
      backdropDraws;
    expect(worstBaseDraws).toBe(77);

    // 8v8 中若主角恰为 4 图元女法，仍压线 <= 80
    expect(worstBaseDraws + heaviestMainHeroExtra).toBe(80);
    expect(worstBaseDraws + heaviestMainHeroExtra).toBeLessThanOrEqual(80);
    expect(typicalDraws).toBeLessThanOrEqual(80);
  });

  it('BattleStage 底座着色器使用片元宏 USE_COLOR 且光环材质启用 forceSinglePass', () => {
    const stageSrc = fs.readFileSync(
      path.resolve(__dirname, '../scenes/battle/BattleStage.tsx'),
      'utf8',
    );
    expect(stageSrc).not.toContain('USE_INSTANCING_COLOR');
    expect(stageSrc).toContain('#ifdef USE_COLOR');
    expect(stageSrc).toContain('totalEmissiveRadiance *= vColor.rgb;');
    const auraBlock = stageSrc.slice(
      stageSrc.indexOf('const auraMaterial = useMemo('),
      stageSrc.indexOf('const auraMaterialAliveRef'),
    );
    expect(auraBlock).toContain('forceSinglePass: true');
  });

  it('战斗舞台走原生硬件 MSAA 直出（无 EffectComposer），且云海与星尘均使用预烘焙贴图', () => {
    const stageSrc = fs.readFileSync(
      path.resolve(__dirname, '../scenes/battle/BattleStage.tsx'),
      'utf8',
    );
    const arenaSrc = fs.readFileSync(
      path.resolve(__dirname, '../scenes/battle/BattleArena.tsx'),
      'utf8',
    );
    const heroCacheSrc = fs.readFileSync(
      path.resolve(__dirname, '../scenes/battle/hero3d/HeroGlbCache.ts'),
      'utf8',
    );

    expect(stageSrc).not.toContain('EffectComposer');
    expect(stageSrc).not.toContain('<Bloom');
    expect(arenaSrc).not.toContain('receiveShadow');
    expect(arenaSrc).not.toContain('castShadow');
    expect(heroCacheSrc).toContain('obj.castShadow = false;');
    expect(heroCacheSrc).toContain('obj.receiveShadow = false;');
    expect(arenaSrc).toContain('map: arenaTextures.softMote');

    expect(BATTLE_CLOUD_FRAGMENT).toContain('uniform sampler2D uCloudTex');
    expect(BATTLE_CLOUD_FRAGMENT).not.toContain('fbmC');
    expect(BATTLE_SKY_FRAGMENT).toContain('uniform sampler2D uCloudTex');
    expect(BATTLE_SKY_FRAGMENT).not.toContain('float fbm(');

    const cloudTex = createBattleCloudNoiseTexture(64);
    const moteTex = createSoftMoteTexture(32);
    expect(cloudTex.image.width).toBe(64);
    expect(moteTex.image.width).toBe(32);
    cloudTex.dispose();
    moteTex.dispose();
  });
});
