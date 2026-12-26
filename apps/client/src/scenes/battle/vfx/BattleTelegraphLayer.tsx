import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  AdditiveBlending,
  ConeGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Vector3,
} from 'three';
import { ARENA_DECK_Y } from '../battle-timeline';
import type { PlaybackClockState } from '../BattleUnitNode';
import { spiritMountWorldPosition } from '../spirit-beast-assets';

export interface BattleTelegraphLayerProps {
  clockRef: MutableRefObject<PlaybackClockState>;
}

const MAX_MARKERS = 9;
const Z_AXIS = new Vector3(0, 0, 1);
const TMP_A = new Vector3();
const TMP_B = new Vector3();
const TMP_DIR = new Vector3();
const TMP_QUAT = new Quaternion();

/**
 * 战斗目标锁定与群伤/单体意图清晰可视化层：
 * - 单体攻击：施法者→目标清晰激光引导线 + 目标脚下旋转红金靶环 + 目标头顶跳动红三角锁敌标；
 * - 横排/纵列/全体群攻：直接按目标分布铺开对应形状的地面范围警示光域（横排条/纵列带/全敌阵框）+ 全员头顶锁敌标；
 * - 友方治疗/增益：受惠友军脚下翠绿/暖金祈福圆阵 + 头顶翠绿箭头；
 * 一眼就能分清谁打谁、是单体还是群伤、是攻击还是增益！
 */
export function BattleTelegraphLayer({ clockRef }: BattleTelegraphLayerProps) {
  const assets = useMemo(() => {
    const lineGeo = new PlaneGeometry(0.14, 1.0);
    lineGeo.rotateX(-Math.PI / 2);
    lineGeo.translate(0, 0, 0.5);

    const aoeRectGeo = new PlaneGeometry(1.0, 1.0);
    aoeRectGeo.rotateX(-Math.PI / 2);

    const reticleGeo = new RingGeometry(0.74, 0.94, 24);
    reticleGeo.rotateX(-Math.PI / 2);

    const pointerGeo = new ConeGeometry(0.22, 0.42, 4);
    pointerGeo.rotateX(Math.PI);

    const lineMat = new MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.72,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });

    const aoeMat = new MeshBasicMaterial({
      color: '#f43f5e',
      transparent: true,
      opacity: 0.24,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });

    const reticleEnemyMat = new MeshBasicMaterial({
      color: '#fb7185',
      transparent: true,
      opacity: 0.9,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });

    const reticleAllyMat = new MeshBasicMaterial({
      color: '#34d399',
      transparent: true,
      opacity: 0.9,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });

    const pointerEnemyMat = new MeshBasicMaterial({
      color: '#ff4d6d',
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
    });

    const pointerAllyMat = new MeshBasicMaterial({
      color: '#34d399',
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
    });

    return {
      lineGeo,
      aoeRectGeo,
      reticleGeo,
      pointerGeo,
      lineMat,
      aoeMat,
      reticleEnemyMat,
      reticleAllyMat,
      pointerEnemyMat,
      pointerAllyMat,
    };
  }, []);

  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.setTimeout(() => {
        if (mountedRef.current) return;
        assets.lineGeo.dispose();
        assets.aoeRectGeo.dispose();
        assets.reticleGeo.dispose();
        assets.pointerGeo.dispose();
        assets.lineMat.dispose();
        assets.aoeMat.dispose();
        assets.reticleEnemyMat.dispose();
        assets.reticleAllyMat.dispose();
        assets.pointerEnemyMat.dispose();
        assets.pointerAllyMat.dispose();
      }, 0);
    };
  }, [assets]);

  const lineRef = useRef<Mesh>(null);
  const aoeRef = useRef<Mesh>(null);
  const markerRefs = useRef<(Group | null)[]>([]);
  const reticleRefs = useRef<(Mesh | null)[]>([]);
  const pointerRefs = useRef<(Mesh | null)[]>([]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const clock = clockRef.current;
    const heroAction = clock.activeAction;
    const spiritAction = heroAction ? null : clock.activeSpiritAction;
    const action = heroAction ?? spiritAction;
    const age = clock.age;

    const show = Boolean(
      action &&
      (spiritAction ||
        heroAction?.actionType === 'NORMAL_ATTACK' ||
        heroAction?.actionType === 'ULTIMATE_SKILL') &&
      age <
        (spiritAction
          ? 0.86
          : heroAction?.actionType === 'ULTIMATE_SKILL'
            ? 1.05
            : 0.65),
    );

    if (!show || !action) {
      if (lineRef.current) lineRef.current.visible = false;
      if (aoeRef.current) aoeRef.current.visible = false;
      for (let i = 0; i < MAX_MARKERS; i += 1) {
        const g = markerRefs.current[i];
        if (g && g.visible) g.visible = false;
      }
      return;
    }

    const [spiritX, , spiritZ] = spiritAction
      ? spiritMountWorldPosition(spiritAction.side)
      : [0, ARENA_DECK_Y, 0] as const;
    const actorPos = heroAction
      ? clock.unitPositions[heroAction.actorId]
      : spiritAction
        ? ([spiritX, ARENA_DECK_Y, spiritZ] as const)
        : undefined;
    const targetIds: string[] = [];
    for (const id of action.targetIds) {
      if (!targetIds.includes(id)) targetIds.push(id);
    }
    if (targetIds.length === 0) {
      for (const ev of action.events) {
        if ('targetId' in ev && !targetIds.includes(ev.targetId)) targetIds.push(ev.targetId);
      }
    }

    const isHelpful = action.events.some((ev) => ev.kind === 'HEAL' || ev.kind === 'HOT') &&
      !action.events.some((ev) => ev.kind === 'DAMAGE');
    const coords = targetIds
      .map((id) => clock.unitPositions[id])
      .filter((p): p is readonly [number, number, number] => Boolean(p));

    // 1. 单体锁定引导线（仅在起手前 0.24s 或远程指向时显示，避免近战冲锋后留下一条从空框连出来的歧义线）
    const lineMesh = lineRef.current;
    if (lineMesh) {
      if (actorPos && coords.length === 1 && age < 0.26) {
        const tp = coords[0]!;
        TMP_A.set(actorPos[0], ARENA_DECK_Y + 0.08, actorPos[2]);
        TMP_B.set(tp[0], ARENA_DECK_Y + 0.08, tp[2]);
        TMP_DIR.subVectors(TMP_B, TMP_A);
        const len = TMP_DIR.length();
        if (len > 1.2) {
          TMP_DIR.divideScalar(len);
          TMP_QUAT.setFromUnitVectors(Z_AXIS, TMP_DIR);
          lineMesh.visible = true;
          lineMesh.position.copy(TMP_A);
          lineMesh.quaternion.copy(TMP_QUAT);
          lineMesh.scale.set(1, 1, len);
          assets.lineMat.color.set(
            isHelpful
              ? '#34d399'
              : spiritAction
                ? spiritAction.side === 'PLAYER'
                  ? '#6ee7b7'
                  : '#fb7185'
                : heroAction?.actionType === 'ULTIMATE_SKILL'
                  ? '#fde047'
                  : '#fb7185',
          );
          assets.lineMat.opacity = (1 - age / 0.26) * 0.72;
        } else {
          lineMesh.visible = false;
        }
      } else {
        lineMesh.visible = false;
      }
    }

    // 2. 群伤范围光域（2+ 目标时根据包围盒自动铺开横排/纵列/全体警示带）
    const aoeMesh = aoeRef.current;
    if (aoeMesh) {
      if (coords.length >= 2) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (const p of coords) {
          if (p[0] < minX) minX = p[0];
          if (p[0] > maxX) maxX = p[0];
          if (p[2] < minZ) minZ = p[2];
          if (p[2] > maxZ) maxZ = p[2];
        }
        const cx = (minX + maxX) * 0.5;
        const cz = (minZ + maxZ) * 0.5;
        const spanX = Math.max(2.1, maxX - minX + 2.1);
        const spanZ = Math.max(2.2, maxZ - minZ + 2.2);
        aoeMesh.visible = true;
        aoeMesh.position.set(cx, ARENA_DECK_Y + 0.055, cz);
        aoeMesh.scale.set(spanX, 1, spanZ);
        assets.aoeMat.color.set(isHelpful ? '#10b981' : '#f43f5e');
        assets.aoeMat.opacity = 0.2 + 0.1 * Math.sin(t * 12);
      } else {
        aoeMesh.visible = false;
      }
    }

    // 3. 每个受击/受治疗目标脚下锁定靶环 + 头顶跳动锁敌三角箭头
    for (let i = 0; i < MAX_MARKERS; i += 1) {
      const grp = markerRefs.current[i];
      const ret = reticleRefs.current[i];
      const ptr = pointerRefs.current[i];
      if (!grp || !ret || !ptr) continue;
      const coord = coords[i];
      if (!coord) {
        if (grp.visible) grp.visible = false;
        continue;
      }
      grp.visible = true;
      grp.position.set(coord[0], ARENA_DECK_Y + 0.06, coord[2]);
      ret.material = isHelpful ? assets.reticleAllyMat : assets.reticleEnemyMat;
      ptr.material = isHelpful ? assets.pointerAllyMat : assets.pointerEnemyMat;
      ret.rotation.y = t * 3.8;
      const pulse = 1.0 + 0.12 * Math.sin(t * 14);
      ret.scale.setScalar(pulse);
      ptr.position.y = 2.88 + Math.sin(t * 12) * 0.12;
      ptr.rotation.y = t * 4.5;
    }
  });

  return (
    <group name="battle-telegraph-layer">
      <mesh
        ref={lineRef}
        visible={false}
        geometry={assets.lineGeo}
        material={assets.lineMat}
        renderOrder={9}
        frustumCulled={false}
        dispose={null}
      />
      <mesh
        ref={aoeRef}
        visible={false}
        geometry={assets.aoeRectGeo}
        material={assets.aoeMat}
        renderOrder={8}
        frustumCulled={false}
        dispose={null}
      />
      {Array.from({ length: MAX_MARKERS }, (_, idx) => (
        <group
          key={`marker-${idx}`}
          ref={(el) => {
            markerRefs.current[idx] = el;
          }}
          visible={false}
        >
          <mesh
            ref={(el) => {
              reticleRefs.current[idx] = el;
            }}
            geometry={assets.reticleGeo}
            material={assets.reticleEnemyMat}
            renderOrder={10}
            dispose={null}
          />
          <mesh
            ref={(el) => {
              pointerRefs.current[idx] = el;
            }}
            geometry={assets.pointerGeo}
            material={assets.pointerEnemyMat}
            position={[0, 2.88, 0]}
            renderOrder={26}
            dispose={null}
          />
        </group>
      ))}
    </group>
  );
}
