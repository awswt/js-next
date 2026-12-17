// 生成首批三渲二骨骼角色 GLB（云策 / 赵云 / 貂蝉）
// 输出：apps/client/public/assets/models/heroes/{yunce,zhaoyun,diaochan}.glb
// 用法：node scripts/build-hero-glb.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

// Node 环境没有 FileReader：给 GLTFExporter 的二进制写出补一个基于 Blob.arrayBuffer 的最小实现
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class FileReader {
    constructor() {
      this.result = null;
      this.onloadend = null;
      this.onerror = null;
    }
    readAsArrayBuffer(blob) {
      blob
        .arrayBuffer()
        .then((buffer) => {
          this.result = buffer;
          if (typeof this.onloadend === 'function') this.onloadend({ target: this });
        })
        .catch((error) => {
          if (typeof this.onerror === 'function') this.onerror(error);
        });
    }
  };
}
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../public/assets/models/heroes');
fs.mkdirSync(OUT_DIR, { recursive: true });

const std = (color, roughness = 0.85, metalness = 0.0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

function makeCharacter({ id, name, palette }) {
  const root = new THREE.Group();
  root.name = `${id}_root`;
  const bones = {};
  const addBone = (key, parent, x, y, z) => {
    const bone = new THREE.Object3D();
    bone.name = `${id}_${key}`;
    bone.position.set(x, y, z);
    parent.add(bone);
    bones[key] = bone;
    return bone;
  };
  const attach = (bone, geometry, material, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...pos);
    mesh.rotation.set(...rot);
    mesh.scale.set(...scale);
    bone.add(mesh);
    return mesh;
  };

  const hips = addBone('hips', root, 0, 0.86, 0);
  const spine = addBone('spine', hips, 0, 0.22, 0);
  const chest = addBone('chest', spine, 0, 0.2, 0);
  const head = addBone('head', chest, 0, 0.26, 0);

  // 躯干：长袍下摆 + 束腰 + 胸甲
  attach(hips, new THREE.CylinderGeometry(0.2, 0.36, 0.62, 12, 1, true), std(palette.robe), [0, -0.24, 0]);
  attach(hips, new THREE.CylinderGeometry(0.215, 0.215, 0.1, 12), std(palette.trim, 0.5, 0.4), [0, 0.04, 0]);
  attach(chest, new THREE.CylinderGeometry(0.25, 0.2, 0.48, 12), std(palette.armor, 0.55, 0.35), [0, 0.04, 0]);
  attach(chest, new THREE.SphereGeometry(0.1, 10, 8), std(palette.trim, 0.4, 0.5), [0, 0.2, 0.17], [0, 0, 0], [1.2, 1, 0.5]);

  // 头部
  attach(head, new THREE.SphereGeometry(0.215, 16, 12), std(palette.skin, 0.9), [0, 0.16, 0]);
  attach(head, new THREE.SphereGeometry(0.228, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), std(palette.hair, 0.7), [0, 0.19, -0.012]);
  attach(head, new THREE.CylinderGeometry(0.05, 0.07, 0.1, 10), std(palette.trim, 0.4, 0.55), [0, 0.39, -0.02]);
  if (palette.crown === 'bun') {
    attach(head, new THREE.SphereGeometry(0.09, 12, 10), std(palette.hair, 0.7), [0, 0.42, -0.03]);
    attach(hips, new THREE.CylinderGeometry(0.006, 0.006, 0.5, 6), std(palette.ornament, 0.4, 0.5), [0.2, 0.08, 0.08], [0, 0, -0.42]);
  } else if (palette.crown === 'plume') {
    attach(head, new THREE.ConeGeometry(0.055, 0.42, 8), std(palette.ornament, 0.5, 0.3), [0, 0.56, -0.09], [-0.5, 0, 0]);
  } else {
    // 珠钗双环
    [-0.18, 0.18].forEach((side) => attach(head, new THREE.TorusGeometry(0.085, 0.02, 8, 18), std(palette.ornament, 0.35, 0.6), [side, 0.38, -0.05], [0, side > 0 ? 0.5 : -0.5, 0]));
  }

  // 手臂
  const armL = addBone('armL', chest, -0.27, 0.16, 0);
  const armR = addBone('armR', chest, 0.27, 0.16, 0);
  for (const [arm, side] of [
    [armL, -1],
    [armR, 1],
  ]) {
    attach(arm, new THREE.SphereGeometry(0.105, 10, 8), std(palette.armor, 0.55, 0.35), [side * 0.03, 0, 0]);
    attach(arm, new THREE.CylinderGeometry(0.075, 0.06, 0.3, 10), std(palette.sleeve ?? palette.robe), [side * 0.04, -0.17, 0]);
    attach(arm, new THREE.CylinderGeometry(0.055, 0.045, 0.26, 10), std(palette.armor, 0.55, 0.35), [side * 0.04, -0.43, 0]);
    attach(arm, new THREE.SphereGeometry(0.065, 10, 8), std(palette.skin, 0.9), [side * 0.04, -0.6, 0]);
  }

  // 腿
  const legL = addBone('legL', hips, -0.11, -0.06, 0);
  const legR = addBone('legR', hips, 0.11, -0.06, 0);
  for (const leg of [legL, legR]) {
    attach(leg, new THREE.CylinderGeometry(0.085, 0.07, 0.36, 10), std(palette.pants ?? palette.armor, 0.7), [0, -0.2, 0]);
    attach(leg, new THREE.CylinderGeometry(0.07, 0.06, 0.32, 10), std(palette.boots ?? palette.hair, 0.6), [0, -0.52, 0]);
    attach(leg, new THREE.BoxGeometry(0.13, 0.08, 0.24), std(palette.boots ?? palette.hair, 0.6), [0, -0.72, 0.05]);
  }

  // 披风/飘带
  const capeGeo = palette.cape === 'silk' ? new THREE.PlaneGeometry(0.26, 0.95, 1, 4) : new THREE.PlaneGeometry(0.5, 0.92, 2, 4);
  const capeMat = std(palette.capeColor ?? palette.trim, 0.8).clone();
  capeMat.side = THREE.DoubleSide;
  const cape = attach(chest, capeGeo, capeMat, palette.cape === 'silk' ? [-0.3, -0.42, -0.02] : [0, -0.46, -0.2], [0.16, 0, palette.cape === 'silk' ? 0.32 : 0]);
  cape.name = `${id}_cape`;

  // 武器（右手持）
  if (palette.weapon === 'fan') {
    const fan = new THREE.Group();
    fan.name = `${id}_weapon`;
    fan.position.set(0.04, -0.62, 0.02);
    armR.add(fan);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.34, 8), std(0x4a3524, 0.6));
    handle.rotation.x = 1.2;
    fan.add(handle);
    const feather = new THREE.Mesh(new THREE.CircleGeometry(0.26, 14, 0, Math.PI), std(0xf4f1ea, 0.85));
    feather.material.side = THREE.DoubleSide;
    feather.position.set(0, 0.1, 0.16);
    feather.rotation.set(0.75, 0, 0);
    fan.add(feather);
    const spineDeco = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.46, 6), std(palette.trim, 0.4, 0.5));
    spineDeco.position.set(0, 0.1, 0.2);
    spineDeco.rotation.x = 0.75;
    fan.add(spineDeco);
  } else if (palette.weapon === 'spear') {
    const spear = new THREE.Group();
    spear.name = `${id}_weapon`;
    spear.position.set(0.04, -0.62, 0.02);
    armR.add(spear);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 2.05, 8), std(0x6b4a2f, 0.65));
    shaft.position.y = 0.35;
    spear.add(shaft);
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.4, 6), std(0xe9eef7, 0.3, 0.75));
    blade.position.y = 1.55;
    spear.add(blade);
    const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.2, 8), std(palette.ornament, 0.8));
    tassel.position.y = 1.27;
    tassel.rotation.x = Math.PI;
    spear.add(tassel);
  } else {
    // 飘带/舞绫
    const ribbon = new THREE.Group();
    ribbon.name = `${id}_weapon`;
    ribbon.position.set(0.04, -0.62, 0.02);
    armR.add(ribbon);
    for (let i = 0; i < 2; i += 1) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.11 - i * 0.02, 1.0, 1, 4), capeMat.clone());
      strip.material.side = THREE.DoubleSide;
      strip.position.set(i * 0.1 - 0.03, -0.42, i * 0.04);
      strip.rotation.set(0.25 * i, 0, i === 0 ? 0.35 : -0.28);
      ribbon.add(strip);
    }
  }

  return { root, bones, cape };
}

const eulersToQuatTrack = (name, nodeName, times, eulers) => {
  const values = [];
  const e = new THREE.Euler();
  const q = new THREE.Quaternion();
  for (const r of eulers) {
    e.set(r[0], r[1], r[2]);
    q.setFromEuler(e);
    values.push(q.x, q.y, q.z, q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, times, values);
};

function makeAnimations(id) {
  const idleTimes = [0, 0.6, 1.2, 1.8, 2.4];
  const idle = new THREE.AnimationClip(`${id}_idle`, 2.4, [
    eulersToQuatTrack(id, `${id}_chest`, idleTimes, [
      [0, 0, 0],
      [-0.035, 0, 0],
      [0, 0, 0],
      [0.03, 0, 0],
      [0, 0, 0],
    ]),
    eulersToQuatTrack(id, `${id}_armL`, idleTimes, [
      [0, 0, -0.12],
      [0.05, 0, -0.18],
      [0, 0, -0.12],
      [-0.04, 0, -0.08],
      [0, 0, -0.12],
    ]),
    eulersToQuatTrack(id, `${id}_armR`, idleTimes, [
      [0, 0, 0.12],
      [-0.05, 0, 0.18],
      [0, 0, 0.12],
      [0.04, 0, 0.08],
      [0, 0, 0.12],
    ]),
    eulersToQuatTrack(id, `${id}_head`, idleTimes, [
      [0, 0.06, 0],
      [0.02, 0, 0],
      [0, -0.06, 0],
      [0.02, 0, 0],
      [0, 0.06, 0],
    ]),
    new THREE.VectorKeyframeTrack(`${id}_hips.position`, idleTimes, [0, 0.86, 0, 0, 0.875, 0, 0, 0.86, 0, 0, 0.875, 0, 0, 0.86, 0]),
  ]);
  const slashTimes = [0, 0.25, 0.5, 0.8, 1.1, 1.4];
  const slash = new THREE.AnimationClip(`${id}_slash`, 1.4, [
    eulersToQuatTrack(id, `${id}_chest`, slashTimes, [
      [0, 0, 0],
      [-0.12, -0.3, 0],
      [-0.05, 0.4, 0],
      [0.1, 0.25, 0],
      [0, 0, 0],
      [0, 0, 0],
    ]),
    eulersToQuatTrack(id, `${id}_armR`, slashTimes, [
      [0, 0, 0.12],
      [-1.9, 0, 0.45],
      [-0.9, 0.25, 0.2],
      [0.75, 0.1, 0.05],
      [0.2, 0, 0.12],
      [0, 0, 0.12],
    ]),
    eulersToQuatTrack(id, `${id}_armL`, slashTimes, [
      [0, 0, -0.12],
      [0.35, 0, -0.6],
      [-0.25, 0, -0.35],
      [-0.1, 0, -0.2],
      [0, 0, -0.12],
      [0, 0, -0.12],
    ]),
    eulersToQuatTrack(id, `${id}_legR`, slashTimes, [
      [0, 0, 0],
      [-0.35, 0, 0],
      [0.25, 0, 0],
      [0.25, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ]),
    new THREE.VectorKeyframeTrack(`${id}_hips.position`, slashTimes, [0, 0.86, 0, 0, 0.9, 0.05, 0, 0.8, 0.12, 0, 0.8, 0.1, 0, 0.86, 0, 0, 0.86, 0]),
  ]);
  return [idle, slash];
}

const CHARACTERS = [
  {
    id: 'yunce',
    name: '云策',
    palette: {
      robe: 0x2c4a9a, armor: 0xdfe7f4, trim: 0xf2c45c, skin: 0xf4d2bd, hair: 0x1a2238, ornament: 0x66d0ff,
      sleeve: 0x3557ad, pants: 0x1f2b4d, boots: 0x222a42, crown: 'bun', weapon: 'fan', capeColor: 0x5f8cff, cape: 'cloth',
    },
  },
  {
    id: 'zhaoyun',
    name: '赵云',
    palette: {
      robe: 0x2f5fb3, armor: 0xc9d4e6, trim: 0x8fb6ff, skin: 0xf4d2bd, hair: 0x20263a, ornament: 0xff5a5a,
      sleeve: 0xdfe7f4, pants: 0xd5deec, boots: 0x8b96ad, crown: 'plume', weapon: 'spear', capeColor: 0xf3f6fc, cape: 'cloth',
    },
  },
  {
    id: 'diaochan',
    name: '貂蝉',
    palette: {
      robe: 0xe86aa7, armor: 0xffd9e8, trim: 0xffc857, skin: 0xf7d8c8, hair: 0x2a1b33, ornament: 0xff8ac2,
      sleeve: 0xf7a3cc, pants: 0xd45f97, boots: 0x9c4a7a, crown: 'rings', weapon: 'ribbon', capeColor: 0xffb3d6, cape: 'silk',
    },
  },
];

const exporter = new GLTFExporter();
for (const spec of CHARACTERS) {
  const { root } = makeCharacter(spec);
  root.updateMatrixWorld(true);
  const animations = makeAnimations(spec.id);
  const result = await exporter.parseAsync(root, { binary: true, animations, onlyVisible: false });
  const buffer = Buffer.from(result);
  const file = path.join(OUT_DIR, `${spec.id}.glb`);
  fs.writeFileSync(file, buffer);
  console.log(`${spec.name} → ${path.relative(process.cwd(), file)} (${(buffer.length / 1024).toFixed(1)} KB)`);
}

