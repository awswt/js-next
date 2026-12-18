import type { Hero3DBlueprint } from './hero3d-blueprints';
import type { Hero3DRig } from './Hero3DModelFactory';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

export interface HeroPoseInput {
  t: number;
  slot: number;
  alive: boolean;
  isStunned: boolean;
  isActing: boolean;
  isUltimate: boolean;
  actionAge: number;
  hasHit: boolean;
  hasCritHit: boolean;
  hitAge: number;
  deadFactor: number;
}

/**
 * 13 位三国核心武将独立骨骼姿势动画驱动器（逐帧零 GC 分配）：
 * - 每位武将按其 attackPose（挥剑/挺枪/摇扇/劈大刀/舞彩绫/砸画戟/拉弓急射/半跪狙射/举剑敕雷/双戟交叉/疾冲横扫）
 *   驱动躯干、双臂、手腕、双腿与披风的真实关节角度，彻底告别所有角色一个动作的僵硬感！
 */
export function applyHero3DPose(rig: Hero3DRig, bp: Hero3DBlueprint, input: HeroPoseInput): void {
  const { t, slot, alive, isStunned, isActing, isUltimate, actionAge, hasHit, hasCritHit, hitAge, deadFactor } = input;
  const phase = t * 2.8 + slot * 0.9;

  // 默认归位 + 待机呼吸、持武姿势、披风随风飘动
  rig.pelvis.position.set(0, 0.88 + Math.sin(phase) * 0.03 - deadFactor * 0.65, 0);
  rig.pelvis.rotation.set(-deadFactor * 1.38, 0, 0);

  rig.torso.rotation.set(0.04 + Math.sin(phase) * 0.03, 0, 0);
  rig.head.rotation.set(Math.sin(phase * 0.7) * 0.04, 0, 0);
  rig.cape.rotation.set(0.15 + Math.sin(t * 4.2 + slot) * 0.14, 0, 0);

  // 基础持武站姿（近战双手/单手持长兵，弓手侧身抬弓，谋士持扇）
  if (bp.attackPose === 'bow_quickshot' || bp.attackPose === 'bow_snipe') {
    rig.shoulderL.rotation.set(-0.95, 0.25, 0.15);
    rig.forearmL.rotation.set(-0.15, 0, 0);
    rig.shoulderR.rotation.set(-0.65, -0.2, -0.2);
    rig.forearmR.rotation.set(-0.8, 0, 0);
  } else if (bp.attackPose === 'fan_cast') {
    rig.shoulderL.rotation.set(-0.55, 0.35, 0.12);
    rig.forearmL.rotation.set(-0.45, 0, 0);
    rig.shoulderR.rotation.set(-0.85, -0.25, -0.15);
    rig.forearmR.rotation.set(-0.55 + Math.sin(phase * 1.4) * 0.18, 0, 0);
  } else if (bp.attackPose === 'ribbon_dance') {
    rig.shoulderL.rotation.set(-0.45 + Math.sin(phase) * 0.2, 0, 0.45);
    rig.forearmL.rotation.set(-0.3, 0, 0.25);
    rig.shoulderR.rotation.set(-0.45 - Math.sin(phase) * 0.2, 0, -0.45);
    rig.forearmR.rotation.set(-0.3, 0, -0.25);
  } else if (bp.attackPose === 'twin_cross') {
    rig.shoulderL.rotation.set(-0.65, 0.2, 0.3);
    rig.forearmL.rotation.set(-0.45, 0, 0);
    rig.shoulderR.rotation.set(-0.65, -0.2, -0.3);
    rig.forearmR.rotation.set(-0.45, 0, 0);
  } else {
    // 剑/枪/大刀/画戟标准战姿
    rig.shoulderL.rotation.set(-0.32, 0.12, 0.16);
    rig.forearmL.rotation.set(-0.42, 0, 0);
    rig.shoulderR.rotation.set(-0.78 + Math.sin(phase) * 0.06, -0.1, -0.18);
    rig.forearmR.rotation.set(-0.38, 0, 0);
  }

  rig.legL.rotation.set(Math.sin(phase * 0.5) * 0.04, 0, 0.06);
  rig.legR.rotation.set(-Math.sin(phase * 0.5) * 0.04, 0, -0.06);

  if (rig.backHalo) {
    rig.backHalo.rotation.z = t * (bp.quality === 'GOD' ? 1.4 : 0.9);
  }

  if (!alive) return;

  // 眩晕低头晃脑姿势
  if (isStunned && !isActing) {
    rig.torso.rotation.x = 0.28;
    rig.head.rotation.z = Math.sin(t * 7.5) * 0.32;
    rig.shoulderL.rotation.z = 0.35;
    rig.shoulderR.rotation.z = -0.35;
  }

  // 行动招式专属骨骼动画（蓄力 → 爆发挥砍/突刺/射箭/施法 → 收招）
  if (isActing) {
    const dur = isUltimate ? 0.95 : 0.62;
    const p = clamp01(actionAge / dur);
    const windup = p < 0.28 ? easeOutCubic(p / 0.28) : 1;
    const strike = p >= 0.28 && p < 0.62 ? easeOutCubic((p - 0.28) / 0.34) : p >= 0.62 ? 1 : 0;
    const recover = p >= 0.62 ? easeOutCubic((p - 0.62) / 0.38) : 0;
    const activeW = 1 - recover;

    rig.cape.rotation.x = 0.65 * activeW;

    switch (bp.attackPose) {
      case 'glaive_cleave': {
        // 关羽：双手高举青龙偃月刀蓄力，爆发猛然 360°/160° 旋身大劈斩！
        rig.torso.rotation.y = (-0.9 * windup + (isUltimate ? 6.28 : 1.95) * strike) * activeW;
        rig.torso.rotation.x = (-0.18 * windup + 0.42 * strike) * activeW;
        rig.shoulderR.rotation.x = (-2.4 * windup + 2.1 * strike) * activeW - 0.78 * recover;
        rig.shoulderR.rotation.z = -0.55 * activeW;
        rig.shoulderL.rotation.x = (-1.9 * windup + 1.5 * strike) * activeW;
        rig.legL.rotation.x = -0.45 * activeW;
        rig.legR.rotation.x = 0.45 * activeW;
        break;
      }
      case 'spear_thrust': {
        // 赵云/张飞：压低重心弓步蓄力，长枪/蛇矛瞬间高速直线前刺！
        rig.pelvis.position.y -= 0.14 * activeW;
        rig.torso.rotation.x = 0.38 * activeW;
        rig.torso.rotation.y = (-0.65 * windup + 1.1 * strike) * activeW;
        rig.shoulderR.rotation.x = (-0.25 * windup - 1.35 * strike) * activeW;
        rig.forearmR.rotation.x = (-1.1 * windup + 1.0 * strike) * activeW;
        rig.legL.rotation.x = -0.62 * activeW;
        rig.legR.rotation.x = 0.52 * activeW;
        break;
      }
      case 'halberd_smash': {
        // 吕布：腾空高举方天画戟后仰蓄能，绝杀裂地重劈！
        rig.pelvis.position.y += Math.sin(p * Math.PI) * (isUltimate ? 1.15 : 0.45);
        rig.torso.rotation.x = (-0.36 * windup + 0.78 * strike) * activeW;
        rig.shoulderR.rotation.x = (-2.85 * windup + 2.55 * strike) * activeW;
        rig.shoulderL.rotation.x = (-2.4 * windup + 2.1 * strike) * activeW;
        rig.legL.rotation.x = -0.35 * windup + 0.25 * strike;
        rig.legR.rotation.x = 0.35 * windup - 0.35 * strike;
        break;
      }
      case 'bow_quickshot':
      case 'bow_snipe': {
        // 孙尚香（腾空连射）/ 黄忠（单膝半跪满弓狙击）
        if (bp.attackPose === 'bow_snipe' && isUltimate) {
          rig.pelvis.position.y -= 0.24 * activeW;
          rig.legL.rotation.x = -0.75 * activeW;
          rig.legR.rotation.x = 0.65 * activeW;
        } else if (isUltimate) {
          rig.pelvis.position.y += Math.sin(p * Math.PI) * 0.75;
        }
        rig.torso.rotation.y = 0.65 * activeW;
        rig.shoulderL.rotation.set(-1.55 * activeW, 0.35 * activeW, 0);
        // 右手向后拉弦，松手瞬间震颤回弹
        rig.shoulderR.rotation.set(-1.45 * activeW, -0.4 * windup + 0.65 * strike, -0.35 * activeW);
        rig.forearmR.rotation.x = (-1.35 * windup + 0.9 * strike) * activeW;
        break;
      }
      case 'fan_cast': {
        // 诸葛亮：绝技凌空悬停，双臂优雅挥扇引动八卦星图
        if (isUltimate) rig.pelvis.position.y += Math.sin(p * Math.PI) * 0.65;
        rig.torso.rotation.y = (-0.4 * windup + 0.85 * strike) * activeW;
        rig.shoulderR.rotation.set((-2.1 * windup + 1.2 * strike) * activeW, -0.2, -0.55 * activeW);
        rig.shoulderL.rotation.set(-1.35 * activeW, 0.45 * activeW, 0.35 * activeW);
        break;
      }
      case 'ribbon_dance': {
        // 貂蝉：360° 旋身凌空起舞，双臂展开甩出月华彩绫
        rig.pelvis.position.y += Math.sin(p * Math.PI) * (isUltimate ? 0.85 : 0.3);
        rig.pelvis.rotation.y = p * Math.PI * 2 * activeW;
        rig.shoulderL.rotation.set(-1.2 * activeW, 0, 1.35 * activeW);
        rig.shoulderR.rotation.set(-1.2 * activeW, 0, -1.35 * activeW);
        break;
      }
      case 'imperial_decree': {
        // 曹操：举剑指天降紫微天雷，霸主挥剑斩令
        if (isUltimate) rig.pelvis.position.y += Math.sin(p * Math.PI) * 0.42;
        rig.torso.rotation.x = (-0.2 * windup + 0.25 * strike) * activeW;
        rig.shoulderR.rotation.set((-2.6 * windup + 1.35 * strike) * activeW, 0, -0.25 * activeW);
        rig.shoulderL.rotation.set(-0.6 * activeW, 0.3 * activeW, 0.4 * activeW);
        break;
      }
      case 'twin_cross': {
        // 典韦：双铁戟左右张开后猛然交叉合劈！
        rig.torso.rotation.x = (-0.22 * windup + 0.48 * strike) * activeW;
        rig.shoulderL.rotation.set((-1.9 * windup + 1.75 * strike) * activeW, 0.55 * strike, (0.95 * windup - 0.85 * strike) * activeW);
        rig.shoulderR.rotation.set((-1.9 * windup + 1.75 * strike) * activeW, -0.55 * strike, (-0.95 * windup + 0.85 * strike) * activeW);
        break;
      }
      case 'dash_sweep': {
        // 张辽：极速俯身疾冲横扫雷戟
        rig.torso.rotation.x = 0.45 * activeW;
        rig.torso.rotation.y = (-1.1 * windup + 2.3 * strike) * activeW;
        rig.shoulderR.rotation.set(-1.35 * activeW, -0.4, (-0.8 * windup + 1.3 * strike) * activeW);
        rig.legL.rotation.x = -0.6 * activeW;
        rig.legR.rotation.x = 0.6 * activeW;
        break;
      }
      default: {
        // 云策/周瑜：凌空/跨步剑诀斜撩三连斩
        if (isUltimate) rig.pelvis.position.y += Math.sin(p * Math.PI) * 0.78;
        rig.torso.rotation.y = (-0.75 * windup + 1.75 * strike) * activeW;
        rig.torso.rotation.x = (-0.15 * windup + 0.32 * strike) * activeW;
        rig.shoulderR.rotation.set((-2.25 * windup + 1.95 * strike) * activeW, -0.25, -0.45 * activeW);
        rig.shoulderL.rotation.set(-0.9 * activeW, 0.35, 0.4 * activeW);
        break;
      }
    }
  }

  // 受击剧烈后仰顿挫姿态
  if (hasHit && hitAge >= 0 && hitAge < 0.4) {
    const decay = Math.exp(-hitAge * 8.0);
    const power = hasCritHit ? 1.45 : 1.0;
    rig.torso.rotation.x -= 0.46 * decay * power;
    rig.head.rotation.x -= 0.38 * decay * power;
    rig.shoulderL.rotation.z += 0.45 * decay;
    rig.shoulderR.rotation.z -= 0.45 * decay;
  }
}
