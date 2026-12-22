import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';

const RAW_ROOT = 'E:\\google\\workspace\\js\\raw_assets\\original_motion_fx\\textures';
const ART_ROOT = 'E:\\google\\workspace\\js\\js-next\\art\\p9_ui_icons';
const OUT_ROOT = 'E:\\google\\workspace\\js\\js-next\\apps\\client\\public\\assets\\ui\\gameplay';
const COMFY_URL = 'http://127.0.0.1:8188';
const PO_MCP_BIN = 'C:\\Users\\Administrator\\AppData\\Local\\npm-cache\\_npx\\1072a55b45cbfcb2\\node_modules\\@prompt-optimizer\\mcp-server\\bin\\prompt-optimizer-product-mcp.cjs';
const MANIFEST_PATH = path.join(ART_ROOT, 'manifest.json');
const POSTPROCESS_PY = path.join(ART_ROOT, 'postprocess_icon.py');

const ICONS = [
  // 3 Pilots first
  {
    id: 'p7-pve-towers',
    label: '通天降魔',
    group: 'pve',
    tone: 'teal-jade',
    bundle: 'ui_skytower',
    texture: 'button_fengmo_normal',
    seed: 90101,
    direction: '保留原图圆形封魔剑盾徽章的主体轮廓与剑盾构图，升级为现代高质感国风仙侠手游图标：青金翠玉镶嵌鎏金浮雕剑盾、锐利金属倒角高光、微弱青色灵韵光晕；严格去除原图底部所有烘焙汉字、文字与水印；居中孤立在纯白无纹理背景上，轮廓清晰完整，缩小至40px仍一目了然。',
  },
  {
    id: 'arena',
    label: '神将榜',
    group: 'pvp',
    tone: 'crimson-gold',
    bundle: 'ui_main',
    texture: 'icon_fengshenbang_normal',
    seed: 90102,
    direction: '保留原图封神榜金色卷轴与荣耀徽章的主体轮廓和构图，升级为现代高质感国风仙侠手游图标：朱砂红绸与紫金鎏金浮雕卷轴、精致金属高光、庄重竞技气息；严格去除原图底部所有烘焙汉字、文字与水印；居中孤立在纯白无纹理背景上，轮廓清晰完整，缩小至40px仍一目了然。',
  },
  {
    id: 'growth',
    label: '星灵科技',
    group: 'pve',
    tone: 'teal-jade',
    bundle: 'ui_main',
    texture: 'icon_xingling_normal',
    seed: 90103,
    direction: '保留原图星灵圆徽与星芒核心的主体轮廓和构图，升级为现代高质感国风仙侠手游图标：青金翠玉星轨罗盘与璀璨星晶核心、清晰金属描边与层次光影；严格去除原图底部所有烘焙汉字、文字与水印；居中孤立在纯白无纹理背景上，轮廓清晰完整，缩小至40px仍一目了然。',
  },
  // Remaining 9 icons
  {
    id: 'adventure',
    label: '历练奇遇',
    group: 'pve',
    tone: 'teal-jade',
    bundle: 'ui_maze',
    texture: 'button_touzi1_normal',
    seed: 90104,
    direction: '保留原图立体奇遇灵骰的主体轮廓与3/4视角构图，升级为现代高质感国风仙侠手游图标：白玉鎏金雕花灵骰配青金翠玉光韵、精致倒角高光与神秘探索感；严格去除原图所有烘焙汉字、文字与水印；居中孤立在纯白无纹理背景上，轮廓清晰完整，缩小至40px仍一目了然。',
  },
  {
    id: 'artifact-gem',
    label: '神器符石',
    group: 'pve',
    tone: 'teal-jade',
    bundle: 'ui_main',
    texture: 'icon_ronglian_normal',
    seed: 90105,
    direction: '保留原图炼宝熔炉与灵石的主体轮廓和构图，升级为现代高质感国风仙侠手游图标：青铜鎏金八卦炼宝炉配翠玉晶石流光、细腻材质层次与金属光泽；严格去除原图底部所有烘焙汉字、文字与水印；居中孤立在纯白无纹理背景上，轮廓清晰完整，缩小至40px仍一目了然。',
  },
  {
    id: 'pvp',
    label: '实时对决',
    group: 'pvp',
    tone: 'crimson-gold',
    bundle: 'ui_duel',
    texture: 'icon_jcds2',
    seed: 90106,
    direction: '保留原图双刃交锋对决徽章的主体轮廓和构图，升级为现代高质感国风仙侠手游图标：紫金与朱砂双剑交叉配锋利寒光、炽烈竞技金属质感与清晰轮廓；严格去除原图所有烘焙汉字、文字与水印；居中孤立在纯白无纹理背景上，轮廓清晰完整，缩小至40px仍一目了然。',
  },
  {
    id: 'social',
    label: '仙缘礼册',
    group: 'social',
    tone: 'warm-gold',
    bundle: 'ui_main',
    texture: 'icon_fuliqiandao_normal',
    seed: 90107,
    direction: '保留原图仙缘礼盒/福利宝匣的主体轮廓和构图，升级为现代高质感国风仙侠手游图标：暖金玉白雕花祥云礼匣配朱红丝带、温润玉石与鎏金高光；严格去除原图底部所有烘焙汉字、文字与水印；居中孤立在纯白无纹理背景上，轮廓清晰完整，缩小至40px仍一目了然。',
  },
  {
    id: 'heroes',
    label: '武将',
    group: 'bottom-nav',
    tone: 'warm-gold',
    bundle: 'ui_main',
    texture: 'phone_icon_shenjianglu_normal',
    seed: 90108,
    direction: '保留原图神将录战盔/名将徽章的主体轮廓和构图，升级为现代高质感国风仙侠手游图标：鎏金玄铁战盔与朱红缨穗、精致金属浮雕与锐利轮廓；严格去除原图底部所有烘焙汉字、文字与水印；居中孤立在纯白无纹理背景上，轮廓清晰完整，缩小至40px仍一目了然。',
  },
  {
    id: 'formation',
    label: '布阵',
    group: 'bottom-nav',
    tone: 'teal-jade',
    bundle: 'ui_main',
    texture: 'icon_buzhen_normal',
    seed: 90109,
    direction: '保留原图布阵令旗与八卦阵盘的主体轮廓和构图，升级为现代高质感国风仙侠手游图标：青金玉石阵盘配鎏金军旗棋子、立体层次与清晰几何轮廓；严格去除原图底部所有烘焙汉字、文字与水印；居中孤立在纯白无纹理背景上，轮廓清晰完整，缩小至40px仍一目了然。',
  },
  {
    id: 'equipment',
    label: '神兵',
    group: 'bottom-nav',
    tone: 'warm-gold',
    bundle: 'ui_main',
    texture: 'icon_zhuangbei_normal',
    seed: 90110,
    direction: '保留原图神兵宝甲/长剑护盾的主体轮廓和构图，升级为现代高质感国风仙侠手游图标：寒铁鎏金神兵战甲与利刃、细腻金属拉丝与锐利倒角高光；严格去除原图底部所有烘焙汉字、文字与水印；居中孤立在纯白无纹理背景上，轮廓清晰完整，缩小至40px仍一目了然。',
  },
  {
    id: 'recruit',
    label: '聚贤',
    group: 'bottom-nav',
    tone: 'warm-gold',
    bundle: 'ui_main',
    texture: 'icon_zhaomu_normal',
    seed: 90111,
    direction: '保留原图聚贤招募令/招贤宝灯的主体轮廓和构图，升级为现代高质感国风仙侠手游图标：暖金雕花招贤令牌与祥云流光、华贵玉石与鎏金细节；严格去除原图底部所有烘焙汉字、文字与水印；居中孤立在纯白无纹理背景上，轮廓清晰完整，缩小至40px仍一目了然。',
  },
  {
    id: 'campaign',
    label: '征战',
    group: 'bottom-nav',
    tone: 'crimson-gold',
    bundle: 'ui_main',
    texture: 'icon_zhengzhan_normal',
    seed: 90112,
    direction: '保留原图征战交锋战剑/战旗的主体轮廓和构图，升级为现代高质感国风仙侠手游图标：耀眼鎏金双剑与朱红战旗、霸气主按钮徽章质感与清晰边缘高光；严格去除原图底部所有烘焙汉字、文字与水印；居中孤立在纯白无纹理背景上，轮廓清晰完整，缩小至40px仍一目了然。',
  },
];

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

class McpClient {
  constructor(binPath) {
    this.child = spawn(process.execPath, [binPath], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = '';
    this.child.stdout.on('data', (chunk) => {
      this.buffer += chunk.toString('utf8');
      let idx;
      while ((idx = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.id && this.pending.has(msg.id)) {
            const { resolve, reject } = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            if (msg.error) reject(new Error(JSON.stringify(msg.error)));
            else resolve(msg.result);
          }
        } catch {
          // ignore non-json noise
        }
      }
    });
  }

  request(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP timeout for ${method}`));
      }, 90000);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  notify(method, params = {}) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  async callTool(name, args = {}) {
    const res = await this.request('tools/call', { name, arguments: args });
    if (res.isError) {
      throw new Error(`Tool ${name} error: ${JSON.stringify(res.content)}`);
    }
    const text = (res.content || []).find((c) => c.type === 'text')?.text || '{}';
    return JSON.parse(text);
  }

  close() {
    try { this.child.kill(); } catch {}
  }
}

async function uploadToComfy(filePath, remoteName) {
  const bytes = fs.readFileSync(filePath);
  const form = new FormData();
  form.append('image', new Blob([bytes], { type: 'image/png' }), remoteName);
  form.append('overwrite', 'true');
  const res = await fetch(`${COMFY_URL}/upload/image`, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`ComfyUI upload failed: ${res.status} ${await res.text()}`);
  return await res.json();
}

async function runComfyImg2Img(remoteImageName, promptText, seed, id) {
  const workflow = {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'krea2_turbo_fp8_scaled.safetensors', weight_dtype: 'default' } },
    '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen3vl_4b_fp8_scaled.safetensors', type: 'krea2', device: 'default' } },
    '3': { class_type: 'VAELoader', inputs: { vae_name: 'qwen_image_vae.safetensors' } },
    '11': { class_type: 'LoadImage', inputs: { image: remoteImageName } },
    '4': {
      class_type: 'TextEncodeQwenImageEditPlus',
      inputs: {
        clip: ['2', 0],
        vae: ['3', 0],
        image1: ['11', 0],
        prompt: `${promptText}\n\nHard constraints: Centered single game icon emblem on a flat solid pure white (#FFFFFF) background with clean outer silhouette. Strictly NO text, NO Chinese characters, NO letters, NO numbers, NO watermark.`,
      },
    },
    '10': { class_type: 'CLIPTextEncode', inputs: { text: 'text, chinese characters, watermark, letters, blurry, messy background, frame border, low quality', clip: ['2', 0] } },
    '5': { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['10', 0] } },
    '6': { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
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
    '8': { class_type: 'VAEDecode', inputs: { samples: ['7', 0], vae: ['3', 0] } },
    '9': { class_type: 'SaveImage', inputs: { filename_prefix: `p9_icon_${id}`, images: ['8', 0] } },
  };

  const res = await fetch(`${COMFY_URL}/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow }),
  });
  if (!res.ok) throw new Error(`ComfyUI /prompt failed: ${res.status} ${await res.text()}`);
  const { prompt_id } = await res.json();

  // Poll history
  const deadline = Date.now() + 240_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1500));
    const hRes = await fetch(`${COMFY_URL}/history/${prompt_id}`);
    if (!hRes.ok) continue;
    const hJson = await hRes.json();
    const item = hJson[prompt_id];
    if (!item) continue;
    if (item.status?.status_str === 'error') {
      throw new Error(`ComfyUI error for ${id}: ${JSON.stringify(item.status)}`);
    }
    const imgs = item.outputs?.['9']?.images;
    if (imgs && imgs.length > 0) {
      const imgInfo = imgs[0];
      const viewUrl = `${COMFY_URL}/view?filename=${encodeURIComponent(imgInfo.filename)}&subfolder=${encodeURIComponent(imgInfo.subfolder || '')}&type=${encodeURIComponent(imgInfo.type || 'output')}`;
      const imgRes = await fetch(viewUrl);
      if (!imgRes.ok) throw new Error(`ComfyUI /view failed: ${imgRes.status}`);
      const buf = Buffer.from(await imgRes.arrayBuffer());
      const outPath = path.join(ART_ROOT, 'comfy', `${id}_comfy.png`);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, buf);
      return { promptId: prompt_id, comfyFile: outPath, comfyFilename: imgInfo.filename };
    }
  }
  throw new Error(`ComfyUI timed out for ${id} (${prompt_id})`);
}

async function main() {
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const onlySet = onlyArg ? new Set(onlyArg.slice('--only='.length).split(',').filter(Boolean)) : null;
  const targets = onlySet ? ICONS.filter((x) => onlySet.has(x.id)) : ICONS;

  fs.mkdirSync(path.join(ART_ROOT, 'source'), { recursive: true });
  fs.mkdirSync(path.join(ART_ROOT, 'comfy'), { recursive: true });
  fs.mkdirSync(path.join(ART_ROOT, 'preview'), { recursive: true });
  fs.mkdirSync(OUT_ROOT, { recursive: true });

  let manifest = { pipeline: 'original_png -> promptOptimizer_mcp(image2image-general-optimize) -> comfyui(krea2-turbo-ref-edit) -> pillow_rgba_256_webp', updatedAt: new Date().toISOString(), icons: {} };
  if (fs.existsSync(MANIFEST_PATH)) {
    try { manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')); } catch {}
  }

  const mcp = new McpClient(PO_MCP_BIN);
  let connectionId = null;
  try {
    await mcp.request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'p9-icon-pipeline', version: '1.0' } });
    mcp.notify('notifications/initialized');

    const openRes = await mcp.callTool('po_sources_open', { access: 'write' });
    connectionId = openRes.connectionId;
    console.log(`[PO] Opened source connectionId=${connectionId}`);

    const modelsRes = await mcp.callTool('po_query', { connectionId, domain: 'models', operation: 'getEnabledModels', arguments: [] });
    let revision = modelsRes.revision;
    const enabledModels = Array.isArray(modelsRes.result) ? modelsRes.result : [];
    const pickedModel = enabledModels[0];
    if (!pickedModel) throw new Error(`No enabled models in Prompt Optimizer: ${JSON.stringify(modelsRes)}`);
    const modelKey = pickedModel.id || pickedModel.key;
    const modelName = pickedModel.modelId || pickedModel.name || modelKey;
    console.log(`[PO] Using live modelKey=${modelKey} (${modelName}), revision=${revision}`);

    const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');

    for (let i = 0; i < targets.length; i++) {
      const icon = targets[i];
      console.log(`\n=== [${i + 1}/${targets.length}] Processing ${icon.id} (${icon.label}) ===`);
      const srcPath = path.join(RAW_ROOT, icon.bundle, `${icon.texture}.png`);
      if (!fs.existsSync(srcPath)) throw new Error(`Missing source PNG: ${srcPath}`);
      const srcCopy = path.join(ART_ROOT, 'source', `${icon.id}.png`);
      fs.copyFileSync(srcPath, srcCopy);
      const srcSha = sha256File(srcPath);
      const srcB64 = fs.readFileSync(srcPath).toString('base64');

      // Step 2: Prompt Optimizer MCP (image2image-general-optimize)
      const requestKey = `p9-icon-${icon.id}-${dateTag}-${Date.now()}`;
      const startRes = await mcp.callTool('po_runs_start', {
        connectionId,
        requestKey,
        expectedRevision: revision,
        input: {
          kind: 'optimize',
          request: {
            templateId: 'image2image-general-optimize',
            targetPrompt: icon.direction,
            optimizationMode: 'user',
            modelKey,
            inputImages: [{ b64: srcB64, mimeType: 'image/png' }],
          },
        },
      });
      if (startRes.revision) revision = startRes.revision;
      const runId = startRes.runId || startRes.run?.runId || startRes.id;
      console.log(`[PO] Started runId=${runId}`);

      let optimizedPrompt = null;
      const poDeadline = Date.now() + 90_000;
      while (Date.now() < poDeadline) {
        await new Promise((r) => setTimeout(r, 1500));
        const runRes = await mcp.callTool('po_runs_get', { connectionId, runId });
        if (runRes.revision) revision = runRes.revision;
        const runObj = runRes.run || runRes;
        const status = runObj.status;
        if (status === 'succeeded') {
          optimizedPrompt =
            runObj.output?.optimizedPrompt ||
            runObj.output?.result ||
            runObj.output?.text ||
            runObj.result?.optimizedPrompt ||
            runObj.result?.text ||
            (typeof runObj.result === 'string' ? runObj.result : null) ||
            (typeof runObj.output === 'string' ? runObj.output : JSON.stringify(runObj.output || runObj.result));
          break;
        }
        if (status === 'failed' || status === 'cancelled' || status === 'interrupted') {
          throw new Error(`PO run failed for ${icon.id}: ${JSON.stringify(runObj)}`);
        }
      }
      if (!optimizedPrompt) throw new Error(`PO run timed out for ${icon.id}`);
      console.log(`[PO] Succeeded (${optimizedPrompt.length} chars): ${optimizedPrompt.slice(0, 120).replace(/\n/g, ' ')}...`);

      // Step 3: ComfyUI img2img
      const remoteName = `p9_src_${icon.id}.png`;
      await uploadToComfy(srcPath, remoteName);
      const comfy = await runComfyImg2Img(remoteName, optimizedPrompt, icon.seed, icon.id);
      console.log(`[ComfyUI] Done promptId=${comfy.promptId} -> ${comfy.comfyFile}`);

      // Step 4: Post-process to 256x256 RGBA WebP
      const outWebp = path.join(OUT_ROOT, `${icon.id}.webp`);
      const previewPng = path.join(ART_ROOT, 'preview', `${icon.id}_256.png`);
      const pyOut = execFileSync('python', [POSTPROCESS_PY, comfy.comfyFile, outWebp, previewPng], { encoding: 'utf8' }).trim();
      const postInfo = JSON.parse(pyOut.split('\n').pop());
      console.log(`[PostProcess] WebP=${outWebp} (${postInfo.bytes} B, coverage=${postInfo.coverage})`);

      // Step 5: Record full lineage in manifest.json
      manifest.updatedAt = new Date().toISOString();
      manifest.icons[icon.id] = {
        id: icon.id,
        label: icon.label,
        group: icon.group,
        tone: icon.tone,
        source: {
          bundle: icon.bundle,
          texture: icon.texture,
          path: srcPath,
          sha256: srcSha,
        },
        po: {
          runId,
          requestKey,
          templateId: 'image2image-general-optimize',
          modelKey,
          modelName,
          targetPrompt: icon.direction,
          optimizedPrompt,
        },
        comfy: {
          endpoint: COMFY_URL,
          workflow: 'krea2-turbo-ref-edit-1024x1024',
          model: 'krea2_turbo_fp8_scaled.safetensors',
          promptId: comfy.promptId,
          seed: icon.seed,
          rawOutputFile: comfy.comfyFile,
        },
        output: {
          file: `apps/client/public/assets/ui/gameplay/${icon.id}.webp`,
          previewPng,
          size: postInfo.size,
          bytes: postInfo.bytes,
          coverage: postInfo.coverage,
          sha256: postInfo.sha256,
        },
        review: {
          status: 'generated',
          updatedAt: new Date().toISOString(),
        },
      };
      fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
    }

    if (connectionId) {
      await mcp.callTool('po_sources_close', { connectionId }).catch(() => {});
    }
    console.log('\nALL REQUESTED ICONS COMPLETED SUCCESSFULLY!');
  } finally {
    mcp.close();
  }
}

main().catch((err) => {
  console.error('PIPELINE ERROR:', err);
  process.exit(1);
});
