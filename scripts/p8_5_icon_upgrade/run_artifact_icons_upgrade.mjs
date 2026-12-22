#!/usr/bin/env node
/**
 * P8.5 Phase 1 — 法宝/神器全量图标图生图升级流水线
 *
 * 流程：
 *   1. 读取 data/tables/seed/p7-artifact-gem-rune.json 全量 107 件法宝（baseTier + forgedTier，去重 135 张唯一图标）
 *   2. 清理 Prompt Optimizer MCP 满额运行槽位（避免 200 条 RUN_STORE_FULL 上限）
 *   3. 逐件编写定制化图生图中文草稿，附原版 icon 图片走 Prompt Optimizer MCP (promptType: 'image2image') 优化，缓存至 prompts_cache.json
 *   4. 上传原版图标至本机 ComfyUI (http://127.0.0.1:8188/upload/image)，调用 Krea 2 Turbo Ref-Edit (TextEncodeQwenImageEditPlus, 768x768, 8 steps)
 *   5. 保存原始高清 PNG 至 E:\google\workspace\js\art\p8_5_icons\artifacts\raw\<iconKey>.png（支持断点续跑）
 *
 * 用法：
 *   node scripts/p8_5_icon_upgrade/run_artifact_icons_upgrade.mjs --pilot
 *   node scripts/p8_5_icon_upgrade/run_artifact_icons_upgrade.mjs --limit 10
 *   node scripts/p8_5_icon_upgrade/run_artifact_icons_upgrade.mjs --all
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { createPromptOptimizerMcpBridge } from 'file:///E:/google/workspace/game-art-studio/src/prompt-optimizer-mcp.mjs';

const REPO_ROOT = 'E:\\google\\workspace\\js\\js-next';
const ART_SEED_PATH = path.join(REPO_ROOT, 'data', 'tables', 'seed', 'p7-artifact-gem-rune.json');
const ORIG_ICON_DIR = path.join(REPO_ROOT, 'apps', 'client', 'public', 'assets', 'p7', 'items');
const WORK_DIR = 'E:\\google\\workspace\\js\\art\\p8_5_icons\\artifacts';
const RAW_DIR = path.join(WORK_DIR, 'raw');
const STAGED_DIR = path.join(WORK_DIR, 'staged');
const MATTE_SCRIPT = path.join(REPO_ROOT, 'scripts', 'p8_5_icon_upgrade', 'matte_and_export_webp.py');
const PROMPTS_CACHE_PATH = path.join(WORK_DIR, 'prompts_cache.json');
const PROGRESS_PATH = path.join(WORK_DIR, 'progress.json');
const COMFY_URL = 'http://127.0.0.1:8188';

const PILOT_KEYS = ['item90018', 'item90012', 'item90036']; // 神机锦囊、焦尾七弦琴、龙胆银枪

const QUALITY_STYLE_CN = {
  BLUE: '清雅蓝玉与精工青铜质感，克制微弱灵光',
  PURPLE: '玄紫流光与鎏银雕花质感，神秘灵韵光晕',
  GOLD: '璀璨鎏金与暖玉宝光质感，尊贵华丽纹饰',
  RED: '赤金炽焰与传世神兵质感，凌厉神辉与精致浮雕',
  GOD: '仙域白金星穹与极阶神威质感，神圣流光与巅峰工艺细节',
};

function parseArgs() {
  const args = process.argv.slice(2);
  let mode = 'pilot';
  let limit = 0;
  let forcePrompt = false;
  let forceGen = false;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--pilot') mode = 'pilot';
    else if (args[i] === '--all') mode = 'all';
    else if (args[i] === '--limit' && args[i + 1]) {
      mode = 'limit';
      limit = Number.parseInt(args[i + 1], 10) || 3;
      i += 1;
    } else if (args[i] === '--force-prompt') forcePrompt = true;
    else if (args[i] === '--force-gen') forceGen = true;
  }
  return { mode, limit, forcePrompt, forceGen };
}

function loadArtifactInventory() {
  const data = JSON.parse(fs.readFileSync(ART_SEED_PATH, 'utf8'));
  const map = new Map();
  for (const tpl of data.artifacts.templates) {
    for (const tierKey of ['baseTier', 'forgedTier']) {
      const tier = tpl[tierKey];
      if (!tier || !tier.icon) continue;
      const iconKey = `item${Math.floor(tier.icon / 2)}`;
      const srcPath = path.join(ORIG_ICON_DIR, `${iconKey}.webp`);
      if (!fs.existsSync(srcPath)) continue;
      if (!map.has(iconKey)) {
        map.set(iconKey, {
          iconKey,
          srcPath,
          templateId: tpl.templateId,
          name: tier.name || tpl.name,
          description: tier.description || tpl.description || '',
          quality: tier.quality || tpl.quality || 'GOLD',
          isForged: tierKey === 'forgedTier',
        });
      }
    }
  }
  return [...map.values()].sort((a, b) => a.iconKey.localeCompare(b.iconKey));
}

function buildDraftPrompt(item) {
  const qStyle = QUALITY_STYLE_CN[item.quality] || QUALITY_STYLE_CN.GOLD;
  const forgedNote = item.isForged ? '（极阶升华形态，灵光与雕饰更显华贵威严）' : '';
  return [
    `将参考图中的原版东方三国仙侠游戏法宝图标「${item.name}」${forgedNote}高清重绘升级为现代顶级国风奇幻 RPG 道具图标。`,
    item.description ? `道具设定：${item.description}` : '',
    `材质与品质风格：${qStyle}。`,
    '严格保留参考图中法宝的主体造型、轮廓比例、朝向角度与核心配色方案，禁止改变物品种类或增删多余物体。',
    '画面要求：居中完整构图，四周留有干净余量，纯深色微渐变/纯黑简洁底色以便后续透明抠图，超高精度手绘半厚涂质感，锐利金属/玉石/织物高光与柔和体积光，无任何文字、数字、水印、UI 边框或相框。',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * 轻量 MCP 客户端，专门用于清理 Prompt Optimizer 满额的旧 run 槽位（仅删除非 running 的旧记录）
 */
async function prunePromptOptimizerRunsIfNeeded(keepRecent = 30) {
  const child = spawn('npx.cmd', ['-y', '@prompt-optimizer/mcp-server'], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    shell: true,
  });

  let nextId = 1;
  const pending = new Map();
  let buf = '';

  child.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.id !== undefined && pending.has(msg.id)) {
          const { resolve, reject } = pending.get(msg.id);
          pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch {}
    }
  });

  const rpc = (method, params) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`RPC timeout: ${method}`));
      }, 30000);
      pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });

  const callTool = async (name, args) => {
    const res = await rpc('tools/call', { name, arguments: args });
    if (res?.isError) {
      throw new Error(res.content?.[0]?.text || `Tool error: ${name}`);
    }
    const text = res?.content?.[0]?.text;
    if (res?.structuredContent) return res.structuredContent;
    return text ? JSON.parse(text) : res;
  };

  let connectionId = '';
  try {
    await rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'p85-icon-pruner', version: '1.0.0' },
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} })}\n`);

    const sources = await callTool('po_sources_list', {});
    const src = (sources?.sources || sources || []).find((s) => s.kind === 'desktop-data-dir' || s.sourceId);
    if (!src?.sourceId) return { pruned: 0, total: 0 };

    const opened = await callTool('po_sources_open', { sourceId: src.sourceId });
    connectionId = opened?.connectionId || '';
    if (!connectionId) return { pruned: 0, total: 0 };

    const listed = await callTool('po_runs_list', { connectionId });
    const runs = (listed?.runs || listed || []).filter((r) => !r.deleted && r.status !== 'running');
    if (runs.length < 150) {
      return { pruned: 0, total: runs.length };
    }
    // Sort oldest first and delete down to keepRecent
    runs.sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));
    const toDelete = runs.slice(0, Math.max(0, runs.length - keepRecent));
    let pruned = 0;
    let firstErr = '';
    for (const r of toDelete) {
      try {
        await callTool('po_runs_delete', {
          connectionId,
          runId: r.id || r.runId,
          expectedUpdatedAt: Number(r.updatedAt ?? r.createdAt ?? 0),
        });
        pruned += 1;
      } catch (err) {
        if (!firstErr) firstErr = err instanceof Error ? err.message : String(err);
      }
    }
    if (firstErr && pruned === 0) {
      console.warn(`[P8.5] po_runs_delete sample error: ${firstErr}`);
    }
    return { pruned, total: runs.length };
  } finally {
    if (connectionId) {
      try {
        await callTool('po_sources_close', { connectionId });
      } catch {}
    }
    child.kill();
  }
}

async function uploadImageToComfy(filePath, filename) {
  const bytes = fs.readFileSync(filePath);
  const form = new FormData();
  form.append('image', new Blob([bytes], { type: 'image/webp' }), filename);
  form.append('overwrite', 'true');
  const res = await fetch(`${COMFY_URL}/upload/image`, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`ComfyUI upload failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.name;
}

function buildKrea2IconWorkflow({ uploadedImageName, positivePrompt, seed, prefix }) {
  return {
    '1': {
      class_type: 'UNETLoader',
      inputs: { unet_name: 'krea2_turbo_fp8_scaled.safetensors', weight_dtype: 'default' },
    },
    '2': {
      class_type: 'CLIPLoader',
      inputs: { clip_name: 'qwen3vl_4b_fp8_scaled.safetensors', type: 'krea2', device: 'default' },
    },
    '3': {
      class_type: 'VAELoader',
      inputs: { vae_name: 'qwen_image_vae.safetensors' },
    },
    '11': {
      class_type: 'LoadImage',
      inputs: { image: uploadedImageName },
    },
    '4': {
      class_type: 'TextEncodeQwenImageEditPlus',
      inputs: { clip: ['2', 0], vae: ['3', 0], image1: ['11', 0], prompt: positivePrompt },
    },
    '10': {
      class_type: 'CLIPTextEncode',
      inputs: { text: '', clip: ['2', 0] },
    },
    '5': {
      class_type: 'ConditioningZeroOut',
      inputs: { conditioning: ['10', 0] },
    },
    '6': {
      class_type: 'EmptyLatentImage',
      inputs: { width: 768, height: 768, batch_size: 1 },
    },
    '7': {
      class_type: 'KSampler',
      inputs: {
        seed,
        steps: 8,
        cfg: 1,
        sampler_name: 'euler',
        scheduler: 'simple',
        denoise: 1,
        model: ['1', 0],
        positive: ['4', 0],
        negative: ['5', 0],
        latent_image: ['6', 0],
      },
    },
    '8': {
      class_type: 'VAEDecode',
      inputs: { samples: ['7', 0], vae: ['3', 0] },
    },
    '9': {
      class_type: 'SaveImage',
      inputs: { filename_prefix: prefix, images: ['8', 0] },
    },
  };
}

async function runComfyImg2Img(item, positivePrompt, outPath) {
  const uploadedName = await uploadImageToComfy(item.srcPath, `p85_ref_${item.iconKey}.webp`);
  const seed = 850000 + item.templateId * 37 + (item.isForged ? 17 : 0);
  const workflow = buildKrea2IconWorkflow({
    uploadedImageName: uploadedName,
    positivePrompt,
    seed,
    prefix: `P85_Artifact_${item.iconKey}`,
  });

  const qRes = await fetch(`${COMFY_URL}/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow }),
  });
  if (!qRes.ok) throw new Error(`ComfyUI /prompt failed: ${qRes.status} ${await qRes.text()}`);
  const { prompt_id: promptId } = await qRes.json();

  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 800));
    const hRes = await fetch(`${COMFY_URL}/history/${promptId}`);
    if (!hRes.ok) continue;
    const history = await hRes.json();
    const entry = history[promptId];
    if (!entry) continue;
    if (entry.status?.status_str === 'error') {
      throw new Error(`ComfyUI execution error for ${item.iconKey}`);
    }
    const imgs = entry.outputs?.['9']?.images;
    if (imgs && imgs.length > 0) {
      const img = imgs[0];
      const viewUrl = `${COMFY_URL}/view?filename=${encodeURIComponent(img.filename)}&subfolder=${encodeURIComponent(img.subfolder || '')}&type=${encodeURIComponent(img.type || 'output')}`;
      const imgRes = await fetch(viewUrl);
      if (!imgRes.ok) throw new Error(`ComfyUI /view failed: ${imgRes.status}`);
      const buf = Buffer.from(await imgRes.arrayBuffer());
      fs.writeFileSync(outPath, buf);
      return { bytes: buf.length, seed, promptId };
    }
  }
  throw new Error(`ComfyUI timeout for ${item.iconKey}`);
}

function exportExactSizeWebp(rawPngPath, origWebpPath, stagedWebpPath) {
  const out = execFileSync('python', [MATTE_SCRIPT, rawPngPath, origWebpPath, stagedWebpPath], {
    encoding: 'utf8',
    windowsHide: true,
  });
  return JSON.parse(out.trim());
}

async function main() {
  const opts = parseArgs();
  fs.mkdirSync(RAW_DIR, { recursive: true });
  fs.mkdirSync(STAGED_DIR, { recursive: true });

  const allItems = loadArtifactInventory();
  let targets = allItems;
  if (opts.mode === 'pilot') {
    targets = PILOT_KEYS.map((k) => allItems.find((x) => x.iconKey === k)).filter(Boolean);
  } else if (opts.mode === 'limit') {
    targets = allItems.slice(0, opts.limit);
  }

  let promptsCache = {};
  if (fs.existsSync(PROMPTS_CACHE_PATH)) {
    promptsCache = JSON.parse(fs.readFileSync(PROMPTS_CACHE_PATH, 'utf8'));
  }

  console.log(`[P8.5] Mode=${opts.mode} | Targets=${targets.length}/${allItems.length} | ComfyUI=${COMFY_URL}`);

  // Prune PO runs before starting so we never hit RUN_STORE_FULL
  try {
    const pruneRes = await prunePromptOptimizerRunsIfNeeded(20);
    console.log(`[P8.5] PromptOptimizer run store check: total=${pruneRes.total}, pruned=${pruneRes.pruned}`);
  } catch (err) {
    console.warn(`[P8.5] PromptOptimizer prune warning: ${err.message}`);
  }

  const bridge = createPromptOptimizerMcpBridge();
  const progress = {
    startedAt: new Date().toISOString(),
    mode: opts.mode,
    total: targets.length,
    done: 0,
    failed: 0,
    items: {},
  };

  let poCallsSincePrune = 0;

  try {
    for (let idx = 0; idx < targets.length; idx += 1) {
      const item = targets[idx];
      const outPath = path.join(RAW_DIR, `${item.iconKey}.png`);
      const t0 = Date.now();
      try {
        // Step 1: Optimize prompt via Prompt Optimizer MCP (image2image) with cache
        let cached = promptsCache[item.iconKey];
        if (!cached?.optimized || opts.forcePrompt) {
          if (poCallsSincePrune >= 80) {
            await prunePromptOptimizerRunsIfNeeded(20);
            poCallsSincePrune = 0;
          }
          const draft = buildDraftPrompt(item);
          const opt = await bridge.optimizeTextToImagePrompt({
            promptType: 'image2image',
            draft,
            saveToHistory: false,
          });
          poCallsSincePrune += 1;
          cached = {
            iconKey: item.iconKey,
            name: item.name,
            quality: item.quality,
            draft,
            optimized: opt.optimized,
            provider: opt.provider,
            model: opt.model,
            updatedAt: new Date().toISOString(),
          };
          promptsCache[item.iconKey] = cached;
          fs.writeFileSync(PROMPTS_CACHE_PATH, `${JSON.stringify(promptsCache, null, 2)}\n`, 'utf8');
        }

        // Step 2: Generate upgraded icon via local ComfyUI Krea 2 Turbo Ref-Edit
        let genInfo = { skipped: true };
        if (!fs.existsSync(outPath) || opts.forceGen) {
          genInfo = await runComfyImg2Img(item, cached.optimized, outPath);
        }

        // Step 3: Matte black background & supersample directly to exact original icon dimensions (.webp)
        const stagedPath = path.join(STAGED_DIR, `${item.iconKey}.webp`);
        let exportInfo = { skipped: true };
        if (!fs.existsSync(stagedPath) || !genInfo.skipped || opts.forceGen) {
          exportInfo = exportExactSizeWebp(outPath, item.srcPath, stagedPath);
        }

        const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
        progress.done += 1;
        progress.items[item.iconKey] = {
          status: 'ok',
          name: item.name,
          elapsedSec: Number(elapsed),
          ...genInfo,
          staged: exportInfo,
        };
        const dimStr = exportInfo.width ? `${exportInfo.width}x${exportInfo.height} (${exportInfo.bytes}B)` : 'cached';
        console.log(`[${idx + 1}/${targets.length}] OK ${item.iconKey} (${item.name}) -> ${dimStr} in ${elapsed}s`);
      } catch (err) {
        progress.failed += 1;
        progress.items[item.iconKey] = { status: 'error', name: item.name, error: err.message };
        console.error(`[${idx + 1}/${targets.length}] FAIL ${item.iconKey} (${item.name}): ${err.message}`);
      }
      fs.writeFileSync(PROGRESS_PATH, `${JSON.stringify(progress, null, 2)}\n`, 'utf8');
    }
  } finally {
    await bridge.close();
  }

  console.log(`[P8.5] Finished: done=${progress.done}, failed=${progress.failed}, total=${progress.total}`);
  if (progress.failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
