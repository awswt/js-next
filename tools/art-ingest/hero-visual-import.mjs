#!/usr/bin/env node
/**
 * 美术工坊运行包 → 武将视觉索引 唯一导入器。
 *
 * 用法（在 js-next 根目录）：
 *   node tools/art-ingest/hero-visual-import.mjs
 *   node tools/art-ingest/hero-visual-import.mjs --bundles ../deliverables/runtime --dry-run
 *   node tools/art-ingest/hero-visual-import.mjs --public apps/client/public \
 *     --out apps/client/src/assets/hero-visual-index.generated.json
 *
 * 流程：
 * 1. 扫描 legacy 2D/3D 资产，得到基线索引；
 * 2. 递归查找 runtime-bundle.json，默认只接收 status=approved 的包；
 * 3. 严格校验相对路径、字节数、sha256，全部通过后才投放文件；
 * 4. 将运行包映射为站内 public URL 并合并进客户端索引。
 *
 * 约束：本脚本不读取美术工坊私有数据，不执行任何包内内容，只搬运并校验运行文件。
 * 契约对齐 packages/shared/src/schemas/hero-visual.schema.ts。
 */
import { createHash } from 'node:crypto';
import { copyFile, lstat, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const SCHEMA_VERSION = 1;
const SUPPORTED_BUNDLE_SCHEMA_VERSIONS = new Set([1, 2]);
const ACTIONS = ['idle', 'showcase_idle', 'attack', 'hit', 'ultimate', 'die'];
const RUNTIMES = new Set(['cubism4', 'layer-rig-v1', 'webgl-rig-v2']);
const APPROVAL_KINDS = ['portrait2d', 'live2d', 'model3d'];
const STATUSES = new Set(['draft', 'approved', 'rejected']);
const ROLES = new Set([
  'portrait2dTier1',
  'portrait2dTier2',
  'portrait2dTier3',
  'avatar2d',
  'cutin2d',
  'live2d',
  'model3d',
]);
const HERO_ID_RE = /^[A-Za-z0-9_-]+$/;
const SHA256_RE = /^[a-f0-9]{64}$/;
const TIER_ROLE_RE = /^portrait2dTier([123])$/;

/* --------------------------------- 基础校验 --------------------------------- */

export function isSafeRelativePath(value) {
  if (typeof value !== 'string' || !value || value.length > 320) return false;
  if (value.startsWith('/') || value.includes('\\') || /^[A-Za-z]:/.test(value)) return false;
  const segments = value.split('/');
  return segments.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

function fail(message) {
  throw new Error(message);
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertRecord(value, label) {
  if (!isRecord(value)) fail(`${label} 必须是对象`);
  return value;
}

function assertKnownKeys(obj, allowed, label) {
  const unknown = Object.keys(obj).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) fail(`${label} 包含未知字段：${unknown.join(', ')}`);
}

function assertNonEmptyString(value, label, maxLength = 128) {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    fail(`${label} 必须是非空字符串且长度不超过 ${maxLength}`);
  }
  return value;
}

function validateFit(raw, label) {
  if (raw === undefined) return;
  const fit = assertRecord(raw, label);
  assertKnownKeys(fit, ['scale', 'offsetX', 'offsetY'], label);
  if (fit.scale !== undefined && !(typeof fit.scale === 'number' && Number.isFinite(fit.scale) && fit.scale > 0 && fit.scale <= 100)) {
    fail(`${label}.scale 必须在 (0, 100] 内`);
  }
  for (const key of ['offsetX', 'offsetY']) {
    if (fit[key] !== undefined && !(typeof fit[key] === 'number' && Number.isFinite(fit[key]) && fit[key] >= -100 && fit[key] <= 100)) {
      fail(`${label}.${key} 必须在 [-100, 100] 内`);
    }
  }
}

function validateActions(raw, label) {
  if (raw === undefined) return;
  const actions = assertRecord(raw, label);
  assertKnownKeys(actions, ACTIONS, label);
  for (const action of ACTIONS) {
    const binding = actions[action];
    if (binding === undefined) continue;
    const item = assertRecord(binding, `${label}.${action}`);
    assertKnownKeys(item, ['clip', 'loop'], `${label}.${action}`);
    assertNonEmptyString(item.clip, `${label}.${action}.clip`);
    if (item.loop !== undefined && typeof item.loop !== 'boolean') fail(`${label}.${action}.loop 必须是布尔值`);
  }
}

function validateApprovals(raw, manifest, label) {
  if (raw === undefined) return;
  const approvals = assertRecord(raw, label);
  assertKnownKeys(approvals, APPROVAL_KINDS, label);
  for (const kind of APPROVAL_KINDS) {
    const entry = approvals[kind];
    if (entry === undefined) continue;
    const item = assertRecord(entry, `${label}.${kind}`);
    assertNonEmptyString(item.revision, `${label}.${kind}.revision`);
    assertNonEmptyString(item.reviewer, `${label}.${kind}.reviewer`);
    assertNonEmptyString(item.decidedAt, `${label}.${kind}.decidedAt`, 64);
    if (item.artifactDigest !== undefined) {
      assertNonEmptyString(item.artifactDigest, `${label}.${kind}.artifactDigest`);
    }
    if (kind === 'portrait2d') {
      const has2d = manifest.files.some((f) => TIER_ROLE_RE.test(f.role) || f.role === 'avatar2d' || f.role === 'cutin2d');
      if (!has2d) fail(`${label}.portrait2d 已批准但 files 中缺少 2D 资产`);
    } else if (kind === 'live2d' && !manifest.variants.live2d) {
      fail(`${label}.live2d 已批准但 variants.live2d 缺失`);
    } else if (kind === 'model3d' && !manifest.variants.model3d) {
      fail(`${label}.model3d 已批准但 variants.model3d 缺失`);
    }
  }
}

/** 与 Zod HeroRuntimeBundleManifestSchema 对齐的运行时校验。 */
export function validateRuntimeBundleManifest(raw, sourceLabel = 'runtime-bundle.json') {
  const manifest = assertRecord(raw, sourceLabel);
  assertKnownKeys(
    manifest,
    ['schemaVersion', 'templateId', 'revision', 'status', 'generatedAt', 'variants', 'files', 'approvals', 'qcSummary'],
    sourceLabel,
  );
  if (!SUPPORTED_BUNDLE_SCHEMA_VERSIONS.has(manifest.schemaVersion)) {
    fail(`${sourceLabel}: schemaVersion 必须为 1 或 2`);
  }
  if (typeof manifest.templateId !== 'string' || !HERO_ID_RE.test(manifest.templateId) || manifest.templateId.length > 128) {
    fail(`${sourceLabel}: templateId 仅允许字母、数字、下划线、连字符且不超过 128 字符`);
  }
  assertNonEmptyString(manifest.revision, `${sourceLabel}.revision`);
  if (typeof manifest.revision === 'string' && manifest.revision.length > 128) fail(`${sourceLabel}.revision 过长`);
  if (!STATUSES.has(manifest.status)) fail(`${sourceLabel}: status 非法`);
  assertNonEmptyString(manifest.generatedAt, `${sourceLabel}.generatedAt`, 64);

  const variants = assertRecord(manifest.variants, `${sourceLabel}.variants`);
  assertKnownKeys(variants, ['live2d', 'model3d'], `${sourceLabel}.variants`);
  if (variants.live2d !== undefined) {
    const live2d = assertRecord(variants.live2d, `${sourceLabel}.variants.live2d`);
    assertKnownKeys(live2d, ['runtime', 'entry', 'fit'], `${sourceLabel}.variants.live2d`);
    if (!RUNTIMES.has(live2d.runtime)) fail(`${sourceLabel}.variants.live2d.runtime 非法`);
    if (!isSafeRelativePath(live2d.entry)) fail(`${sourceLabel}.variants.live2d.entry 不是安全相对路径`);
    validateFit(live2d.fit, `${sourceLabel}.variants.live2d.fit`);
  }
  if (variants.model3d !== undefined) {
    const model3d = assertRecord(variants.model3d, `${sourceLabel}.variants.model3d`);
    assertKnownKeys(model3d, ['entry', 'actions', 'fit'], `${sourceLabel}.variants.model3d`);
    if (!isSafeRelativePath(model3d.entry)) fail(`${sourceLabel}.variants.model3d.entry 不是安全相对路径`);
    validateActions(model3d.actions, `${sourceLabel}.variants.model3d.actions`);
    validateFit(model3d.fit, `${sourceLabel}.variants.model3d.fit`);
  }

  if (!Array.isArray(manifest.files) || manifest.files.length === 0) fail(`${sourceLabel}.files 至少包含 1 个文件`);
  const byPath = new Map();
  manifest.files.forEach((rawFile, index) => {
    const label = `${sourceLabel}.files[${index}]`;
    const file = assertRecord(rawFile, label);
    assertKnownKeys(file, ['role', 'path', 'sha256', 'bytes'], label);
    if (!ROLES.has(file.role)) fail(`${label}.role 非法：${String(file.role)}`);
    if (!isSafeRelativePath(file.path)) fail(`${label}.path 不是安全相对路径：${String(file.path)}`);
    if (typeof file.sha256 !== 'string' || !SHA256_RE.test(file.sha256)) fail(`${label}.sha256 必须是 64 位小写十六进制`);
    if (!Number.isInteger(file.bytes) || file.bytes < 0) fail(`${label}.bytes 必须是非负整数`);
    if (byPath.has(file.path)) fail(`${sourceLabel}: files 存在重复 path：${file.path}`);
    byPath.set(file.path, file);
  });
  if (variants.live2d && byPath.get(variants.live2d.entry)?.role !== 'live2d') {
    fail(`${sourceLabel}: variants.live2d.entry 必须指向 role=live2d 的文件`);
  }
  if (variants.model3d && byPath.get(variants.model3d.entry)?.role !== 'model3d') {
    fail(`${sourceLabel}: variants.model3d.entry 必须指向 role=model3d 的文件`);
  }
  validateApprovals(manifest.approvals, manifest, `${sourceLabel}.approvals`);
  if (manifest.qcSummary !== undefined) {
    assertRecord(manifest.qcSummary, `${sourceLabel}.qcSummary`);
  }
  return manifest;
}

/* --------------------------------- 指纹/GLB --------------------------------- */

export function sha256Buffer(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

export function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * 只读取 GLB 容器的 JSON chunk，解析 animations[].name。
 * 非法/不支持/无动画的 GLB 返回 []（调用方降级为无动作绑定，不阻塞导入）。
 */
export function parseGlbAnimationNames(buffer) {
  try {
    if (!buffer || buffer.length < 20) return [];
    if (buffer.readUInt32LE(0) !== 0x46546c67) return [];
    if (buffer.readUInt32LE(4) < 2) return [];
    const jsonLength = buffer.readUInt32LE(12);
    const jsonType = buffer.readUInt32LE(16);
    if (jsonType !== 0x4e4f534a) return [];
    const jsonEnd = 20 + jsonLength;
    if (jsonEnd > buffer.length || jsonLength <= 0) return [];
    const text = buffer.subarray(20, jsonEnd).toString('utf8').replace(/\u0000+$/u, '').trim();
    const gltf = JSON.parse(text);
    if (!isRecord(gltf) || !Array.isArray(gltf.animations)) return [];
    const names = [];
    for (const animation of gltf.animations) {
      if (isRecord(animation) && typeof animation.name === 'string' && animation.name.length > 0 && !names.includes(animation.name)) {
        names.push(animation.name);
      }
    }
    return names;
  } catch {
    return [];
  }
}

/** 将 manifest 中显式 actions 与 GLB 实际 clip 名合并；只输出真实存在的动作。 */
export function resolveActionBindings(providedActions, animationNames) {
  const actions = {};
  for (const logical of ACTIONS) {
    const provided = providedActions?.[logical];
    if (provided) {
      actions[logical] = provided.loop === undefined ? { clip: provided.clip } : { clip: provided.clip, loop: provided.loop };
      continue;
    }
    const clip = animationNames.find((name) => name.toLowerCase() === logical);
    if (clip) actions[logical] = { clip };
  }
  return actions;
}

/* --------------------------------- 文件系统辅助 --------------------------------- */

async function listDirectory(dir) {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') return null;
    throw error;
  }
}

async function walkFiles(root) {
  const out = [];
  const entries = await listDirectory(root);
  if (!entries) return [];
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) out.push(...(await walkFiles(full)));
    else out.push(full);
  }
  return out;
}

function assertInsideDir(root, child, label) {
  const relative = path.relative(root, child);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    fail(`${label}: 路径越界 ${child}`);
  }
}

/* --------------------------------- legacy 扫描 --------------------------------- */

/**
 * 扫描既有 public 资产，保持与 apps/client/src/assets/hero-visuals.ts 的命名完全一致：
 * - portraits/<id>_t{1,2,3}.webp；avatars/<id>.webp；cutins/<id>.webp
 * - assets/models/heroes/<id>.glb
 */
export async function scanLegacyVisuals(publicDir) {
  const heroes = new Map();
  const animeDir = path.join(publicDir, 'anime-heroes');

  const portraits = await listDirectory(path.join(animeDir, 'portraits'));
  if (portraits) {
    const tiersByHero = new Map();
    for (const entry of portraits.filter((item) => item.isFile()).sort((a, b) => a.name.localeCompare(b.name))) {
      const match = /^([A-Za-z0-9_-]+)_t([123])\.webp$/i.exec(entry.name);
      if (!match) continue;
      const [, heroId, tier] = match;
      if (!tiersByHero.has(heroId)) tiersByHero.set(heroId, {});
      tiersByHero.get(heroId)[`tier${tier}`] = `/anime-heroes/portraits/${entry.name}`;
    }
    const avatars = new Set(
      (await listDirectory(path.join(animeDir, 'avatars')))?.filter((item) => item.isFile()).map((item) => item.name) ?? [],
    );
    const cutins = new Set(
      (await listDirectory(path.join(animeDir, 'cutins')))?.filter((item) => item.isFile()).map((item) => item.name) ?? [],
    );
    for (const [heroId, tiers] of tiersByHero) {
      const portrait2d = { ...tiers };
      if (avatars.has(`${heroId}.webp`)) portrait2d.avatar = `/anime-heroes/avatars/${heroId}.webp`;
      if (cutins.has(`${heroId}.webp`)) portrait2d.cutin = `/anime-heroes/cutins/${heroId}.webp`;
      heroes.set(heroId, portrait2d);
    }
  }

  const modelsDir = path.join(publicDir, 'assets', 'models', 'heroes');
  const modelEntries = await listDirectory(modelsDir);
  if (modelEntries) {
    for (const entry of modelEntries.filter((item) => item.isFile() && item.name.toLowerCase().endsWith('.glb')).sort((a, b) => a.name.localeCompare(b.name))) {
      const heroId = entry.name.slice(0, -4);
      if (!HERO_ID_RE.test(heroId)) continue;
      const modelPath = path.join(modelsDir, entry.name);
      const info = await stat(modelPath);
      if (info.size === 0) continue;
      const animationNames = parseGlbAnimationNames(await readFile(modelPath));
      const actions = resolveActionBindings(undefined, animationNames);
      const model3d = { entry: `/assets/models/heroes/${entry.name}` };
      if (Object.keys(actions).length > 0) model3d.actions = actions;
      const previous = heroes.get(heroId) ?? {};
      previous.model3d = model3d;
      heroes.set(heroId, previous);
    }
  }

  const out = new Map();
  for (const heroId of [...heroes.keys()].sort((a, b) => a.localeCompare(b))) {
    const value = heroes.get(heroId);
    const entry = {
      revision: `legacy-${sha256Hex(JSON.stringify(value)).slice(0, 16)}`,
      source: 'legacy-scan',
    };
    if (value.portrait2d || value.tier1 || value.tier2 || value.tier3) {
      const portrait2d = {};
      for (const key of ['tier1', 'tier2', 'tier3', 'avatar', 'cutin']) {
        if (value[key]) portrait2d[key] = value[key];
      }
      entry.portrait2d = portrait2d;
    }
    if (value.model3d) entry.model3d = value.model3d;
    out.set(heroId, entry);
  }
  return out;
}

/* --------------------------------- 运行包导入 --------------------------------- */

function destinationForFile(templateId, file) {
  const base = path.posix.basename(file.path);
  const tierMatch = TIER_ROLE_RE.exec(file.role);
  if (tierMatch) {
    const tier = tierMatch[1];
    const expected = `${templateId}_t${tier}.webp`;
    if (base !== expected) fail(`角色 ${file.role} 的文件名必须是 ${expected}，实际为 ${file.path}`);
    return { relDest: `anime-heroes/portraits/${base}`, url: `/anime-heroes/portraits/${base}`, kind: file.role };
  }
  if (file.role === 'avatar2d' || file.role === 'cutin2d') {
    const expected = `${templateId}.webp`;
    if (base !== expected) fail(`角色 ${file.role} 的文件名必须是 ${expected}，实际为 ${file.path}`);
    const folder = file.role === 'avatar2d' ? 'avatars' : 'cutins';
    return { relDest: `anime-heroes/${folder}/${base}`, url: `/anime-heroes/${folder}/${base}`, kind: file.role };
  }
  if (file.role === 'live2d') {
    if (!file.path.startsWith('live2d/')) fail(`live2d 文件必须放在运行包的 live2d/ 目录下：${file.path}`);
    const rel = file.path.slice('live2d/'.length);
    const relDest = `anime-heroes/live2d/${templateId}/${rel}`;
    return { relDest, url: `/${relDest}`, kind: file.role };
  }
  if (file.role === 'model3d') {
    if (!base.toLowerCase().endsWith('.glb')) fail(`model3d 文件必须是 .glb：${file.path}`);
    const relDest = `assets/models/heroes/${base}`;
    return { relDest, url: `/${relDest}`, kind: file.role };
  }
  fail(`未知文件角色：${file.role}`);
}

/**
 * 读取并校验所有运行包；返回待投放文件计划与运行包条目（不写磁盘）。
 */
export async function prepareRuntimeBundles({ bundlesDir, publicDir }) {
  const result = { entries: new Map(), copies: [], imported: [], skipped: [], publicDir };
  if (!bundlesDir) return result;
  const manifestPaths = (await walkFiles(bundlesDir)).filter((file) => path.basename(file) === 'runtime-bundle.json');
  const seenTemplates = new Map();
  const destOwners = new Map();

  for (const manifestPath of manifestPaths.sort((a, b) => a.localeCompare(b))) {
    const bundleDir = path.dirname(manifestPath);
    const relManifest = path.relative(bundlesDir, manifestPath) || 'runtime-bundle.json';
    let parsed;
    try {
      parsed = JSON.parse(await readFile(manifestPath, 'utf8'));
    } catch (error) {
      fail(`${relManifest}: JSON 解析失败：${error instanceof Error ? error.message : String(error)}`);
    }
    const manifest = validateRuntimeBundleManifest(parsed, relManifest);
    if (manifest.status !== 'approved') {
      result.skipped.push({ manifest: relManifest, templateId: manifest.templateId, status: manifest.status });
      continue;
    }
    if (seenTemplates.has(manifest.templateId)) {
      fail(`templateId=${manifest.templateId} 存在多个 approved 运行包：${seenTemplates.get(manifest.templateId)} 与 ${relManifest}`);
    }
    seenTemplates.set(manifest.templateId, relManifest);

    const filesPlan = [];
    for (const file of manifest.files) {
      const sourceAbs = path.resolve(bundleDir, file.path);
      assertInsideDir(bundleDir, sourceAbs, `${relManifest}: ${file.path}`);
      const info = await lstat(sourceAbs).catch(() => null);
      if (!info) fail(`${relManifest}: 缺少运行包文件 ${file.path}`);
      if (!info.isFile()) fail(`${relManifest}: ${file.path} 必须是普通文件（禁止符号链接/目录）`);
      const buffer = await readFile(sourceAbs);
      if (buffer.byteLength !== file.bytes) fail(`${relManifest}: ${file.path} 字节数不匹配（manifest=${file.bytes}, actual=${buffer.byteLength}）`);
      const actualSha = sha256Buffer(buffer);
      if (actualSha !== file.sha256) fail(`${relManifest}: ${file.path} sha256 不匹配`);
      const dest = destinationForFile(manifest.templateId, file);
      if (destOwners.has(dest.relDest) && destOwners.get(dest.relDest) !== manifest.templateId) {
        fail(`目标文件冲突：${dest.relDest} 同时被 ${destOwners.get(dest.relDest)} 与 ${manifest.templateId} 写入`);
      }
      destOwners.set(dest.relDest, manifest.templateId);
      filesPlan.push({ ...file, ...dest, sourceAbs, buffer });
    }

    const entry = {
      revision: manifest.revision,
      source: 'runtime-bundle',
    };
    const portrait2d = {};
    for (const file of filesPlan) {
      const tierMatch = TIER_ROLE_RE.exec(file.role);
      if (tierMatch) portrait2d[`tier${tierMatch[1]}`] = file.url;
      else if (file.role === 'avatar2d') portrait2d.avatar = file.url;
      else if (file.role === 'cutin2d') portrait2d.cutin = file.url;
    }
    if (Object.keys(portrait2d).length > 0) entry.portrait2d = portrait2d;

    if (manifest.variants.live2d) {
      const live = filesPlan.find((file) => file.role === 'live2d' && file.path === manifest.variants.live2d.entry);
      if (!live) fail(`${relManifest}: 找不到 variants.live2d.entry 对应文件`);
      entry.live2d = { runtime: manifest.variants.live2d.runtime, entry: live.url };
      if (manifest.variants.live2d.fit) entry.live2d.fit = manifest.variants.live2d.fit;
    }
    if (manifest.variants.model3d) {
      const model = filesPlan.find((file) => file.role === 'model3d' && file.path === manifest.variants.model3d.entry);
      if (!model) fail(`${relManifest}: 找不到 variants.model3d.entry 对应文件`);
      const animationNames = parseGlbAnimationNames(model.buffer);
      const actions = resolveActionBindings(manifest.variants.model3d.actions, animationNames);
      entry.model3d = { entry: model.url };
      if (Object.keys(actions).length > 0) entry.model3d.actions = actions;
      if (manifest.variants.model3d.fit) entry.model3d.fit = manifest.variants.model3d.fit;
    }

    result.entries.set(manifest.templateId, entry);
    result.copies.push(...filesPlan.map((file) => ({ sourceAbs: file.sourceAbs, relDest: file.relDest })));
    result.imported.push({
      templateId: manifest.templateId,
      revision: manifest.revision,
      manifest: relManifest,
      fileCount: filesPlan.length,
      destRoot: path.join(publicDir, 'anime-heroes', 'live2d', manifest.templateId),
      roles: [...new Set(filesPlan.map((file) => file.role))],
    });
  }
  return result;
}

export async function applyBundleCopyPlan({ publicDir, copies }) {
  let copied = 0;
  for (const copy of copies) {
    const destAbs = path.resolve(publicDir, copy.relDest);
    assertInsideDir(publicDir, destAbs, '投放目标');
    await mkdir(path.dirname(destAbs), { recursive: true });
    await copyFile(copy.sourceAbs, destAbs);
    copied += 1;
  }
  return copied;
}

/** 合并 legacy 基线与运行包条目：运行包按字段覆盖，未提供的字段保留 legacy。 */
export function mergeVisualEntries(legacyEntries, bundleEntries) {
  const merged = new Map();
  for (const [heroId, entry] of legacyEntries) {
    merged.set(heroId, {
      ...entry,
      ...(entry.portrait2d ? { portrait2d: { ...entry.portrait2d } } : {}),
      ...(entry.model3d ? { model3d: { ...entry.model3d } } : {}),
    });
  }
  for (const [heroId, bundleEntry] of bundleEntries) {
    const base = merged.get(heroId);
    const portrait2d = { ...(base?.portrait2d ?? {}), ...(bundleEntry.portrait2d ?? {}) };
    const next = {
      revision: bundleEntry.revision,
      source: 'runtime-bundle',
    };
    if (Object.keys(portrait2d).length > 0) next.portrait2d = portrait2d;
    const live2d = bundleEntry.live2d ?? base?.live2d;
    if (live2d) next.live2d = { ...live2d };
    const model3d = bundleEntry.model3d ?? base?.model3d;
    if (model3d) next.model3d = { ...model3d, ...(model3d.actions ? { actions: { ...model3d.actions } } : {}) };
    merged.set(heroId, next);
  }
  return new Map([...merged.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

export function buildHeroVisualIndex(heroEntries, generatedAt = new Date().toISOString()) {
  const heroes = {};
  for (const [heroId, entry] of [...heroEntries.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (!HERO_ID_RE.test(heroId)) fail(`非法 heroId：${heroId}`);
    heroes[heroId] = entry;
  }
  return { schemaVersion: SCHEMA_VERSION, generatedAt, heroes };
}

export async function ingest({
  publicDir,
  bundlesDir = null,
  outFile = null,
  now = new Date().toISOString(),
  dryRun = false,
}) {
  if (!publicDir) fail('publicDir 必填');
  const resolvedPublic = path.resolve(publicDir);
  const legacy = await scanLegacyVisuals(resolvedPublic);
  const bundles = await prepareRuntimeBundles({ bundlesDir: bundlesDir ? path.resolve(bundlesDir) : null, publicDir: resolvedPublic });
  const merged = mergeVisualEntries(legacy, bundles.entries);
  const index = buildHeroVisualIndex(merged, now);
  let copiedFiles = 0;
  if (!dryRun) {
    copiedFiles = await applyBundleCopyPlan({ publicDir: resolvedPublic, copies: bundles.copies });
    if (outFile) {
      const resolvedOut = path.resolve(outFile);
      await mkdir(path.dirname(resolvedOut), { recursive: true });
      await writeFile(resolvedOut, `${JSON.stringify(index, null, 2)}\n`, 'utf8');
    }
  }
  return {
    index,
    report: {
      legacyHeroes: legacy.size,
      totalHeroes: Object.keys(index.heroes).length,
      imported: bundles.imported,
      skipped: bundles.skipped,
      plannedFiles: bundles.copies.length,
      copiedFiles,
      outFile: outFile ? path.resolve(outFile) : null,
      dryRun,
    },
  };
}

/* --------------------------------- CLI --------------------------------- */

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--public') options.publicDir = argv[++i];
    else if (arg === '--bundles') options.bundlesDir = argv[++i];
    else if (arg === '--out') options.outFile = argv[++i];
    else if (arg === '--now') options.now = argv[++i];
    else if (arg === '--help' || arg === '-h') options.help = true;
    else fail(`未知参数：${arg}`);
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write('用法：node tools/art-ingest/hero-visual-import.mjs [--public <dir>] [--bundles <dir>] [--out <file>] [--now <iso>] [--dry-run]\n');
    return;
  }
  const here = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(here, '../..');
  const publicDir =
    options.publicDir ??
    (process.env.ART_PUBLIC_DIR?.trim() || path.join(repoRoot, 'apps', 'client', 'public'));
  const outFile =
    options.outFile ??
    (process.env.ART_VISUAL_INDEX_OUT?.trim() ||
      path.join(repoRoot, 'apps', 'client', 'src', 'assets', 'hero-visual-index.generated.json'));
  let bundlesDir = options.bundlesDir ?? (process.env.ART_BUNDLES_DIR?.trim() || null);
  if (bundlesDir === '') bundlesDir = null;
  if (bundlesDir === null) {
    const candidate = path.resolve(repoRoot, '..', 'deliverables', 'runtime');
    const dirInfo = await listDirectory(candidate).catch(() => null);
    bundlesDir = dirInfo ? candidate : null;
  }
  const { report } = await ingest({
    publicDir,
    bundlesDir,
    outFile,
    now: options.now ?? new Date().toISOString(),
    dryRun: Boolean(options.dryRun),
  });
  process.stdout.write(
    `[art-ingest] legacy=${report.legacyHeroes} total=${report.totalHeroes} approvedBundles=${report.imported.length} skipped=${report.skipped.length} files=${report.copiedFiles}/${report.plannedFiles}${report.dryRun ? ' (dry-run)' : ''}\n`,
  );
  for (const item of report.imported) {
    process.stdout.write(`  + ${item.templateId}@${item.revision} (${item.roles.join(',')}) <- ${item.manifest}\n`);
  }
  for (const item of report.skipped) {
    process.stdout.write(`  - skip ${item.templateId} [${item.status}] <- ${item.manifest}\n`);
  }
  if (!report.dryRun) process.stdout.write(`[art-ingest] wrote ${report.outFile}\n`);
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  main().catch((error) => {
    process.stderr.write(`[art-ingest] 失败：${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
