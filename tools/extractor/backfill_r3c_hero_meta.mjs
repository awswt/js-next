// R3-C 武将图鉴补全脚本：为 421 武将中后 27 位补齐定妆设计卡（配置数据，不是美术资产），
// 并同步派生产物：client 设计卡索引、音频画像表、VFX 画像表、已落盘立绘集合。
// 不生成/不修改任何美术文件。重复执行幂等。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const SEED = path.join(ROOT, 'data/tables/seed');
const CLIENT = path.join(ROOT, 'apps/client/src');
const BASE_COUNT = 394; // 已落盘立绘/音频/VFX 的 394 将（Stage-5 同名去重后）

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const writeJson = (p, v) => fs.writeFileSync(p, `${JSON.stringify(v, null, 2)}\n`, 'utf8');

const heroes = readJson(path.join(SEED, 'heroes.json'));
const skills = readJson(path.join(SEED, 'skills.json'));
const skillNameById = new Map(skills.map((s) => [s.id, s.name]));
const cardsPath = path.join(SEED, 'hero-design-cards.json');
const cards = readJson(cardsPath);
const oldCards = cards.slice(0, BASE_COUNT);
const oldCardIds = new Set(oldCards.map((c) => c.heroId));

if (heroes.length < BASE_COUNT) throw new Error(`heroes.json 少于 ${BASE_COUNT}`);
// 幂等：仅保留 394 张已落盘设计卡，再重建 27 张
cards.length = BASE_COUNT;

const byName = new Map();
for (const c of oldCards) {
  if (!byName.has(c.name)) byName.set(c.name, c);
}

const VIEW_POOL = ['SIDE_PROFILE', 'FRONT_3Q_LOW', 'HIGH_3Q', 'BACK_GLANCE', 'LOW_WIDE_DYNAMIC'];
const MOOD_POOL = ['FIERCE', 'CONFIDENT_SMILE', 'ALOOF', 'SERENE', 'WILD'];
const POSTURE_BY_CLASS = {
  WARRIOR: ['LUNGE_READY', 'ELEVATED_STEP', 'TWIST_S_CURVE'],
  GUARDIAN: ['UPRIGHT_COMMAND', 'THRONE_LEAN', 'LUNGE_READY'],
  STRATEGIST: ['FAN_HALF_COVER', 'FLOATING_SPELL', 'ARMS_CROSS_COOL'],
  ARCHER: ['ARCHED_BOW', 'LUNGE_READY', 'ELEVATED_STEP'],
  SUPPORT: ['FLOATING_SPELL', 'TWIST_S_CURVE', 'ARMS_CROSS_COOL'],
};
const QUALITY_LABEL_ZH = { BLUE: '英杰', PURPLE: '良将', GOLD: '名将', RED: '赤金', GOD: '神将' };

// 每个 (quality:weaponFamily) 组的上一张三元组，按原表顺序初始化
const lastTripleByGroup = new Map();
for (const c of oldCards) {
  lastTripleByGroup.set(`${c.quality}:${c.weaponFamily}`, [c.viewTag, c.postureTag, c.moodTag]);
}

function tripleDiff(a, b) {
  return (a[0] !== b[0] ? 1 : 0) + (a[1] !== b[1] ? 1 : 0) + (a[2] !== b[2] ? 1 : 0);
}

let maxPriority = Math.max(...oldCards.map((c) => c.productionPriority));
let seq = 0;
for (const hero of heroes.slice(BASE_COUNT)) {
  const ref = byName.get(hero.name) ?? oldCards[0];
  const q = String(hero.quality).toLowerCase();
  const f = String(hero.faction).toLowerCase();
  const shortId = hero.id.replace(/^hero_/, '');
  const genderProfile = ref.genderProfile;
  const weaponFamily = ref.weaponFamily;
  const personaPalette = ref.audioProfile.personaPalette;
  const isHigh = hero.quality === 'RED' || hero.quality === 'GOD';
  const heroClass = String(hero.heroClass).toUpperCase();
  const ultSkillName = skillNameById.get(hero.skillIds?.[1]) ?? skillNameById.get(hero.skillIds?.[0]) ?? `${hero.name}绝技`;

  // 三元组：同 (quality, weaponFamily) 组相邻差异 >= 2，且不使用 FRONTAL_SYMMETRIC
  const groupKey = `${hero.quality}:${weaponFamily}`;
  const prev = lastTripleByGroup.get(groupKey);
  const posturePool = POSTURE_BY_CLASS[heroClass] ?? POSTURE_BY_CLASS.WARRIOR;
  let chosen = null;
  outer: for (let k = 0; k < 60; k += 1) {
    const cand = [VIEW_POOL[(seq + k) % VIEW_POOL.length], posturePool[(seq + k) % posturePool.length], MOOD_POOL[(seq + Math.floor(k / 3)) % MOOD_POOL.length]];
    if (!prev || tripleDiff(prev, cand) >= 2) {
      chosen = cand;
      break outer;
    }
  }
  if (!chosen) chosen = [VIEW_POOL[0], posturePool[0], MOOD_POOL[0]];
  if (prev && tripleDiff(prev, chosen) < 2) {
    // 极端兜底：强制翻转全部三项
    chosen = [
      VIEW_POOL[(VIEW_POOL.indexOf(prev[0]) + 1) % VIEW_POOL.length],
      posturePool.find((p) => p !== prev[1]) ?? posturePool[0],
      MOOD_POOL.find((m) => m !== prev[2]) ?? MOOD_POOL[0],
    ];
  }
  lastTripleByGroup.set(groupKey, chosen);
  seq += 1;

  const card = {
    heroId: hero.id,
    name: hero.name,
    quality: hero.quality,
    genderProfile,
    weaponFamily,
    faction: hero.faction,
    productionPriority: (maxPriority += 1),
    faceId: null,
    faceMappingStatus: 'unmapped',
    referencePngs: [],
    viewTag: chosen[0],
    postureTag: chosen[1],
    moodTag: chosen[2],
    weaponHand: ref.weaponHand,
    silhouetteHook: `${hero.name}（${hero.id}）专属头冠发式 + ${weaponFamily}主兵剪影`,
    hosiery: genderProfile === 'FEMALE' ? ref.hosiery ?? `星纹缠丝长袜 · ${hero.name}` : null,
    footwear: genderProfile === 'FEMALE' ? ref.footwear ?? `鎏金细高跟 · ${hero.name}` : null,
    cutinView: isHigh
      ? ref.cutinView ?? `仰拍半身斜切，${weaponFamily}锋芒划破前景，星芒在背后展开`
      : null,
    stageCamera: ref.stageCamera ?? `正中平视机位，完整展现${hero.name}剪影气场，支持360°拖拽`,
    animationNotes: {
      idle: ref.animationNotes.idle,
      attack: ref.animationNotes.attack,
      ultimate: `绝技【${ultSkillName}】：起手聚气定帧，接${weaponFamily}流派专属爆发动作与高光收招`,
      hit: ref.animationNotes.hit,
      die: ref.animationNotes.die,
    },
    audioProfile: {
      personaPalette,
      motifId: `motif_${q}_${weaponFamily}_${shortId}`,
      cutinStingId: isHigh ? `cutin_sting_${q}_${hero.id}` : null,
      ultimateBurstId: `burst_${q}_${f}_${shortId}`,
      voiceHint: ref.audioProfile.voiceHint,
    },
  };
  cards.push(card);
}
writeJson(cardsPath, cards);

// 1) client 设计卡紧凑索引（421）
const compact = {};
for (const c of cards) {
  compact[c.heroId] = {
    genderProfile: c.genderProfile,
    weaponFamily: c.weaponFamily,
    quality: c.quality,
    faction: c.faction,
    silhouetteHook: c.silhouetteHook,
  };
}
writeJson(path.join(CLIENT, 'assets/hero-design-cards.generated.json'), compact);

// 2) 已落盘立绘集合（仅 394，绝不伪造新将立绘 URL）
writeJson(path.join(CLIENT, 'assets/hero-produced-art-ids.generated.json'), oldCards.map((c) => c.heroId));

// 3) 音频画像表：保留原有 394 行，删除旧的新将行后按派生规则追加
const audioPath = path.join(CLIENT, 'audio/hero-audio-profiles.ts');
let audioSrc = fs.readFileSync(audioPath, 'utf8').replace(/\r\n/g, '\n');
const oldHeroIds = new Set(heroes.slice(0, BASE_COUNT).map((h) => h.id));
const parsedProfiles = new Map();
for (const m of audioSrc.matchAll(/^\s*'([a-z0-9_]+)': \{ cast: '([^']+)', burst: '([^']+)', personaPalette: '([A-Z_]+)', motifId: '([^']+)', ultimateBurstId: '([^']+)', pitchScale: ([0-9.]+) \},$/gm)) {
  if (oldHeroIds.has(m[1])) {
    parsedProfiles.set(m[1], { cast: m[2], burst: m[3], personaPalette: m[4], pitchScale: m[7] });
  }
}
const oldCardsById = new Map(oldCards.map((c) => [c.heroId, c]));
const audioTemplateByKey = new Map();
for (const [hid, prof] of parsedProfiles) {
  const c = oldCardsById.get(hid);
  if (!c) continue;
  const key = `${c.weaponFamily}|${c.audioProfile.personaPalette}`;
  if (!audioTemplateByKey.has(key)) audioTemplateByKey.set(key, prof);
}
const PITCH_BY_PALETTE = { M_VALIANT: '1.0', M_HEAVY: '0.94', ARCANE: '1.02', F_VALIANT: '1.05', F_SERENE: '1.06', F_ALLURING: '1.08' };
const BURST_BY_FAMILY = { blade: 'battle.burst.blade', spear: 'battle.burst.spear', halberd: 'battle.burst.stone', bow: 'battle.burst.arrow', fan: 'battle.burst.wind', dance: 'battle.burst.petal', twin: 'battle.burst.blade', decree: 'battle.burst.wind' };
function audioTemplate(card) {
  const key = `${card.weaponFamily}|${card.audioProfile.personaPalette}`;
  const hit = audioTemplateByKey.get(key);
  if (hit) return hit;
  const family = card.weaponFamily === 'fan' ? 'battle.cast.fan' : card.weaponFamily === 'decree' ? 'battle.cast.decree' : `battle.cast.${card.weaponFamily}`;
  return {
    cast: card.audioProfile.personaPalette === 'ARCANE' ? 'battle.cast.decree' : family,
    burst: BURST_BY_FAMILY[card.weaponFamily] ?? 'battle.burst.star',
    personaPalette: card.audioProfile.personaPalette,
    pitchScale: PITCH_BY_PALETTE[card.audioProfile.personaPalette] ?? '1.0',
  };
}
// 移除既有新将条目（幂等），并重写头部注释
audioSrc = audioSrc
  .split('\n')
  .filter((line) => {
    const m = line.match(/^\s*'([a-z0-9_]+)': \{ cast: /);
    return !(m && !oldHeroIds.has(m[1]));
  })
  .join('\n');
audioSrc = audioSrc.replace(/\/\*\* \d+ 武将显式音频画像表/, `/** ${cards.length} 武将显式音频画像表`);
const newAudioLines = cards.slice(BASE_COUNT).map((c) => {
  const t = audioTemplate(c);
  return `  '${c.heroId}': { cast: '${t.cast}', burst: '${t.burst}', personaPalette: '${c.audioProfile.personaPalette}', motifId: '${c.audioProfile.motifId}', ultimateBurstId: '${c.audioProfile.ultimateBurstId}', pitchScale: ${t.pitchScale} },`;
});
const footerAnchor = '};\n\nexport const HERO_AUDIO_PROFILE_COUNT';
if (!audioSrc.includes(footerAnchor)) throw new Error('未找到 HERO_AUDIO_PROFILES 结尾锚点');
audioSrc = audioSrc.replace(footerAnchor, `${newAudioLines.join('\n')}\n};\n\nexport const HERO_AUDIO_PROFILE_COUNT`);
fs.writeFileSync(audioPath, audioSrc, 'utf8');

// 4) VFX 画像表：保留 394 条，追加 27 条并满足唯一性与相邻差异约束
const vfxPath = path.join(CLIENT, 'scenes/battle/vfx/hero-vfx-profiles.generated.json');
const vfx = readJson(vfxPath);
for (const k of Object.keys(vfx)) if (!oldHeroIds.has(k)) delete vfx[k];
const QUALITY_BUDGET = { BLUE: 12, PURPLE: 18, GOLD: 28, RED: 44, GOD: 64 };
const NORMAL_BY_FAMILY = {
  blade: ['slash_arc', 'fire_slash', 'heavy_cleave', 'cross_cleave'],
  spear: ['spear_lance', 'thunder_strike', 'slash_arc'],
  halberd: ['heavy_cleave', 'cross_cleave', 'fire_slash'],
  bow: ['arrow_bolt', 'spear_lance', 'wind_arc'],
  fan: ['wind_arc', 'thunder_strike', 'petal_arc'],
  dance: ['petal_arc', 'wind_arc', 'slash_arc'],
  twin: ['cross_cleave', 'slash_arc', 'thunder_strike'],
  decree: ['thunder_strike', 'wind_arc', 'fire_slash'],
};
const ULT_BY_FAMILY = {
  blade: ['azure_moon_sweep', 'starfall_swords', 'demonic_halberd', 'imperial_thunder'],
  spear: ['dragon_pierce', 'roar_bastion', 'thunder_aegis'],
  halberd: ['demonic_halberd', 'roar_bastion', 'thunder_aegis'],
  bow: ['phoenix_barrage', 'solar_snipe'],
  fan: ['bagua_meteors', 'chibi_inferno', 'chain_lightning'],
  dance: ['lunar_blossom', 'phoenix_barrage', 'azure_moon_sweep'],
  twin: ['chain_lightning', 'thunder_aegis', 'starfall_swords'],
  decree: ['imperial_thunder', 'bagua_meteors', 'thunder_aegis', 'chibi_inferno'],
};
const VFX_DIFF_KEYS = ['normalKind', 'ultKind', 'outerHex', 'midHex', 'hotHex', 'accentHex', 'sigilStyle', 'ultTrauma', 'cameraZoom', 'timingOffsetMs'];
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function shiftHex(hex, delta) {
  const n = parseInt(hex.slice(1), 16);
  const clamp = (v) => Math.max(0, Math.min(255, v));
  const r = clamp(((n >> 16) & 255) + delta);
  const g = clamp(((n >> 8) & 255) + delta);
  const b = clamp((n & 255) + delta);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}
const coreTuples = new Set();
const fullTuples = new Set();
for (const [hid, p] of Object.entries(vfx)) {
  coreTuples.add(JSON.stringify([p.normalKind, p.ultKind, p.outerHex, p.midHex, p.hotHex, p.sigilStyle, p.ultTrauma, p.cameraZoom]));
  fullTuples.add(JSON.stringify([p.normalKind, p.ultKind, p.outerHex, p.midHex, p.hotHex, p.accentHex, p.sigilStyle, p.ultTrauma, p.cameraZoom, p.particleBudget, p.timingOffsetMs]));
}
const lastProfileByGroup = new Map();
for (const c of cards.slice(0, BASE_COUNT)) {
  const p = vfx[c.heroId];
  if (p) lastProfileByGroup.set(`${c.quality}::${c.weaponFamily}`, p);
}
for (const c of cards.slice(BASE_COUNT)) {
  const groupKey = `${c.quality}::${c.weaponFamily}`;
  const prev = lastProfileByGroup.get(groupKey);
  if (!prev) throw new Error(`缺少同组基准 VFX 画像: ${groupKey}`);
  const h = hashStr(c.heroId);
  const normals = NORMAL_BY_FAMILY[c.weaponFamily] ?? ['slash_arc'];
  const ults = ULT_BY_FAMILY[c.weaponFamily] ?? ['starfall_swords'];
  let entry = null;
  for (let attempt = 0; attempt < 200 && !entry; attempt += 1) {
    const hh = (h + attempt * 2654435761) >>> 0;
    const cand = {
      templateId: c.heroId,
      normalKind: normals[hh % normals.length],
      ultKind: ults[(hh >>> 3) % ults.length],
      outerHex: shiftHex(prev.outerHex, 10 + (hh % 30)),
      midHex: shiftHex(prev.midHex, -18 + (hh % 36)),
      hotHex: shiftHex(prev.hotHex, -8 + (hh % 16)),
      accentHex: shiftHex(prev.accentHex, 12 + ((hh >>> 5) % 30)),
      sigilStyle: hh % 6,
      ultTrauma: Math.round((0.3 + ((hh >>> 7) % 34) / 100) * 1000) / 1000,
      cameraZoom: Math.round((0.72 + ((hh >>> 11) % 16) / 100) * 1000) / 1000,
      particleBudget: QUALITY_BUDGET[c.quality],
      timingOffsetMs: ((hh >>> 13) % 121) - 60,
      weaponFamily: c.weaponFamily,
      quality: c.quality,
    };
    const diff = VFX_DIFF_KEYS.filter((k) => prev[k] !== cand[k]).length;
    const coreKey = JSON.stringify([cand.normalKind, cand.ultKind, cand.outerHex, cand.midHex, cand.hotHex, cand.sigilStyle, cand.ultTrauma, cand.cameraZoom]);
    const fullKey = JSON.stringify([cand.normalKind, cand.ultKind, cand.outerHex, cand.midHex, cand.hotHex, cand.accentHex, cand.sigilStyle, cand.ultTrauma, cand.cameraZoom, cand.particleBudget, cand.timingOffsetMs]);
    if (diff >= 2 && !coreTuples.has(coreKey) && !fullTuples.has(fullKey)) {
      entry = cand;
      coreTuples.add(coreKey);
      fullTuples.add(fullKey);
    }
  }
  if (!entry) throw new Error(`无法为新将生成唯一 VFX 画像: ${c.heroId}`);
  vfx[c.heroId] = entry;
  lastProfileByGroup.set(groupKey, entry);
}
writeJson(vfxPath, vfx);

console.log(`design cards: ${cards.length}; produced art ids: ${oldCards.length}; audio profiles: ${parsedProfiles.size + newAudioLines.length}; vfx profiles: ${Object.keys(vfx).length}`);
