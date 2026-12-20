import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  buildHeroVisualIndex,
  ingest,
  isSafeRelativePath,
  mergeVisualEntries,
  parseGlbAnimationNames,
  prepareRuntimeBundles,
  resolveActionBindings,
  scanLegacyVisuals,
  sha256Buffer,
  validateRuntimeBundleManifest,
} from './hero-visual-import.mjs';

async function withTempDir(fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'js-art-ingest-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function put(baseDir, relative, content) {
  const full = path.join(baseDir, ...relative.split('/'));
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, content);
  return full;
}

function makeGlb(animationNames = ['idle', 'Attack', 'hit', 'ultimate', 'die']) {
  const json = JSON.stringify({ asset: { version: '2.0' }, animations: animationNames.map((name) => ({ name })) });
  const raw = Buffer.from(json, 'utf8');
  const pad = (4 - (raw.length % 4)) % 4;
  const chunk = Buffer.concat([raw, Buffer.alloc(pad, 0x20)]);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + chunk.length, 8);
  header.writeUInt32LE(chunk.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([header, chunk]);
}

async function writeBundle(root, name, spec) {
  const bundleDir = path.join(root, ...name.split('/'));
  await mkdir(bundleDir, { recursive: true });
  const files = [];
  for (const item of spec.files) {
    const buffer = Buffer.isBuffer(item.content) ? item.content : Buffer.from(item.content, 'utf8');
    await put(bundleDir, item.path, buffer);
    files.push({
      role: item.role,
      path: item.path,
      sha256: sha256Buffer(buffer),
      bytes: buffer.byteLength,
      ...(item.manifestPatch ?? {}),
    });
  }
  let manifest = {
    schemaVersion: 1,
    templateId: spec.templateId,
    revision: spec.revision ?? 'rev-1',
    status: spec.status ?? 'approved',
    generatedAt: '2026-12-19T12:00:00.000Z',
    variants: spec.variants ?? {},
    files,
  };
  if (spec.mutateManifest) spec.mutateManifest(manifest, bundleDir);
  await put(bundleDir, 'runtime-bundle.json', JSON.stringify(manifest, null, 2));
  return bundleDir;
}

test('路径校验拒绝绝对路径、反斜杠与穿越段', () => {
  assert.equal(isSafeRelativePath('live2d/model/model.model3.json'), true);
  assert.equal(isSafeRelativePath(['', 'etc', 'passwd'].join('/')), false);
  assert.equal(isSafeRelativePath('../escape.webp'), false);
  assert.equal(isSafeRelativePath('live2d/../secret.json'), false);
  assert.equal(isSafeRelativePath('live2d\\model.json'), false);
  assert.equal(isSafeRelativePath('C:/evil.glb'), false);
  assert.equal(isSafeRelativePath(''), false);
});

test('GLB 动画解析只读 JSON chunk，非法内容安全返回空数组', () => {
  assert.deepEqual(parseGlbAnimationNames(makeGlb(['idle', 'Attack', 'attack', 'die', 'idle'])), ['idle', 'Attack', 'attack', 'die']);
  assert.deepEqual(parseGlbAnimationNames(Buffer.from('not-a-glb')), []);
  assert.deepEqual(parseGlbAnimationNames(Buffer.alloc(0)), []);
});

test('动作绑定：优先显式映射，缺失时按剪贴名大小写不敏感补齐', () => {
  const resolved = resolveActionBindings(
    { ultimate: { clip: 'ult_cutscene', loop: false } },
    ['idle', 'Attack', 'hit', 'die'],
  );
  assert.deepEqual(resolved, {
    idle: { clip: 'idle' },
    attack: { clip: 'Attack' },
    hit: { clip: 'hit' },
    ultimate: { clip: 'ult_cutscene', loop: false },
    die: { clip: 'die' },
  });
  assert.deepEqual(resolveActionBindings(undefined, ['walk']), {});
});

test('legacy 扫描仅从既有 public 命名生成索引并识别 3D 动作', async () => {
  await withTempDir(async (dir) => {
    const publicDir = path.join(dir, 'public');
    await put(publicDir, 'anime-heroes/portraits/hero_alpha_t1.webp', 'p1');
    await put(publicDir, 'anime-heroes/portraits/hero_alpha_t2.webp', 'p2');
    await put(publicDir, 'anime-heroes/avatars/hero_alpha.webp', 'avatar');
    await put(publicDir, 'anime-heroes/cutins/hero_alpha.webp', 'cutin');
    await put(publicDir, 'anime-heroes/portraits/orphan_t1.webp', 'p');
    await put(publicDir, 'assets/models/heroes/hero_alpha.glb', makeGlb());
    await put(publicDir, 'assets/models/heroes/hero_model_only.glb', makeGlb(['Idle', 'walk']));
    await put(publicDir, 'anime-heroes/portraits/readme.txt', 'ignored');

    const legacy = await scanLegacyVisuals(publicDir);
    assert.deepEqual([...legacy.keys()], ['hero_alpha', 'hero_model_only', 'orphan']);
    const alpha = legacy.get('hero_alpha');
    assert.equal(alpha.source, 'legacy-scan');
    assert.deepEqual(alpha.portrait2d, {
      tier1: '/anime-heroes/portraits/hero_alpha_t1.webp',
      tier2: '/anime-heroes/portraits/hero_alpha_t2.webp',
      avatar: '/anime-heroes/avatars/hero_alpha.webp',
      cutin: '/anime-heroes/cutins/hero_alpha.webp',
    });
    assert.equal(alpha.model3d.entry, '/assets/models/heroes/hero_alpha.glb');
    assert.deepEqual(alpha.model3d.actions, {
      idle: { clip: 'idle' },
      attack: { clip: 'Attack' },
      hit: { clip: 'hit' },
      ultimate: { clip: 'ultimate' },
      die: { clip: 'die' },
    });
    assert.deepEqual(legacy.get('hero_model_only').model3d.actions, { idle: { clip: 'Idle' } });
    assert.equal(legacy.get('orphan').portrait2d.tier1, '/anime-heroes/portraits/orphan_t1.webp');
  });
});

test('approved 运行包经校验后投放文件并合并索引（Live2D + 3D + 2D 部分覆盖 legacy）', async () => {
  await withTempDir(async (dir) => {
    const publicDir = path.join(dir, 'public');
    const bundlesDir = path.join(dir, 'deliverables', 'runtime');
    const outFile = path.join(dir, 'generated', 'index.json');
    await put(publicDir, 'anime-heroes/portraits/hero_b_t2.webp', 'legacy-2');
    await put(publicDir, 'anime-heroes/portraits/hero_b_t3.webp', 'legacy-3');
    await put(publicDir, 'anime-heroes/avatars/hero_b.webp', 'legacy-avatar');
    await put(publicDir, 'assets/models/heroes/hero_b.glb', makeGlb(['idle']));

    const glb = makeGlb(['idle', 'Attack', 'hit', 'ultimate', 'die']);
    await writeBundle(bundlesDir, 'hero_b', {
      templateId: 'hero_b',
      revision: 'bundle-rev-7',
      files: [
        { role: 'portrait2dTier1', path: 'portraits/hero_b_t1.webp', content: 'bundle-1' },
        { role: 'avatar2d', path: 'avatars/hero_b.webp', content: 'bundle-avatar' },
        { role: 'live2d', path: 'live2d/hero_b.model3.json', content: '{"Version":3}' },
        { role: 'live2d', path: 'live2d/hero_b.4096/texture_00.png', content: 'PNG' },
        { role: 'model3d', path: 'model/hero_b_runtime.glb', content: glb },
      ],
      variants: {
        live2d: { runtime: 'cubism4', entry: 'live2d/hero_b.model3.json', fit: { scale: 1.2, offsetY: -3 } },
        model3d: { entry: 'model/hero_b_runtime.glb' },
      },
    });
    await writeBundle(bundlesDir, 'draft_hero', {
      templateId: 'hero_draft',
      status: 'draft',
      files: [{ role: 'model3d', path: 'model/hero_draft.glb', content: glb }],
      variants: { model3d: { entry: 'model/hero_draft.glb' } },
    });
    await writeBundle(bundlesDir, 'rejected_hero', {
      templateId: 'hero_rejected',
      status: 'rejected',
      files: [{ role: 'model3d', path: 'model/hero_rejected.glb', content: glb }],
      variants: { model3d: { entry: 'model/hero_rejected.glb' } },
    });

    const { index, report } = await ingest({
      publicDir,
      bundlesDir,
      outFile,
      now: '2026-12-19T13:00:00.000Z',
    });
    assert.equal(index.schemaVersion, 1);
    assert.equal(index.generatedAt, '2026-12-19T13:00:00.000Z');
    assert.equal(report.legacyHeroes, 1);
    assert.equal(report.imported.length, 1);
    assert.equal(report.skipped.length, 2);
    assert.equal(report.copiedFiles, 5);
    assert.deepEqual([...Object.keys(index.heroes)], ['hero_b']);

    const entry = index.heroes.hero_b;
    assert.equal(entry.revision, 'bundle-rev-7');
    assert.equal(entry.source, 'runtime-bundle');
    assert.deepEqual(entry.portrait2d, {
      tier1: '/anime-heroes/portraits/hero_b_t1.webp',
      tier2: '/anime-heroes/portraits/hero_b_t2.webp',
      tier3: '/anime-heroes/portraits/hero_b_t3.webp',
      avatar: '/anime-heroes/avatars/hero_b.webp',
    });
    assert.deepEqual(entry.live2d, {
      runtime: 'cubism4',
      entry: '/anime-heroes/live2d/hero_b/hero_b.model3.json',
      fit: { scale: 1.2, offsetY: -3 },
    });
    assert.equal(entry.model3d.entry, '/assets/models/heroes/hero_b_runtime.glb');
    assert.deepEqual(entry.model3d.actions, {
      idle: { clip: 'idle' },
      attack: { clip: 'Attack' },
      hit: { clip: 'hit' },
      ultimate: { clip: 'ultimate' },
      die: { clip: 'die' },
    });

    assert.deepEqual(JSON.parse(await readFile(outFile, 'utf8')), index);
    assert.equal(await readFile(path.join(publicDir, 'anime-heroes/portraits/hero_b_t1.webp'), 'utf8'), 'bundle-1');
    assert.equal(await readFile(path.join(publicDir, 'anime-heroes/portraits/hero_b_t2.webp'), 'utf8'), 'legacy-2');
    assert.equal(await readFile(path.join(publicDir, 'anime-heroes/avatars/hero_b.webp'), 'utf8'), 'bundle-avatar');
    assert.equal(await readFile(path.join(publicDir, 'anime-heroes/live2d/hero_b/hero_b.4096/texture_00.png'), 'utf8'), 'PNG');
    assert.equal((await readFile(path.join(publicDir, 'assets/models/heroes/hero_b_runtime.glb'))).length, glb.length);
    assert.equal(index.heroes.hero_draft, undefined);
    assert.equal(index.heroes.hero_rejected, undefined);
  });
});

test('运行包仅含 Live2D 时保留 legacy 3D 绑定；显式动作映射优先', async () => {
  await withTempDir(async (dir) => {
    const publicDir = path.join(dir, 'public');
    const bundlesDir = path.join(dir, 'runtime');
    await put(publicDir, 'assets/models/heroes/hero_c.glb', makeGlb(['idle']));
    await writeBundle(bundlesDir, 'hero_c', {
      templateId: 'hero_c',
      files: [
        { role: 'live2d', path: 'live2d/hero_c.model3.json', content: '{}' },
        { role: 'model3d', path: 'model/hero_c.glb', content: makeGlb(['idle', 'Attack', 'die']) },
      ],
      variants: {
        live2d: { runtime: 'layer-rig-v1', entry: 'live2d/hero_c.model3.json' },
        model3d: {
          entry: 'model/hero_c.glb',
          actions: { attack: { clip: 'Attack', loop: false }, ultimate: { clip: 'ult_cutscene' } },
        },
      },
    });
    const { index } = await ingest({ publicDir, bundlesDir, dryRun: true });
    const entry = index.heroes.hero_c;
    assert.equal(entry.live2d.runtime, 'layer-rig-v1');
    assert.equal(entry.model3d.entry, '/assets/models/heroes/hero_c.glb');
    assert.deepEqual(entry.model3d.actions, {
      idle: { clip: 'idle' },
      attack: { clip: 'Attack', loop: false },
      die: { clip: 'die' },
      ultimate: { clip: 'ult_cutscene' },
    });
  });
});

test('校验失败：sha256 不匹配、路径穿越、角色文件名不符均在投放前拒绝', async () => {
  await withTempDir(async (dir) => {
    const publicDir = path.join(dir, 'public');
    const bundlesDir = path.join(dir, 'runtime');
    const outFile = path.join(dir, 'index.json');
    const spec = () => ({
      templateId: 'hero_bad',
      files: [{ role: 'portrait2dTier1', path: 'portraits/hero_bad_t1.webp', content: 'ok' }],
    });

    await writeBundle(bundlesDir, 'bad-sha', {
      ...spec(),
      mutateManifest: (manifest) => {
        manifest.files[0].sha256 = '0'.repeat(64);
      },
    });
    await assert.rejects(() => ingest({ publicDir, bundlesDir, outFile }), /sha256 不匹配/);
    await assert.rejects(() => stat(outFile), /ENOENT/);

    await rm(bundlesDir, { recursive: true, force: true });
    await writeBundle(bundlesDir, 'bad-traversal', {
      ...spec(),
      mutateManifest: (manifest) => {
        manifest.files[0].path = 'portraits/../hero_bad_t1.webp';
      },
    });
    await assert.rejects(() => ingest({ publicDir, bundlesDir, outFile }), /安全相对路径/);

    await rm(bundlesDir, { recursive: true, force: true });
    await writeBundle(bundlesDir, 'bad-name', {
      templateId: 'hero_bad',
      files: [{ role: 'portrait2dTier1', path: 'portraits/wrong_name.webp', content: 'ok' }],
    });
    await assert.rejects(() => ingest({ publicDir, bundlesDir, outFile }), /文件名必须是 hero_bad_t1\.webp/);
    await assert.rejects(() => stat(path.join(publicDir, 'anime-heroes/portraits/wrong_name.webp')), /ENOENT/);
  });
});

test('校验失败：draft 不校验文件内容但不导入；variants 入口与 role 不匹配被拒', async () => {
  await withTempDir(async (dir) => {
    const publicDir = path.join(dir, 'public');
    const bundlesDir = path.join(dir, 'runtime');
    await writeBundle(bundlesDir, 'draft-missing', {
      templateId: 'draft_only',
      status: 'draft',
      files: [{ role: 'model3d', path: 'model/missing.glb', content: 'x' }],
      variants: { model3d: { entry: 'model/missing.glb' } },
      mutateManifest: (manifest, bundleDir) => {
        manifest.files[0].bytes = 1;
      },
    });
    const prepared = await prepareRuntimeBundles({ bundlesDir, publicDir });
    assert.equal(prepared.entries.size, 0);
    assert.equal(prepared.skipped.length, 1);

    const base = {
      schemaVersion: 1,
      templateId: 'hero_x',
      revision: 'r1',
      status: 'approved',
      generatedAt: '2026-12-19T12:00:00.000Z',
      variants: { model3d: { entry: 'live2d/wrong.json' } },
      files: [{ role: 'live2d', path: 'live2d/wrong.json', sha256: 'a'.repeat(64), bytes: 2 }],
    };
    assert.throws(() => validateRuntimeBundleManifest(base, 'inline'), /variants\.model3d\.entry/);
    assert.throws(() => validateRuntimeBundleManifest({ ...base, schemaVersion: 3 }, 'inline'), /schemaVersion/);
    assert.throws(
      () => validateRuntimeBundleManifest({ ...base, variants: {}, files: [{ ...base.files[0], role: 'unknown' }] }, 'inline'),
      /role 非法/,
    );
  });
});

test('v2 运行包兼容 webgl-rig-v2、showcase_idle 与 approvals/qcSummary 审计字段', async () => {
  await withTempDir(async (dir) => {
    const publicDir = path.join(dir, 'public');
    const bundlesDir = path.join(dir, 'runtime');
    const glb = makeGlb(['idle', 'showcase_idle', 'attack', 'hit', 'ultimate', 'die']);
    await writeBundle(bundlesDir, 'hero_v2', {
      templateId: 'hero_v2',
      revision: 'rev-v2-001',
      files: [
        { role: 'portrait2dTier1', path: 'portraits/hero_v2_t1.webp', content: 't1-core' },
        { role: 'live2d', path: 'live2d/rig.v2.json', content: '{"schemaVersion":"rig.v2"}' },
        { role: 'model3d', path: 'model/hero_v2.glb', content: glb },
      ],
      variants: {
        live2d: { runtime: 'webgl-rig-v2', entry: 'live2d/rig.v2.json', fit: { scale: 1.05, offsetY: 2 } },
        model3d: { entry: 'model/hero_v2.glb', actions: { showcase_idle: { clip: 'showcase_idle', loop: true } } },
      },
      mutateManifest: (manifest) => {
        manifest.schemaVersion = 2;
        manifest.approvals = {
          portrait2d: { revision: 'rev-2d-1', reviewer: 'art-lead', decidedAt: '2026-12-20T02:00:00Z' },
          live2d: { revision: 'rev-l2d-1', reviewer: 'art-lead', decidedAt: '2026-12-20T02:01:00Z' },
          model3d: { revision: 'rev-3d-1', reviewer: 'art-lead', decidedAt: '2026-12-20T02:02:00Z' },
        };
        manifest.qcSummary = { rulesetVersion: '0.2', hardFailCount: 0 };
      },
    });
    const { index, report } = await ingest({ publicDir, bundlesDir, dryRun: true });
    assert.equal(report.imported.length, 1);
    assert.equal(index.heroes.hero_v2.live2d.runtime, 'webgl-rig-v2');
    assert.deepEqual(index.heroes.hero_v2.model3d.actions.showcase_idle, { clip: 'showcase_idle', loop: true });
  });
});

test('dry-run 不复制文件、不写索引，但仍返回合并后的索引', async () => {
  await withTempDir(async (dir) => {
    const publicDir = path.join(dir, 'public');
    const bundlesDir = path.join(dir, 'runtime');
    const outFile = path.join(dir, 'index.json');
    await writeBundle(bundlesDir, 'hero_d', {
      templateId: 'hero_d',
      files: [{ role: 'model3d', path: 'model/hero_d.glb', content: makeGlb() }],
      variants: { model3d: { entry: 'model/hero_d.glb' } },
    });
    const { index, report } = await ingest({ publicDir, bundlesDir, outFile, dryRun: true });
    assert.equal(report.copiedFiles, 0);
    assert.equal(report.plannedFiles, 1);
    assert.equal(index.heroes.hero_d.model3d.entry, '/assets/models/heroes/hero_d.glb');
    await assert.rejects(() => stat(path.join(publicDir, 'assets/models/heroes/hero_d.glb')), /ENOENT/);
    await assert.rejects(() => stat(outFile), /ENOENT/);
  });
});

test('合并与索引构建保持确定性排序且不修改输入 Map', () => {
  const legacy = new Map([
    ['b', { revision: 'legacy-1', source: 'legacy-scan', portrait2d: { tier1: '/old.webp' } }],
    ['a', { revision: 'legacy-2', source: 'legacy-scan', live2d: { runtime: 'cubism4', entry: '/old.json' } }],
  ]);
  const bundles = new Map([
    ['b', { revision: 'bundle-1', source: 'runtime-bundle', model3d: { entry: '/hero.glb', actions: { idle: { clip: 'idle' } } } }],
  ]);
  const merged = mergeVisualEntries(legacy, bundles);
  assert.deepEqual([...merged.keys()], ['a', 'b']);
  assert.equal(merged.get('b').portrait2d.tier1, '/old.webp');
  assert.equal(merged.get('b').model3d.entry, '/hero.glb');
  assert.equal(legacy.get('b').portrait2d.tier1, '/old.webp');
  assert.equal(legacy.get('b').model3d, undefined);
  const index = buildHeroVisualIndex(merged, 'fixed');
  assert.deepEqual(Object.keys(index.heroes), ['a', 'b']);
  assert.equal(index.generatedAt, 'fixed');
});
