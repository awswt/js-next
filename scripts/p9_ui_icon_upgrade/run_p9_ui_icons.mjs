#!/usr/bin/env node
/**
 * P9.5 UI 图标升级管线（Phase 9 WP5 强制管线）：
 *   原版《将神》解包 PNG（raw_assets/original_motion_fx）
 *     → 本机 @prompt-optimizer/mcp-server `image2image-general-optimize` 生成现代化提示词
 *     → 本机 ComfyUI 127.0.0.1:8188 Krea2 Turbo Ref-Edit 图生图（原图作结构参考）
 *     → matte_and_export_ui_webp.py 透明底 + 原尺寸 RGBA WebP
 *     → 发布到 apps/client/public/assets/ui/<group>/ 并写入 art/p9_ui_icons/manifest.json
 *
 * 范围（仅本次 P9.5 任务新增/涉及、未在 P8.5 升级过的图标；装备/法宝/材料/宝石等已升级的不重做）：
 *   - gameplay 12：P9 WP5 玩法入口/底部导航 12 枚（新 P9.5 面板均从这些入口进入）
 *   - spirits 10：WP3 灵兽（ui_spiriticon.icon_long1..10）
 *   - formations 8：WP4 八大阵型（ui_formation.icon_zhenxing1..8）
 *   - avatars 2：WP15 icon_templates（face2000 / face2002）
 *
 * 用法：
 *   node scripts/p9_ui_icon_upgrade/run_p9_ui_icons.mjs --dry-run
 *   node scripts/p9_ui_icon_upgrade/run_p9_ui_icons.mjs --only growth,arena,p7-pve-towers
 *   node scripts/p9_ui_icon_upgrade/run_p9_ui_icons.mjs --all
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createPromptOptimizerMcpBridge } from 'file:///E:/google/workspace/game-art-studio/src/prompt-optimizer-mcp.mjs';

const REPO_ROOT = 'E:\\google\\workspace\\js\\js-next';
const RAW_ROOT = 'E:\\google\\workspace\\js\\raw_assets\\original_motion_fx';
const ART_ROOT = 'E:\\google\\workspace\\js\\art\\p9_ui_icons';
const PUBLIC_UI_ROOT = path.join(REPO_ROOT, 'apps', 'client', 'public', 'assets', 'ui');
const MATTE_SCRIPT = path.join(REPO_ROOT, 'scripts', 'p9_ui_icon_upgrade', 'matte_and_export_ui_webp.py');
const COMFY_URL = 'http://127.0.0.1:8188';
const TEMPLATE_ID = 'image2image-general-optimize';

const GAMEPLAY = [
  ['campaign', '征战', 'ui_main', 'icon_zhengzhan_normal', 74, 74],
  ['recruit', '聚贤', 'ui_main', 'icon_zhaomu_normal', 74, 74],
  ['roster', '武将', 'ui_main', 'phone_icon_shenjianglu_normal', 74, 74],
  ['formation', '布阵', 'ui_main', 'icon_buzhen_normal', 74, 74],
  ['equipment', '神兵', 'ui_main', 'icon_zhuangbei_normal', 74, 74],
  ['growth', '星灵科技', 'ui_main', 'icon_xingling_normal', 74, 74],
  ['artifact-gem', '神器符石', 'ui_main', 'icon_ronglian_normal', 60, 60],
  ['p7-pve-towers', '通天降魔', 'ui_skytower', 'button_fengmo_normal', 91, 91],
  ['adventure', '历练奇遇', 'ui_convoy', 'button_kaishi_normal', 98, 98],
  ['arena', '神将榜', 'ui_main', 'icon_fengshenbang_normal', 74, 74],
  ['pvp', '实时对决', 'ui_duel', 'icon_jcds2', 57, 57],
  ['social', '仙缘礼册', 'ui_main', 'icon_fuliqiandao_normal', 74, 74],
].map(([id, name, bundle, texture, w, h]) => ({
  id,
  group: 'gameplay',
  name,
  bundle,
  texture,
  srcRel: `textures/${bundle}/${texture}.png`,
  publishRel: `gameplay/${id}.webp`,
  targetSize: [w, h],
}));

const SPIRIT_NAMES = ['虬龙', '蛟龙', '角龙', '蟠龙', '应龙', '黑龙', '白龙', '红龙', '青龙', '黄龙'];
const SPIRITS = SPIRIT_NAMES.map((name, index) => ({
  id: `spirit_${index + 1}`,
  group: 'spirits',
  name,
  bundle: 'ui_spiriticon',
  texture: `icon_long${index + 1}`,
  srcRel: `textures/ui_spiriticon/icon_long${index + 1}.png`,
  publishRel: `spirits/spirit_${index + 1}.webp`,
  targetSize: [173, 215],
}));

const FORMATION_NAMES = ['天覆阵', '鸟翔阵', '地载阵', '蛇蟠阵', '风扬阵', '龙飞阵', '虎翼阵', '云垂阵'];
const FORMATIONS = FORMATION_NAMES.map((name, index) => ({
  id: `formation_${index + 1}`,
  group: 'formations',
  name,
  bundle: 'ui_formation',
  texture: `icon_zhenxing${index + 1}`,
  srcRel: `textures/ui_formation/icon_zhenxing${index + 1}.png`,
  publishRel: `formations/formation_${index + 1}.webp`,
  targetSize: [48, 48],
}));

const AVATARS = [
  { id: 'icon_2000', name: '英雄（默认女性头像）', texture: 'face2000', srcRel: 'textures/face2000/face2000.png', publishRel: 'icons/icon_2000.webp' },
  { id: 'icon_2002', name: '英雄（默认男性头像）', texture: 'face2002', srcRel: 'textures/face2002/face2002.png', publishRel: 'icons/icon_2002.webp' },
].map((item) => ({ ...item, group: 'avatars', bundle: 'face2000/face2002', targetSize: [96, 96] }));

const ICONS = [...GAMEPLAY, ...SPIRITS, ...FORMATIONS, ...AVATARS];

const GROUP_STYLE = {
  gameplay:
    '现代新国风手游玩法入口徽章图标：保留原版图标主体造型与核心辨识度，升级为精致鎏金金属、温润玉石与克制灵光质感，边缘锐利、光影立体、细节考究',
  spirits:
    '现代新国风仙侠灵兽图鉴头像：保留原版神兽的头部与身形轮廓、角须鳞片造型和主色调，升级为高精度国风厚涂插画，强化鳞片/鬃毛层次、玉石光泽与飘渺云气，神圣威严',
  formations:
    '现代新国风阵型徽章图标：保留原版阵型的符号结构与构图识别点，强化鎏金边框、玉质底纹与清晰符号对比，小尺寸下仍清晰可辨，古朴庄重',
  avatars:
    '现代新国风英雄头像徽章：保留原版人物的脸型、发髻头饰与服饰配色特征，升级为精致国风半厚涂头像，柔和轮廓光与干净底缘，英气精神',
};

const GROUP_LABEL = {
  gameplay: '玩法入口图标',
  spirits: '灵兽图标',
  formations: '阵型图标',
  avatars: '头像图标',
};

function parseArgs() {
  const argv = process.argv.slice(2);
  const opts = { all: false, dryRun: false, only: null, group: null, refreshPrompts: false, forceRaw: false, matteOnly: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--all') opts.all = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--refresh-prompts') opts.refreshPrompts = true;
    else if (a === '--force-raw') opts.forceRaw = true;
    else if (a === '--matte-only') opts.matteOnly = true;
    else if (a === '--only') opts.only = (argv[++i] || '').split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--group') opts.group = argv[++i] || null;
  }
  return opts;
}

function sha256File(filePath) {
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function fnv1aHash(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function buildDraftPrompt(item) {
  return [
    `将参考图中的原版《将神》${GROUP_LABEL[item.group]}「${item.name}」高清重绘升级为现代顶级国风奇幻手游图标。`,
    `风格与材质：${GROUP_STYLE[item.group]}。`,
    `严格保留参考图的主体造型、轮廓比例、朝向角度与核心配色方案，禁止改变主体语义、禁止增删无关物体或拼贴杂项。`,
    `画面要求：主体居中完整、四周留有干净余量，纯黑简洁背景（便于后续抠透明底），超高精度手绘半厚涂质感，锐利边缘与层次光影；去除原图中任何烘焙中文文字、数字、标签、水印、边框或相框，文字区域按主体结构自然补全，不得残留文字残影。`,
  ].join('\n');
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
      clientInfo: { name: 'p95-ui-icon-pruner', version: '1.0.0' },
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
  form.append('image', new Blob([bytes], { type: 'image/png' }), filename);
  form.append('overwrite', 'true');
  const res = await fetch(`${COMFY_URL}/upload/image`, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`ComfyUI upload failed: ${res.status} ${await res.text()}`);
  return (await res.json()).name;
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
  const uploadedName = await uploadImageToComfy(item.srcPath, `p95_ui_ref_${item.id}.png`);
  const seed = 950000 + (fnv1aHash(item.id) % 100000);
  const workflow = buildKrea2IconWorkflow({
    uploadedImageName: uploadedName,
    positivePrompt,
    seed,
    prefix: `P95UI_${item.group}_${item.id}`,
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
    if (entry.status?.status_str === 'error') throw new Error(`ComfyUI execution error for ${item.id}`);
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
  throw new Error(`ComfyUI timeout for ${item.id}`);
}

function exportExactSizeWebp(rawPngPath, targetW, targetH, stagedWebpPath) {
  const out = execFileSync('python', [MATTE_SCRIPT, rawPngPath, String(targetW), String(targetH), stagedWebpPath], {
    encoding: 'utf8',
    windowsHide: true,
  });
  return JSON.parse(out.trim());
}

function loadManifest() {
  const file = path.join(ART_ROOT, 'manifest.json');
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  return {
    schema: 'p9.5-ui-icons.v1',
    coordinate: '原版解包 PNG → promptOptimizer MCP image2image-general-optimize → ComfyUI 127.0.0.1:8188 Krea2 Turbo Ref-Edit → 原尺寸 RGBA WebP',
    icons: {},
  };
}

async function main() {
  const opts = parseArgs();
  const selected = ICONS.filter((item) => {
    if (opts.group && item.group !== opts.group) return false;
    if (opts.only && !opts.only.includes(item.id)) return false;
    return true;
  });
  console.log(`[P9.5-UI] selected ${selected.length}/${ICONS.length} icons`);
  for (const item of selected) {
    const srcPath = path.join(RAW_ROOT, item.srcRel);
    const exists = fs.existsSync(srcPath);
    console.log(`  - ${item.group}/${item.id} ${item.name} <- ${item.srcRel} (${item.targetSize.join('x')})${exists ? '' : ' [MISSING SOURCE]'}`);
  }
  if (opts.dryRun) return;
  const missing = selected.filter((item) => !fs.existsSync(path.join(RAW_ROOT, item.srcRel)));
  if (missing.length > 0) throw new Error(`missing originals: ${missing.map((m) => m.id).join(', ')}`);

  try {
    const pr = await prunePromptOptimizerRunsIfNeeded(20);
    console.log(`[P9.5-UI] PO prune: total=${pr.total}, pruned=${pr.pruned}`);
  } catch (err) {
    console.warn(`[P9.5-UI] PO prune warning: ${err.message}`);
  }

  const bridge = createPromptOptimizerMcpBridge();
  const manifest = loadManifest();
  let poCallsSincePrune = 0;

  try {
    for (let idx = 0; idx < selected.length; idx += 1) {
      const item = selected[idx];
      const srcPath = path.join(RAW_ROOT, item.srcRel);
      item.srcPath = srcPath;
      const groupDir = path.join(ART_ROOT, item.group);
      const rawDir = path.join(groupDir, 'raw');
      const stagedDir = path.join(groupDir, 'staged');
      const promptsCachePath = path.join(groupDir, 'prompts_cache.json');
      const progressPath = path.join(groupDir, 'progress.json');
      fs.mkdirSync(rawDir, { recursive: true });
      fs.mkdirSync(stagedDir, { recursive: true });
      const promptsCache = fs.existsSync(promptsCachePath) ? JSON.parse(fs.readFileSync(promptsCachePath, 'utf8')) : {};
      const progress = fs.existsSync(progressPath) ? JSON.parse(fs.readFileSync(progressPath, 'utf8')) : { group: item.group, items: {} };

      const rawPath = path.join(rawDir, `${item.id}.png`);
      const stagedPath = path.join(stagedDir, `${item.id}.webp`);
      const publishPath = path.join(PUBLIC_UI_ROOT, item.publishRel);
      const t0 = Date.now();
      const sourceSha = sha256File(srcPath);

      if (opts.matteOnly) {
        try {
          if (!fs.existsSync(rawPath)) throw new Error('raw image missing');
          const staged = exportExactSizeWebp(rawPath, item.targetSize[0], item.targetSize[1], stagedPath);
          fs.mkdirSync(path.dirname(publishPath), { recursive: true });
          fs.copyFileSync(stagedPath, publishPath);
          const outSha = sha256File(publishPath);
          const prev = manifest.icons[item.id];
          if (prev) {
            prev.output = {
              ...prev.output,
              width: staged.width,
              height: staged.height,
              bytes: staged.bytes,
              fgRatio: staged.fgRatio,
              sha256: outSha,
            };
            manifest.updatedAt = new Date().toISOString();
            fs.writeFileSync(path.join(ART_ROOT, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
          }
          progress.items[item.id] = { ...(progress.items[item.id] ?? {}), status: 'ok', staged, outputSha: outSha, rematted: true };
          fs.writeFileSync(progressPath, JSON.stringify(progress, null, 2), 'utf8');
          console.log(`[P9.5-UI matte ${idx + 1}/${selected.length}] ${item.group}/${item.id} -> ${staged.width}x${staged.height} ${staged.bytes}B fg=${staged.fgRatio}`);
        } catch (e) {
          console.error(`[P9.5-UI matte ${idx + 1}/${selected.length}] FAIL ${item.id}: ${e instanceof Error ? e.message : String(e)}`);
        }
        continue;
      }

      try {
        // 1) promptOptimizer MCP（图生图提示词优化）
        let cached = opts.refreshPrompts ? undefined : promptsCache[item.id];
        if (!cached?.optimized) {
          if (poCallsSincePrune >= 60) {
            try { await prunePromptOptimizerRunsIfNeeded(20); } catch {}
            poCallsSincePrune = 0;
          }
          const draft = buildDraftPrompt(item);
          let optimizedText = '';
          let lastErr = '';
          for (let attempt = 1; attempt <= 2; attempt += 1) {
            try {
              const opt = await bridge.optimizeTextToImagePrompt({
                promptType: 'image2image',
                draft,
                saveToHistory: false,
              });
              poCallsSincePrune += 1;
              // prompt-optimizer-mcp bridge 返回 { optimized, model, modelKey, runId, template }
              optimizedText = opt?.optimized || opt?.optimizedPrompt || opt?.prompt || '';
              cached = {
                name: item.name,
                draft,
                optimized: optimizedText || draft,
                templateId: typeof opt?.template === 'string' ? opt.template : opt?.template?.id || TEMPLATE_ID,
                modelName: opt?.model || opt?.modelName || '',
                modelKey: opt?.modelKey || '',
                runId: opt?.runId || '',
                fallbackDraft: !optimizedText,
                poError: optimizedText ? undefined : lastErr,
              };
              if (optimizedText) break;
            } catch (poErr) {
              lastErr = poErr instanceof Error ? poErr.message : String(poErr);
              if (lastErr.includes('RUN_STORE_FULL')) {
                try { await prunePromptOptimizerRunsIfNeeded(15); } catch {}
              }
              await new Promise((r) => setTimeout(r, 1500));
            }
          }
          if (!cached) {
            cached = { name: item.name, draft, optimized: draft, templateId: TEMPLATE_ID, fallbackDraft: true, poError: lastErr };
          }
          promptsCache[item.id] = cached;
          fs.writeFileSync(promptsCachePath, JSON.stringify(promptsCache, null, 2), 'utf8');
        }

        // 2) ComfyUI img2img（原图作结构参考）
        let comfy = null;
        const reuseRaw = !opts.forceRaw && fs.existsSync(rawPath) && fs.statSync(rawPath).size > 10_000;
        if (!reuseRaw) {
          let lastErr = null;
          for (let attempt = 1; attempt <= 2; attempt += 1) {
            try {
              comfy = await runComfyImg2Img(item, cached.optimized, rawPath);
              lastErr = null;
              break;
            } catch (e) {
              lastErr = e;
              await new Promise((r) => setTimeout(r, 2000));
            }
          }
          if (lastErr) throw lastErr;
        } else {
          comfy = { cached: true, promptId: 'cached', seed: 950000 + (fnv1aHash(item.id) % 100000) };
        }

        // 3) 透明底 + 原尺寸 RGBA WebP
        const staged = exportExactSizeWebp(rawPath, item.targetSize[0], item.targetSize[1], stagedPath);
        fs.mkdirSync(path.dirname(publishPath), { recursive: true });
        fs.copyFileSync(stagedPath, publishPath);
        const outSha = sha256File(publishPath);
        const elapsed = Number(((Date.now() - t0) / 1000).toFixed(1));

        manifest.icons[item.id] = {
          id: item.id,
          group: item.group,
          name: item.name,
          source: {
            bundle: item.bundle,
            texture: item.texture,
            file: item.srcRel,
            size: item.targetSize,
            sha256: sourceSha,
          },
          po: {
            templateId: cached.templateId || TEMPLATE_ID,
            runId: cached.runId || '',
            modelName: cached.modelName || '',
            draft: cached.draft,
            optimizedPrompt: cached.optimized,
            fallbackDraft: Boolean(cached.fallbackDraft),
          },
          comfy: {
            endpoint: COMFY_URL,
            workflow: 'krea2-turbo-ref-edit (Krea2 Turbo + Qwen3VL + Qwen Image VAE, 768x768, denoise=1, ref image1)',
            promptId: comfy.promptId,
            seed: comfy.seed,
          },
          output: {
            file: item.publishRel,
            published: `apps/client/public/assets/ui/${item.publishRel}`,
            staged: `art/p9_ui_icons/${item.group}/staged/${item.id}.webp`,
            width: staged.width,
            height: staged.height,
            bytes: staged.bytes,
            fgRatio: staged.fgRatio,
            sha256: outSha,
          },
          review: { status: manifest.icons[item.id]?.review?.status || 'pending' },
        };
        manifest.updatedAt = new Date().toISOString();
        fs.writeFileSync(path.join(ART_ROOT, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
        progress.items[item.id] = { status: 'ok', elapsedSec: elapsed, staged, outputSha: outSha };
        fs.writeFileSync(progressPath, JSON.stringify(progress, null, 2), 'utf8');
        console.log(`[P9.5-UI ${idx + 1}/${selected.length}] OK ${item.group}/${item.id} (${item.name}) -> ${staged.width}x${staged.height} ${staged.bytes}B fg=${staged.fgRatio} in ${elapsed}s`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        progress.items[item.id] = { status: 'failed', error: msg };
        fs.writeFileSync(progressPath, JSON.stringify(progress, null, 2), 'utf8');
        console.error(`[P9.5-UI ${idx + 1}/${selected.length}] FAIL ${item.group}/${item.id} (${item.name}): ${msg}`);
      }
    }
  } finally {
    await bridge.close().catch(() => {});
  }
  console.log('[P9.5-UI] done. manifest: ' + path.join(ART_ROOT, 'manifest.json'));
}

main().catch((err) => {
  console.error('[P9.5-UI] Fatal:', err);
  process.exitCode = 1;
});
