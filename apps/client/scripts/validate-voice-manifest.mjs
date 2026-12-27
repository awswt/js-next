import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = resolve(clientRoot, 'src', 'audio', 'voice-cues.json');
const assetsRoot = resolve(clientRoot, 'public', 'assets');
const allowedActions = new Set(['NORMAL_ATTACK', 'ULTIMATE_SKILL', 'STUN_SKIP', 'DEFEATED_BY_DOT']);
const errors = [];

let manifest;
try {
  manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
} catch (error) {
  console.error(`无法读取 ${manifestPath}: ${error.message}`);
  process.exit(1);
}

if (manifest?.schemaVersion !== 1) errors.push('schemaVersion 必须为 1');
if (!Array.isArray(manifest?.cues)) errors.push('cues 必须为数组');
if (!Array.isArray(manifest?.bindings)) errors.push('bindings 必须为数组');

const cueIds = new Set();
const assetPaths = new Set();
for (const [index, cue] of (Array.isArray(manifest?.cues) ? manifest.cues : []).entries()) {
  const label = `cues[${index}]`;
  if (typeof cue?.cueId !== 'string' || !cue.cueId.trim()) errors.push(`${label}.cueId 为空`);
  else if (cueIds.has(cue.cueId)) errors.push(`${label}.cueId 重复: ${cue.cueId}`);
  else cueIds.add(cue.cueId);
  const assetPath = cue?.assetPath;
  const validPath =
    typeof assetPath === 'string' &&
    /^audio\/voice_v2\/[a-z0-9][a-z0-9/_-]*\.mp3$/.test(assetPath) &&
    !assetPath.includes('..') &&
    !assetPath.includes('\\');
  if (!validPath) {
    errors.push(`${label}.assetPath 非法: ${String(assetPath)}`);
    continue;
  }
  if (assetPaths.has(assetPath)) errors.push(`${label}.assetPath 重复: ${assetPath}`);
  assetPaths.add(assetPath);
  const fullPath = resolve(assetsRoot, assetPath);
  if (!fullPath.startsWith(`${assetsRoot}\\`) && !fullPath.startsWith(`${assetsRoot}/`)) {
    errors.push(`${label}.assetPath 越界: ${assetPath}`);
  } else if (!existsSync(fullPath)) {
    errors.push(`${label} 资源不存在: ${assetPath}`);
  } else {
    const stats = statSync(fullPath);
    if (!stats.isFile()) {
      errors.push(`${label} 资源不是常规文件: ${assetPath}`);
    } else if (stats.size <= 0) {
      errors.push(`${label} 资源为空文件: ${assetPath}`);
    }
  }
  if (cue?.format !== 'mp3') errors.push(`${label}.format 必须为 mp3`);
  if (cue?.gainDb !== undefined && !Number.isFinite(cue.gainDb)) {
    errors.push(`${label}.gainDb 非法`);
  }
}

for (const [index, binding] of (Array.isArray(manifest?.bindings) ? manifest.bindings : []).entries()) {
  const label = `bindings[${index}]`;
  if (typeof binding?.heroId !== 'string' || !binding.heroId.trim()) errors.push(`${label}.heroId 为空`);
  if (!allowedActions.has(binding?.actionType)) errors.push(`${label}.actionType 非法`);
  if (typeof binding?.cueId !== 'string' || !cueIds.has(binding.cueId)) {
    errors.push(`${label}.cueId 未登记: ${String(binding?.cueId)}`);
  }
  if (binding?.skillId !== undefined && (typeof binding.skillId !== 'string' || !binding.skillId.trim())) {
    errors.push(`${label}.skillId 非法`);
  }
  if (binding?.delayMs !== undefined && (!Number.isFinite(binding.delayMs) || binding.delayMs < 0)) {
    errors.push(`${label}.delayMs 非法`);
  }
  if (
    binding?.volumeScale !== undefined &&
    (!Number.isFinite(binding.volumeScale) || binding.volumeScale < 0 || binding.volumeScale > 1)
  ) {
    errors.push(`${label}.volumeScale 非法`);
  }
}

if (errors.length > 0) {
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log(`voice manifest valid: ${cueIds.size} cues, ${manifest.bindings.length} bindings`);
