#!/usr/bin/env node
/**
 * P8.5 Phase 2~5 — 全量剩余物品图标（装备 / 宝石符石护符 / 锻造材料 / 消耗品与珍宝）自动批处理流水线
 *
 * 管线：
 *   Prompt Optimizer MCP (image2image) -> 本机 ComfyUI (Krea 2 Turbo Ref-Edit, 768x768)
 *   -> matte_and_export_webp.py (直接按原图精确 origW x origH 输出透明 RGBA WebP)
 *
 * 特点：
 *   - 自动跳过 Phase 1 (artifacts/staged) 已完成的共用图标，避免重复生图
 *   - 断点续跑（raw/ 与 staged/ 均支持跳过已完成项）
 *   - 每 70 次 PO 调用自动清理旧 run 槽位，杜绝 RUN_STORE_FULL
 *   - 单条异常自动重试（最多 2 次）且单条失败不中断整批
 *
 * 用法：
 *   node scripts/p8_5_icon_upgrade/run_all_remaining_phases.mjs --dry-run
 *   node scripts/p8_5_icon_upgrade/run_all_remaining_phases.mjs --all
 *   node scripts/p8_5_icon_upgrade/run_all_remaining_phases.mjs --phase equipment
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { createPromptOptimizerMcpBridge } from 'file:///E:/google/workspace/game-art-studio/src/prompt-optimizer-mcp.mjs';

const REPO_ROOT = 'E:\\google\\workspace\\js\\js-next';
const CODEX_PATH = path.join(REPO_ROOT, 'data', 'tables', 'seed', 'p7-items-codex.json');
const ORIG_ICON_DIR = path.join(REPO_ROOT, 'apps', 'client', 'public', 'assets', 'p7', 'items');
const ART_ROOT = 'E:\\google\\workspace\\js\\art\\p8_5_icons';
const ARTIFACTS_STAGED_DIR = path.join(ART_ROOT, 'artifacts', 'staged');
const MATTE_SCRIPT = path.join(REPO_ROOT, 'scripts', 'p8_5_icon_upgrade', 'matte_and_export_webp.py');
const OVERALL_PROGRESS_PATH = path.join(ART_ROOT, 'all_phases_progress.json');
const COMFY_URL = 'http://127.0.0.1:8188';

const QUALITY_STYLE_CN = {
  BLUE: '清雅蓝玉与精工青铜质感，克制微弱灵光',
  PURPLE: '玄紫流光与鎏银雕花质感，神秘灵韵光晕',
  GOLD: '璀璨鎏金与暖玉宝光质感，尊贵华丽纹饰',
  RED: '赤金炽焰与传世神兵质感，凌厉神辉与精致浮雕',
  GOD: '仙域白金星穹与极阶神威质感，神圣流光与巅峰工艺细节',
};

const ITEM_EXACT_MAP = {
  item_weapon_qinglong: 'item16',
  icon_item_weapon_qinglong: 'item16',
  item_weapon_zhangba: 'item17',
  icon_item_weapon_zhangba: 'item17',
  item_weapon_liangyin: 'item90036',
  icon_item_weapon_liangyin: 'item90036',
  item_weapon_fangtian: 'item90099',
  icon_item_weapon_fangtian: 'item90099',
  item_armor_xuanwu: 'item103',
  icon_item_armor_xuanwu: 'item103',
  item_armor_tengjia: 'item101',
  icon_item_armor_tengjia: 'item101',
  item_accessory_yupei: 'item90026',
  icon_item_accessory_yupei: 'item90026',
  item_accessory_hufu: 'item90030',
  icon_item_accessory_hufu: 'item90030',
  item_mount_chitu: 'item90035',
  icon_item_mount_chitu: 'item90035',
  item_mount_dilu: 'item90053',
  icon_item_mount_dilu: 'item90053',
  item_mat_xuantie: 'dark_iron',
  icon_item_mat_xuantie: 'dark_iron',
  item_mat_xingchen: 'high_stone',
  icon_item_mat_xingchen: 'high_stone',
  item_consumable_stamina: 'spirit_food',
  icon_item_consumable_stamina: 'spirit_food',
  item_treasure_mibao: 'ladder_gift',
  icon_item_treasure_mibao: 'ladder_gift',
  item_orig_main_1: 'item519', item_orig_main_2: 'item521', item_orig_main_3: 'item523',
  item_orig_main_4: 'item525', item_orig_main_5: 'item527', item_orig_main_6: 'item529',
  item_orig_main_7: 'item531', item_orig_main_8: 'item533', item_orig_main_9: 'item535',
  item_orig_main_10: 'item537', item_orig_main_11: 'item520', item_orig_main_12: 'item522',
  item_orig_main_13: 'item524', item_orig_main_14: 'item526', item_orig_main_15: 'item528',
  item_orig_main_16: 'item530', item_orig_main_17: 'item532', item_orig_main_18: 'item534',
  item_orig_main_19: 'item536', item_orig_main_20: 'item538', item_orig_main_21: 'item539',
  item_orig_main_22: 'item541', item_orig_main_23: 'item540', item_orig_main_24: 'item542',
  item_orig_acc_1: 'item3001', item_orig_acc_2: 'item3002', item_orig_acc_3: 'item3003',
  item_orig_acc_4: 'item3004', item_orig_acc_5: 'item3005', item_orig_acc_6: 'item3006',
  item_orig_acc_11: 'item2001', item_orig_acc_12: 'item2002', item_orig_acc_13: 'item2003',
  item_orig_acc_14: 'item2004', item_orig_acc_15: 'item2005', item_orig_acc_16: 'item2006',
  item_orig_acc_21: 'item3101', item_orig_acc_22: 'item3102', item_orig_acc_23: 'item3103',
  item_orig_acc_24: 'item3104', item_orig_acc_25: 'item3105', item_orig_acc_26: 'item3106',
  item_orig_acc_31: 'item2101', item_orig_acc_32: 'item2102', item_orig_acc_33: 'item2103',
  item_orig_acc_34: 'item2104', item_orig_acc_35: 'item2105', item_orig_acc_36: 'item2106',
};

const PHASES = [
  { key: 'equipment', label: 'Phase 2 装备', categories: new Set(['EQUIPMENT']) },
  { key: 'gem_rune', label: 'Phase 3 宝石/符石/护符', categories: new Set(['GEM_RUNE']) },
  { key: 'material', label: 'Phase 4 锻造材料', categories: new Set(['MATERIAL']) },
  { key: 'consumable_treasure', label: 'Phase 5 消耗品与珍宝', categories: new Set(['CONSUMABLE', 'TREASURE']) },
];

function parseArgs() {
  const args = process.argv.slice(2);
  let dryRun = false;
  let onlyPhase = '';
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--dry-run') dryRun = true;
    else if (args[i] === '--phase' && args[i + 1]) {
      onlyPhase = args[i + 1];
      i += 1;
    }
  }
  return { dryRun, onlyPhase };
}

function fnv1aHash(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function resolveAssetKey(rawIcon, availSet) {
  if (!rawIcon) return null;
  const lower = String(rawIcon).trim().toLowerCase().replace(/\.webp$/i, '');
  if (ITEM_EXACT_MAP[lower] && availSet.has(ITEM_EXACT_MAP[lower])) return ITEM_EXACT_MAP[lower];
  if (availSet.has(lower)) return lower;
  const m = /^(?:item|icon_item_|icon_acc_|item_orig_)?(\d+)$/.exec(lower);
  if (m && availSet.has(`item${m[1]}`)) return `item${m[1]}`;
  return null;
}

function loadPhaseInventories() {
  const availSet = new Set(
    fs.readdirSync(ORIG_ICON_DIR).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5)),
  );
  const doneArtifacts = new Set(
    fs.existsSync(ARTIFACTS_STAGED_DIR)
      ? fs.readdirSync(ARTIFACTS_STAGED_DIR).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5))
      : [],
  );

  const codex = JSON.parse(fs.readFileSync(CODEX_PATH, 'utf8'));
  const globalSeen = new Set(doneArtifacts);
  const byPhase = new Map(PHASES.map((p) => [p.key, []]));

  for (const phase of PHASES) {
    const list = byPhase.get(phase.key);
    for (const entry of codex.items) {
      if (!phase.categories.has(entry.category)) continue;
      const key = resolveAssetKey(entry.icon, availSet);
      if (!key || globalSeen.has(key)) continue;
      globalSeen.add(key);
      list.push({
        iconKey: key,
        srcPath: path.join(ORIG_ICON_DIR, `${key}.webp`),
        phaseKey: phase.key,
        category: entry.category,
        slot: entry.slot || '',
        name: entry.name,
        description: entry.description || '',
        quality: entry.quality || 'GOLD',
      });
    }
  }

  // Ensure base generic icons 'gem' and 'amulet' are included in Phase 3 if present and not yet seen
  for (const [extraKey, extraName, extraDesc] of [
    ['gem', '通用灵宝石', '基础通用宝石图标，晶莹多面体晶体质感'],
    ['amulet', '通用灵护符', '基础通用玉石护符图标，古风雕纹与温润玉光'],
  ]) {
    if (availSet.has(extraKey) && !globalSeen.has(extraKey)) {
      globalSeen.add(extraKey);
      byPhase.get('gem_rune').push({
        iconKey: extraKey,
        srcPath: path.join(ORIG_ICON_DIR, `${extraKey}.webp`),
        phaseKey: 'gem_rune',
        category: 'GEM_RUNE',
        slot: '',
        name: extraName,
        description: extraDesc,
        quality: 'GOLD',
      });
    }
  }

  for (const list of byPhase.values()) {
    list.sort((a, b) => a.iconKey.localeCompare(b.iconKey));
  }
  return byPhase;
}

function buildDraftPrompt(item) {
  const qStyle = QUALITY_STYLE_CN[item.quality] || QUALITY_STYLE_CN.GOLD;
  const typeNote = {
    equipment: '东方三国仙侠游戏装备图标（武器/铠甲/饰品/魂器），强化精工金属锻纹、宝石镶嵌、漆面皮革与锋利高光质感',
    gem_rune: '东方仙侠游戏宝石/符石/护符图标，保留原有符文纹路、切面几何造型与色系，强化晶莹通透晶体折射、玉质温润光泽与柔和灵韵光晕',
    material: '东方仙侠游戏锻造与强化材料图标，保留原矿石/精魂/卷轴/晶石的轮廓造型与主色调，强化材质纹理层次与克制灵光',
    consumable_treasure: '东方仙侠游戏消耗品与珍宝道具图标，保留原器物/灵果/礼盒造型与辨识度，强化精致手绘半厚涂质感与温和宝光',
  }[item.phaseKey] || '东方三国仙侠游戏道具图标';

  return [
    `将参考图中的原版游戏道具图标「${item.name}」高清重绘升级为现代顶级国风奇幻 RPG 图标。`,
    `类别质感定位：${typeNote}。`,
    item.description ? `道具设定：${item.description}` : '',
    `品质风格：${qStyle}。`,
    '严格保留参考图中物品的主体造型、轮廓比例、朝向角度与核心配色方案，禁止改变物品种类或增删多余物体。',
    '画面要求：居中完整构图，四周留有干净余量，纯黑简洁底色以便后续透明抠图，超高精度手绘半厚涂质感，锐利高光与柔和体积光，无任何文字、数字、水印、UI 边框或相框。',
  ]
    .filter(Boolean)
    .join('\n');
}

async function prunePromptOptimizerRunsIfNeeded(keepRecent = 20) {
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
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });

  const callTool = async (name, args) => {
    const res = await rpc('tools/call', { name, arguments: args });
    if (res?.isError) throw new Error(res.content?.[0]?.text || `Tool error: ${name}`);
    const text = res?.content?.[0]?.text;
    if (res?.structuredContent) return res.structuredContent;
    return text ? JSON.parse(text) : res;
  };

  let connectionId = '';
  try {
    await rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'p85-all-pruner', version: '1.0.0' },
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
    if (runs.length < 120) return { pruned: 0, total: runs.length };

    runs.sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));
    const toDelete = runs.slice(0, Math.max(0, runs.length - keepRecent));
    let pruned = 0;
    for (const r of toDelete) {
      try {
        await callTool('po_runs_delete', {
          connectionId,
          runId: r.id || r.runId,
          expectedUpdatedAt: Number(r.updatedAt ?? r.createdAt ?? 0),
        });
        pruned += 1;
      } catch {}
    }
    return { pruned, total: runs.length };
  } finally {
    if (connectionId) {
      try { await callTool('po_sources_close', { connectionId }); } catch {}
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
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'krea2_turbo_fp8_scaled.safetensors', weight_dtype: 'default' } },
    '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen3vl_4b_fp8_scaled.safetensors', type: 'krea2', device: 'default' } },
    '3': { class_type: 'VAELoader', inputs: { vae_name: 'qwen_image_vae.safetensors' } },
    '11': { class_type: 'LoadImage', inputs: { image: uploadedImageName } },
    '4': { class_type: 'TextEncodeQwenImageEditPlus', inputs: { clip: ['2', 0], vae: ['3', 0], image1: ['11', 0], prompt: positivePrompt } },
    '10': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['2', 0] } },
    '5': { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['10', 0] } },
    '6': { class_type: 'EmptyLatentImage', inputs: { width: 768, height: 768, batch_size: 1 } },
    '7': {
      class_type: 'KSampler',
      inputs: {
        seed, steps: 8, cfg: 1, sampler_name: 'euler', scheduler: 'simple', denoise: 1,
        model: ['1', 0], positive: ['4', 0], negative: ['5', 0], latent_image: ['6', 0],
      },
    },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['7', 0], vae: ['3', 0] } },
    '9': { class_type: 'SaveImage', inputs: { filename_prefix: prefix, images: ['8', 0] } },
  };
}

async function runComfyImg2Img(item, positivePrompt, outPath) {
  const uploadedName = await uploadImageToComfy(item.srcPath, `p85_ref_${item.iconKey}.webp`);
  const seed = 850000 + (fnv1aHash(item.iconKey) % 100000);
  const workflow = buildKrea2IconWorkflow({
    uploadedImageName: uploadedName,
    positivePrompt,
    seed,
    prefix: `P85_${item.phaseKey}_${item.iconKey}`,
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
  const byPhase = loadPhaseInventories();
  const activePhases = opts.onlyPhase ? PHASES.filter((p) => p.key === opts.onlyPhase) : PHASES;

  let grandTotal = 0;
  for (const p of activePhases) {
    const items = byPhase.get(p.key) || [];
    grandTotal += items.length;
    console.log(`[P8.5] ${p.label} (${p.key}): ${items.length} unique icons`);
  }
  console.log(`[P8.5] Grand Total Remaining: ${grandTotal}`);

  if (opts.dryRun) return;

  try {
    const pruneRes = await prunePromptOptimizerRunsIfNeeded(20);
    console.log(`[P8.5] Initial PO prune: total=${pruneRes.total}, pruned=${pruneRes.pruned}`);
  } catch (err) {
    console.warn(`[P8.5] Initial PO prune warning: ${err.message}`);
  }

  const bridge = createPromptOptimizerMcpBridge();
  let poCallsSincePrune = 0;

  const overall = {
    startedAt: new Date().toISOString(),
    grandTotal,
    grandDone: 0,
    grandFailed: 0,
    currentPhase: '',
    phases: {},
  };

  try {
    for (const p of activePhases) {
      const items = byPhase.get(p.key) || [];
      const workDir = path.join(ART_ROOT, p.key);
      const rawDir = path.join(workDir, 'raw');
      const stagedDir = path.join(workDir, 'staged');
      const promptsCachePath = path.join(workDir, 'prompts_cache.json');
      const progressPath = path.join(workDir, 'progress.json');
      fs.mkdirSync(rawDir, { recursive: true });
      fs.mkdirSync(stagedDir, { recursive: true });

      let promptsCache = fs.existsSync(promptsCachePath)
        ? JSON.parse(fs.readFileSync(promptsCachePath, 'utf8'))
        : {};

      const phaseProg = {
        phase: p.key,
        label: p.label,
        startedAt: new Date().toISOString(),
        total: items.length,
        done: 0,
        failed: 0,
        items: {},
      };
      overall.currentPhase = p.key;
      overall.phases[p.key] = { label: p.label, total: items.length, done: 0, failed: 0 };

      console.log(`\n========== [P8.5] START ${p.label} (${items.length} icons) ==========`);

      for (let idx = 0; idx < items.length; idx += 1) {
        const item = items[idx];
        const rawPath = path.join(rawDir, `${item.iconKey}.png`);
        const stagedPath = path.join(stagedDir, `${item.iconKey}.webp`);
        const t0 = Date.now();

        try {
          // 1. Prompt Optimizer MCP (with cache + auto-prune + retry)
          let cached = promptsCache[item.iconKey];
          if (!cached?.optimized) {
            if (poCallsSincePrune >= 70) {
              try {
                const pr = await prunePromptOptimizerRunsIfNeeded(20);
                console.log(`[P8.5] Periodic PO prune: total=${pr.total}, pruned=${pr.pruned}`);
              } catch {}
              poCallsSincePrune = 0;
            }
            const draft = buildDraftPrompt(item);
            let optimizedText = '';
            let lastPoErr = '';
            for (let attempt = 1; attempt <= 2; attempt += 1) {
              try {
                const opt = await bridge.optimizeTextToImagePrompt({
                  promptType: 'image2image',
                  draft,
                  saveToHistory: false,
                });
                poCallsSincePrune += 1;
                optimizedText = opt?.optimizedPrompt || opt?.prompt || '';
                if (optimizedText) break;
              } catch (poErr) {
                lastPoErr = poErr instanceof Error ? poErr.message : String(poErr);
                if (lastPoErr.includes('RUN_STORE_FULL')) {
                  try { await prunePromptOptimizerRunsIfNeeded(15); } catch {}
                }
                await new Promise((r) => setTimeout(r, 1500));
              }
            }
            cached = {
              name: item.name,
              quality: item.quality,
              category: item.category,
              draft,
              optimized: optimizedText || draft,
              fallbackDraft: !optimizedText,
              poError: optimizedText ? undefined : lastPoErr,
              updatedAt: new Date().toISOString(),
            };
            promptsCache[item.iconKey] = cached;
            fs.writeFileSync(promptsCachePath, JSON.stringify(promptsCache, null, 2), 'utf8');
          }

          // 2. ComfyUI Krea 2 Turbo img2img (skip if raw exists, retry up to 2x)
          let genSkipped = false;
          if (fs.existsSync(rawPath) && fs.statSync(rawPath).size > 10_000) {
            genSkipped = true;
          } else {
            let lastErr = null;
            for (let attempt = 1; attempt <= 2; attempt += 1) {
              try {
                await runComfyImg2Img(item, cached.optimized, rawPath);
                lastErr = null;
                break;
              } catch (e) {
                lastErr = e;
                await new Promise((r) => setTimeout(r, 2000));
              }
            }
            if (lastErr) throw lastErr;
          }

          // 3. Inline exact-size transparent RGBA WebP export
          let stagedMeta = null;
          if (fs.existsSync(stagedPath) && fs.statSync(stagedPath).size > 500 && genSkipped) {
            stagedMeta = { cached: true };
          } else {
            stagedMeta = exportExactSizeWebp(rawPath, item.srcPath, stagedPath);
          }

          const elapsed = Number(((Date.now() - t0) / 1000).toFixed(1));
          phaseProg.done += 1;
          overall.grandDone += 1;
          overall.phases[p.key].done = phaseProg.done;
          phaseProg.items[item.iconKey] = {
            status: 'ok',
            name: item.name,
            elapsedSec: elapsed,
            staged: stagedMeta,
          };
          const dimStr = stagedMeta?.width ? `${stagedMeta.width}x${stagedMeta.height} (${stagedMeta.bytes}B)` : 'cached';
          console.log(`[${p.key} ${idx + 1}/${items.length} | total ${overall.grandDone}/${grandTotal}] OK ${item.iconKey} (${item.name}) -> ${dimStr} in ${elapsed}s`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          phaseProg.failed += 1;
          overall.grandFailed += 1;
          overall.phases[p.key].failed = phaseProg.failed;
          phaseProg.items[item.iconKey] = { status: 'failed', name: item.name, error: msg };
          console.error(`[${p.key} ${idx + 1}/${items.length}] FAIL ${item.iconKey} (${item.name}): ${msg}`);
        }

        fs.writeFileSync(progressPath, JSON.stringify(phaseProg, null, 2), 'utf8');
        overall.updatedAt = new Date().toISOString();
        fs.writeFileSync(OVERALL_PROGRESS_PATH, JSON.stringify(overall, null, 2), 'utf8');
      }

      phaseProg.finishedAt = new Date().toISOString();
      fs.writeFileSync(progressPath, JSON.stringify(phaseProg, null, 2), 'utf8');
      console.log(`========== [P8.5] DONE ${p.label}: done=${phaseProg.done}, failed=${phaseProg.failed}/${items.length} ==========`);
    }
  } finally {
    await bridge.close().catch(() => {});
  }

  overall.finishedAt = new Date().toISOString();
  fs.writeFileSync(OVERALL_PROGRESS_PATH, JSON.stringify(overall, null, 2), 'utf8');
  console.log(`\n[P8.5] ALL PHASES FINISHED: done=${overall.grandDone}, failed=${overall.grandFailed}, total=${grandTotal}`);
}

main().catch((err) => {
  console.error('[P8.5] Fatal error:', err);
  process.exit(1);
});
