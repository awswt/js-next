import * as THREE from 'three';
import { applyCelShading } from '../../stylized-materials';
import type { HeadgearKind, Hero3DBlueprint, WeaponModelKind } from './hero3d-blueprints';

export interface Hero3DRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  cape: THREE.Group;
  shoulderL: THREE.Group;
  forearmL: THREE.Group;
  shoulderR: THREE.Group;
  forearmR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  weaponSocket: THREE.Group;
  offhandSocket: THREE.Group;
  backHalo: THREE.Group | null;
  emissiveMaterials: THREE.MeshStandardMaterial[];
  allMaterials: THREE.Material[];
  allGeometries: THREE.BufferGeometry[];
  allTextures: THREE.Texture[];
  dispose: () => void;
}

/**
 * 绘制三渲二动漫国风面容贴图（英气眉眼 + 瞳孔高光 + 按性别/老将区分）。
 */
function createFaceTexture(
  skinHex: string,
  eyeHex: string,
  gender: 'male' | 'female' | 'elder',
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = skinHex;
  ctx.fillRect(0, 0, size, size);

  // 柔和腮红（女性更明显）
  ctx.fillStyle = gender === 'female' ? 'rgba(244, 114, 148, 0.28)' : 'rgba(220, 130, 110, 0.14)';
  ctx.beginPath();
  ctx.ellipse(34, 78, 12, 7, 0, 0, Math.PI * 2);
  ctx.ellipse(94, 78, 12, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  // 双眼（动漫大眼轮廓 + 瞳孔高光）
  const eyeY = 62;
  const eyeH = gender === 'female' ? 16 : 12;
  for (const cx of [42, 86]) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(cx, eyeY, 12, eyeH * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(cx, eyeY, eyeH * 0.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = eyeHex;
    ctx.beginPath();
    ctx.arc(cx, eyeY + 1, eyeH * 0.32, 0, Math.PI * 2);
    ctx.fill();

    // 瞳孔高光点
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx - 2.5, eyeY - 2.5, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // 上眼睫线
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = gender === 'female' ? 3.5 : 3;
    ctx.beginPath();
    ctx.arc(cx, eyeY + 2, 12.5, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
  }

  // 眉形
  ctx.strokeStyle = gender === 'elder' ? '#e2e8f0' : '#18181b';
  ctx.lineWidth = gender === 'female' ? 2.5 : 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(28, 45);
  ctx.lineTo(52, gender === 'female' ? 46 : 49);
  ctx.moveTo(100, 45);
  ctx.lineTo(76, gender === 'female' ? 46 : 49);
  ctx.stroke();

  // 嘴角
  ctx.strokeStyle = gender === 'female' ? '#e11d48' : '#8c4f3d';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(64, 92, 6, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 构建 13 位三国核心武将的高辨识度 3D 关节骨骼模型（完全立体雕塑 + 专属神兵 + 三渲二着色）。
 */
export function buildHero3DRig(bp: Hero3DBlueprint): Hero3DRig {
  const allMaterials: THREE.Material[] = [];
  const allGeometries: THREE.BufferGeometry[] = [];
  const allTextures: THREE.Texture[] = [];
  const emissiveMaterials: THREE.MeshStandardMaterial[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    allGeometries.push(g);
    return g;
  };

  const celMat = (
    color: string,
    opts: { roughness?: number; metalness?: number; emissive?: string; emissiveIntensity?: number; doubleSide?: boolean } = {},
  ): THREE.MeshStandardMaterial => {
    const mat = applyCelShading(
      new THREE.MeshStandardMaterial({
        color,
        roughness: opts.roughness ?? 0.48,
        metalness: opts.metalness ?? 0.25,
        emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color('#000000'),
        emissiveIntensity: opts.emissiveIntensity ?? 0,
        side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      }),
      {
        shadowTint: '#2b3d63',
        shadowLift: 0.16,
        rimColor: bp.palette.glow,
        rimPower: 2.6,
        rimStrength: 0.48,
        cacheKey: `hero3d-cel-${bp.templateId}`,
      },
    );
    allMaterials.push(mat);
    emissiveMaterials.push(mat);
    return mat;
  };

  const glowMat = (color: string, opacity = 0.92): THREE.MeshBasicMaterial => {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    allMaterials.push(mat);
    return mat;
  };

  const addMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    pos: [number, number, number] = [0, 0, 0],
    rot: [number, number, number] = [0, 0, 0],
    scale: [number, number, number] = [1, 1, 1],
  ): THREE.Mesh => {
    trackGeo(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    parent.add(mesh);
    return mesh;
  };

  const skinM = celMat(bp.palette.skin, { roughness: 0.72, metalness: 0.04 });
  const hairM = celMat(bp.palette.hair, { roughness: 0.56, metalness: 0.12 });
  const armor1M = celMat(bp.palette.armorPrimary, { roughness: 0.34, metalness: 0.58 });
  const armor2M = celMat(bp.palette.armorSecondary, { roughness: 0.38, metalness: 0.48 });
  const robeM = celMat(bp.palette.robe, { roughness: 0.65, metalness: 0.08, doubleSide: true });
  const trimM = celMat(bp.palette.trim, { roughness: 0.24, metalness: 0.85, emissive: bp.palette.trim, emissiveIntensity: 0.22 });
  const capeM = celMat(bp.palette.cape, { roughness: 0.58, metalness: 0.1, doubleSide: true });
  const bladeGlowM = glowMat(bp.palette.glow, 0.96);

  const root = new THREE.Group();
  root.scale.set(bp.bodyScale[0], bp.bodyScale[1], bp.bodyScale[2]);

  // 1. 髋部 + 战裙甲摆
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.88, 0);
  root.add(pelvis);

  // 腰封 + 鎏金玉带扣
  addMesh(pelvis, new THREE.CylinderGeometry(0.22, 0.25, 0.16, 12), trimM, [0, 0.03, 0]);
  addMesh(pelvis, new THREE.BoxGeometry(0.14, 0.12, 0.08), bladeGlowM, [0, 0.03, 0.23]);
  // 分片战裙摆（前后左右四片立体裙甲）
  addMesh(pelvis, new THREE.BoxGeometry(0.28, 0.56, 0.05), robeM, [0, -0.28, 0.21], [-0.14, 0, 0]);
  addMesh(pelvis, new THREE.BoxGeometry(0.32, 0.6, 0.05), robeM, [0, -0.3, -0.21], [0.16, 0, 0]);
  addMesh(pelvis, new THREE.BoxGeometry(0.06, 0.48, 0.32), armor2M, [-0.24, -0.24, 0], [0, 0, -0.18]);
  addMesh(pelvis, new THREE.BoxGeometry(0.06, 0.48, 0.32), armor2M, [0.24, -0.24, 0], [0, 0, 0.18]);

  // 2. 躯干 + 层次胸铠 + 护心镜
  const torso = new THREE.Group();
  torso.position.set(0, 0.1, 0);
  pelvis.add(torso);

  addMesh(torso, new THREE.CylinderGeometry(0.29, 0.21, 0.54, 12), armor1M, [0, 0.27, 0]);
  // 立体胸甲片 + 鎏金护心镜
  addMesh(torso, new THREE.BoxGeometry(0.42, 0.32, 0.14), armor2M, [0, 0.34, 0.15]);
  addMesh(torso, new THREE.OctahedronGeometry(0.11, 0), trimM, [0, 0.34, 0.24], [0, 0, Math.PI / 4], [1.1, 1.1, 0.45]);
  // 高领护颈
  addMesh(torso, new THREE.CylinderGeometry(0.15, 0.2, 0.12, 10), trimM, [0, 0.56, 0]);

  // 3. 头部 + 精致动漫面容 + 13 武将专属发冠/头盔/美髯
  const head = new THREE.Group();
  head.position.set(0, 0.64, 0);
  torso.add(head);

  addMesh(head, new THREE.SphereGeometry(0.23, 18, 14), skinM, [0, 0.18, 0]);
  const faceTex = createFaceTexture(bp.palette.skin, bp.palette.eye, bp.gender);
  if (faceTex) {
    allTextures.push(faceTex);
    const faceMat = new THREE.MeshBasicMaterial({ map: faceTex, toneMapped: false });
    allMaterials.push(faceMat);
    addMesh(head, new THREE.PlaneGeometry(0.3, 0.28), faceMat, [0, 0.17, 0.215]);
  }
  // 后脑头发与鬓角
  addMesh(head, new THREE.SphereGeometry(0.248, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hairM, [0, 0.2, -0.025]);
  addMesh(head, new THREE.BoxGeometry(0.34, 0.32, 0.12), hairM, [0, 0.08, -0.2]);

  attachHeadgear(bp.headgear, head, hairM, armor1M, armor2M, trimM, bladeGlowM, addMesh);

  // 4. 飘逸大披风 / 仙绫
  const cape = new THREE.Group();
  cape.position.set(0, 0.52, -0.2);
  torso.add(cape);
  addMesh(cape, new THREE.BoxGeometry(0.58, 0.96, 0.03), capeM, [0, -0.48, -0.06], [0.18, 0, 0]);
  addMesh(cape, new THREE.BoxGeometry(0.62, 0.08, 0.04), trimM, [0, -0.94, -0.14], [0.18, 0, 0]);

  // 5. 左右臂（带威武立体肩甲 + 护腕 + 武器挂载骨骼）
  const shoulderL = new THREE.Group();
  shoulderL.position.set(-0.34, 0.48, 0);
  torso.add(shoulderL);
  addMesh(shoulderL, new THREE.SphereGeometry(0.14, 10, 8), armor2M, [-0.04, 0.03, 0], [0, 0, 0.25], [1.2, 0.9, 1.1]);
  addMesh(shoulderL, new THREE.TorusGeometry(0.11, 0.022, 6, 12), trimM, [-0.04, 0.01, 0], [Math.PI / 2, 0.3, 0]);
  addMesh(shoulderL, new THREE.CylinderGeometry(0.082, 0.068, 0.32, 10), armor1M, [-0.04, -0.16, 0]);

  const forearmL = new THREE.Group();
  forearmL.position.set(-0.04, -0.32, 0);
  shoulderL.add(forearmL);
  addMesh(forearmL, new THREE.CylinderGeometry(0.072, 0.056, 0.28, 10), armor2M, [0, -0.14, 0]);
  addMesh(forearmL, new THREE.SphereGeometry(0.068, 10, 8), skinM, [0, -0.3, 0]);
  const offhandSocket = new THREE.Group();
  offhandSocket.position.set(0, -0.3, 0.05);
  forearmL.add(offhandSocket);

  const shoulderR = new THREE.Group();
  shoulderR.position.set(0.34, 0.48, 0);
  torso.add(shoulderR);
  addMesh(shoulderR, new THREE.SphereGeometry(0.14, 10, 8), armor2M, [0.04, 0.03, 0], [0, 0, -0.25], [1.2, 0.9, 1.1]);
  addMesh(shoulderR, new THREE.TorusGeometry(0.11, 0.022, 6, 12), trimM, [0.04, 0.01, 0], [Math.PI / 2, -0.3, 0]);
  addMesh(shoulderR, new THREE.CylinderGeometry(0.082, 0.068, 0.32, 10), armor1M, [0.04, -0.16, 0]);

  const forearmR = new THREE.Group();
  forearmR.position.set(0.04, -0.32, 0);
  shoulderR.add(forearmR);
  addMesh(forearmR, new THREE.CylinderGeometry(0.072, 0.056, 0.28, 10), armor2M, [0, -0.14, 0]);
  addMesh(forearmR, new THREE.SphereGeometry(0.068, 10, 8), skinM, [0, -0.3, 0]);
  const weaponSocket = new THREE.Group();
  weaponSocket.position.set(0, -0.3, 0.06);
  forearmR.add(weaponSocket);

  // 6. 左右腿 + 战靴
  const legL = new THREE.Group();
  legL.position.set(-0.13, -0.06, 0);
  pelvis.add(legL);
  addMesh(legL, new THREE.CylinderGeometry(0.095, 0.078, 0.42, 10), armor1M, [0, -0.21, 0]);
  addMesh(legL, new THREE.CylinderGeometry(0.078, 0.068, 0.36, 10), armor2M, [0, -0.56, 0]);
  addMesh(legL, new THREE.BoxGeometry(0.14, 0.1, 0.28), trimM, [0, -0.76, 0.06]);

  const legR = new THREE.Group();
  legR.position.set(0.13, -0.06, 0);
  pelvis.add(legR);
  addMesh(legR, new THREE.CylinderGeometry(0.095, 0.078, 0.42, 10), armor1M, [0, -0.21, 0]);
  addMesh(legR, new THREE.CylinderGeometry(0.078, 0.068, 0.36, 10), armor2M, [0, -0.56, 0]);
  addMesh(legR, new THREE.BoxGeometry(0.14, 0.1, 0.28), trimM, [0, -0.76, 0.06]);

  // 7. 绑定 13 把独一无二的 3D 专属神兵
  attachWeapon(bp.weapon, weaponSocket, offhandSocket, armor1M, armor2M, trimM, capeM, bladeGlowM, addMesh);

  // 8. RED / GOD 品阶专属悬浮背光神环（一眼区分品阶高低！）
  let backHalo: THREE.Group | null = null;
  if (bp.hasBackHalo) {
    backHalo = new THREE.Group();
    backHalo.position.set(0, 0.56, -0.26);
    torso.add(backHalo);
    const haloRingMat = glowMat(bp.palette.glow, 0.85);
    addMesh(backHalo, new THREE.TorusGeometry(0.56, 0.025, 8, 28), haloRingMat);
    if (bp.quality === 'GOD') {
      // 神将双环 + 6 枚悬浮星棱
      addMesh(backHalo, new THREE.TorusGeometry(0.72, 0.018, 6, 32), trimM);
      for (let i = 0; i < 6; i += 1) {
        const ang = (i / 6) * Math.PI * 2;
        addMesh(
          backHalo,
          new THREE.OctahedronGeometry(0.065, 0),
          haloRingMat,
          [Math.cos(ang) * 0.72, Math.sin(ang) * 0.72, 0],
        );
      }
    }
  }

  return {
    root,
    pelvis,
    torso,
    head,
    cape,
    shoulderL,
    forearmL,
    shoulderR,
    forearmR,
    legL,
    legR,
    weaponSocket,
    offhandSocket,
    backHalo,
    emissiveMaterials,
    allMaterials,
    allGeometries,
    allTextures,
    dispose() {
      for (const g of allGeometries) g.dispose();
      for (const m of allMaterials) m.dispose();
      for (const t of allTextures) t.dispose();
    },
  };
}

type AddMeshFn = (
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  pos?: [number, number, number],
  rot?: [number, number, number],
  scale?: [number, number, number],
) => THREE.Mesh;

function attachHeadgear(
  kind: HeadgearKind,
  head: THREE.Group,
  hairM: THREE.Material,
  armor1M: THREE.Material,
  armor2M: THREE.Material,
  trimM: THREE.Material,
  glowM: THREE.Material,
  add: AddMeshFn,
): void {
  switch (kind) {
    case 'lvbu_plumes':
      // 吕布标志性双长紫金雉鸡翎 + 战冠
      add(head, new THREE.CylinderGeometry(0.11, 0.14, 0.16, 8), trimM, [0, 0.44, -0.02]);
      add(head, new THREE.BoxGeometry(0.05, 0.95, 0.03), glowM, [-0.12, 0.86, -0.24], [-0.55, 0, 0.28]);
      add(head, new THREE.BoxGeometry(0.05, 0.95, 0.03), glowM, [0.12, 0.86, -0.24], [-0.55, 0, -0.28]);
      break;
    case 'green_hood_beard':
      // 关羽绿战巾 + 飘逸长黑美髯
      add(head, new THREE.CylinderGeometry(0.24, 0.26, 0.14, 12), armor1M, [0, 0.36, -0.01]);
      add(head, new THREE.ConeGeometry(0.09, 0.46, 8), hairM, [0, -0.1, 0.19], [Math.PI + 0.15, 0, 0]);
      break;
    case 'jade_topknot':
      add(head, new THREE.CylinderGeometry(0.09, 0.11, 0.18, 8), trimM, [0, 0.44, -0.02]);
      add(head, new THREE.BoxGeometry(0.28, 0.03, 0.03), glowM, [0, 0.48, -0.02]);
      break;
    case 'twin_bun_rings':
      add(head, new THREE.SphereGeometry(0.1, 10, 8), hairM, [-0.22, 0.38, -0.03]);
      add(head, new THREE.SphereGeometry(0.1, 10, 8), hairM, [0.22, 0.38, -0.03]);
      add(head, new THREE.TorusGeometry(0.1, 0.02, 6, 16), trimM, [-0.22, 0.38, -0.03], [0, 0.5, 0]);
      add(head, new THREE.TorusGeometry(0.1, 0.02, 6, 16), trimM, [0.22, 0.38, -0.03], [0, -0.5, 0]);
      break;
    case 'twin_tails':
      add(head, new THREE.ConeGeometry(0.09, 0.52, 8), hairM, [-0.26, 0.14, -0.12], [0.2, 0, 0.38]);
      add(head, new THREE.ConeGeometry(0.09, 0.52, 8), hairM, [0.26, 0.14, -0.12], [0.2, 0, -0.38]);
      add(head, new THREE.TorusGeometry(0.06, 0.02, 6, 12), glowM, [-0.22, 0.34, -0.06]);
      add(head, new THREE.TorusGeometry(0.06, 0.02, 6, 12), glowM, [0.22, 0.34, -0.06]);
      break;
    case 'emperor_crown':
      add(head, new THREE.CylinderGeometry(0.16, 0.18, 0.14, 8), trimM, [0, 0.42, -0.01]);
      add(head, new THREE.BoxGeometry(0.42, 0.04, 0.28), armor2M, [0, 0.5, -0.01]);
      add(head, new THREE.OctahedronGeometry(0.06, 0), glowM, [0, 0.44, 0.16]);
      break;
    case 'wild_beard':
      add(head, new THREE.DodecahedronGeometry(0.16, 0), hairM, [0, 0.42, -0.06], [0, 0, 0], [1.4, 0.7, 1.1]);
      add(head, new THREE.ConeGeometry(0.13, 0.24, 6), hairM, [0, -0.02, 0.18], [Math.PI, 0, 0]);
      break;
    case 'elder_helmet':
      add(head, new THREE.ConeGeometry(0.25, 0.26, 10), armor1M, [0, 0.42, -0.01]);
      add(head, new THREE.ConeGeometry(0.1, 0.34, 8), hairM, [0, -0.06, 0.19], [Math.PI + 0.12, 0, 0]);
      break;
    case 'winged_helm':
      add(head, new THREE.ConeGeometry(0.24, 0.24, 10), armor1M, [0, 0.42, -0.01]);
      add(head, new THREE.BoxGeometry(0.28, 0.1, 0.03), glowM, [-0.24, 0.38, -0.02], [0, 0.35, 0.4]);
      add(head, new THREE.BoxGeometry(0.28, 0.1, 0.03), glowM, [0.24, 0.38, -0.02], [0, -0.35, -0.4]);
      break;
    case 'silver_plume':
      add(head, new THREE.ConeGeometry(0.23, 0.22, 10), armor1M, [0, 0.4, -0.01]);
      add(head, new THREE.ConeGeometry(0.07, 0.52, 8), glowM, [0, 0.62, -0.14], [-0.6, 0, 0]);
      break;
    default:
      add(head, new THREE.CylinderGeometry(0.1, 0.13, 0.16, 8), trimM, [0, 0.43, -0.02]);
      add(head, new THREE.OctahedronGeometry(0.065, 0), glowM, [0, 0.54, -0.02]);
      break;
  }
}

function attachWeapon(
  kind: WeaponModelKind,
  rightHand: THREE.Group,
  leftHand: THREE.Group,
  armor1M: THREE.Material,
  armor2M: THREE.Material,
  trimM: THREE.Material,
  capeM: THREE.Material,
  glowM: THREE.Material,
  add: AddMeshFn,
): void {
  switch (kind) {
    case 'celestial_sword':
    case 'flame_sword':
    case 'imperial_sword': {
      // 长柄发光神剑
      add(rightHand, new THREE.CylinderGeometry(0.024, 0.024, 0.34, 8), trimM, [0, 0, 0.12], [Math.PI / 2, 0, 0]);
      add(rightHand, new THREE.BoxGeometry(0.26, 0.05, 0.06), trimM, [0, 0, 0.28]);
      add(rightHand, new THREE.BoxGeometry(0.09, 0.028, 1.38), armor1M, [0, 0, 0.98]);
      add(rightHand, new THREE.BoxGeometry(0.045, 0.036, 1.28), glowM, [0, 0, 0.98]);
      add(rightHand, new THREE.ConeGeometry(0.065, 0.24, 4), glowM, [0, 0, 1.76], [Math.PI / 2, Math.PI / 4, 0]);
      break;
    }
    case 'dragon_spear': {
      // 赵云：2.3 米龙胆亮银枪
      add(rightHand, new THREE.CylinderGeometry(0.026, 0.026, 2.25, 8), armor2M, [0, 0, 0.45], [Math.PI / 2, 0, 0]);
      add(rightHand, new THREE.ConeGeometry(0.095, 0.56, 6), glowM, [0, 0, 1.78], [Math.PI / 2, 0, 0]);
      add(rightHand, new THREE.ConeGeometry(0.11, 0.24, 8), trimM, [0, 0, 1.44], [-Math.PI / 2, 0, 0]);
      break;
    }
    case 'serpent_spear': {
      // 张飞：丈八黑铁蛇矛（三段波浪曲刃）
      add(rightHand, new THREE.CylinderGeometry(0.032, 0.032, 2.2, 8), armor1M, [0, 0, 0.42], [Math.PI / 2, 0, 0]);
      add(rightHand, new THREE.BoxGeometry(0.11, 0.04, 0.32), glowM, [0.05, 0, 1.62], [0, 0.35, 0]);
      add(rightHand, new THREE.BoxGeometry(0.1, 0.04, 0.32), glowM, [-0.05, 0, 1.86], [0, -0.35, 0]);
      add(rightHand, new THREE.ConeGeometry(0.08, 0.34, 6), trimM, [0, 0, 2.12], [Math.PI / 2, 0, 0]);
      break;
    }
    case 'crescent_glaive': {
      // 关羽：青龙偃月大刀
      add(rightHand, new THREE.CylinderGeometry(0.03, 0.03, 2.15, 8), trimM, [0, 0, 0.4], [Math.PI / 2, 0, 0]);
      add(rightHand, new THREE.BoxGeometry(0.05, 0.32, 0.92), armor1M, [0, 0.1, 1.68]);
      add(rightHand, new THREE.BoxGeometry(0.03, 0.14, 0.96), glowM, [0, 0.24, 1.72]);
      add(rightHand, new THREE.ConeGeometry(0.14, 0.36, 4), glowM, [0, 0.14, 2.24], [Math.PI / 2, 0, 0]);
      break;
    }
    case 'sky_halberd':
    case 'thunder_halberd': {
      // 吕布/张辽：双月牙方天画戟
      add(rightHand, new THREE.CylinderGeometry(0.03, 0.03, 2.45, 8), armor2M, [0, 0, 0.48], [Math.PI / 2, 0, 0]);
      add(rightHand, new THREE.ConeGeometry(0.085, 0.52, 4), glowM, [0, 0, 1.92], [Math.PI / 2, 0, 0]);
      // 两侧弯月戟刃
      add(rightHand, new THREE.TorusGeometry(0.24, 0.042, 6, 14, Math.PI * 1.1), glowM, [0, 0.18, 1.56], [0, Math.PI / 2, 0]);
      add(rightHand, new THREE.TorusGeometry(0.24, 0.042, 6, 14, Math.PI * 1.1), glowM, [0, -0.18, 1.56], [0, Math.PI / 2, Math.PI]);
      break;
    }
    case 'twin_halberds': {
      // 典韦：左右双持铁戟
      for (const sock of [rightHand, leftHand]) {
        add(sock, new THREE.CylinderGeometry(0.028, 0.028, 1.25, 8), armor1M, [0, 0, 0.38], [Math.PI / 2, 0, 0]);
        add(sock, new THREE.BoxGeometry(0.05, 0.34, 0.38), glowM, [0, 0.08, 0.96]);
        add(sock, new THREE.ConeGeometry(0.08, 0.3, 4), trimM, [0, 0, 1.2], [Math.PI / 2, 0, 0]);
      }
      break;
    }
    case 'feather_fan': {
      // 诸葛亮：右手白羽扇 + 左手发光八卦玉盘
      add(rightHand, new THREE.CylinderGeometry(0.02, 0.02, 0.32, 6), trimM, [0, 0, 0.12], [Math.PI / 2, 0, 0]);
      add(rightHand, new THREE.CircleGeometry(0.38, 16, 0, Math.PI), glowM, [0, 0.08, 0.36], [0.45, 0, 0]);
      add(leftHand, new THREE.TorusGeometry(0.22, 0.03, 6, 8), glowM, [0, 0.04, 0.18]);
      break;
    }
    case 'phoenix_bow':
    case 'solar_bow': {
      // 孙尚香/黄忠：左手持大反曲弓，右手搭发光箭矢
      add(leftHand, new THREE.TorusGeometry(0.62, 0.042, 8, 18, Math.PI * 1.05), trimM, [0, 0, 0.16], [0, Math.PI / 2, -Math.PI * 0.52]);
      add(leftHand, new THREE.CylinderGeometry(0.008, 0.008, 1.2, 6), glowM, [0, 0, -0.02]);
      add(rightHand, new THREE.CylinderGeometry(0.018, 0.018, 0.95, 6), glowM, [0, 0, 0.35], [Math.PI / 2, 0, 0]);
      break;
    }
    case 'lunar_ribbons': {
      // 貂蝉：双臂飘舞月华仙绫
      for (const sock of [rightHand, leftHand]) {
        add(sock, new THREE.BoxGeometry(0.14, 0.02, 1.35), capeM, [0, -0.1, 0.58], [0.22, 0, 0]);
        add(sock, new THREE.BoxGeometry(0.06, 0.025, 1.25), glowM, [0, -0.1, 0.58], [0.22, 0, 0]);
      }
      break;
    }
  }
}
