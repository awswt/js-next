import { memo, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { BattleSide } from '@js/shared';
import type { QualityLevel } from '../../stores/ui-store';
import {
  loadNormalizedCapitalGlb,
} from '../capital/creature-glb-cache';
import {
  disposeBeastRuntimeResources,
  stabilizeBeastMaterials,
} from '../capital/beast-roster';
import type { PlaybackClockState } from './BattleUnitNode';
import {
  SPIRIT_BEAST_FALLBACK_URL,
  spiritBeastModelUrl,
  spiritMountWorldPosition,
} from './spirit-beast-assets';

export interface SpiritBeastNodeProps {
  side: BattleSide;
  beastId?: number;
  modelName?: string | null;
  quality?: QualityLevel;
  playbackSpeed?: number;
  clockRef: MutableRefObject<PlaybackClockState>;
}

interface LoadedSpiritModel {
  root: THREE.Group;
  animations: THREE.AnimationClip[];
}

/**
 * 战斗回放灵兽 3D 节点（纯只读可视化）：
 * - 灵兽常驻己方阵后挂点待机；当导演推进到本方 spiritActions 帧时，播放攻击动作 + 蓄势脉冲；
 * - 模型懒加载自原版 batch_04 压缩 GLB，失败时回退既有原版白虎，再失败则静默隐藏（不阻断战斗回放）。
 */
export const SpiritBeastNode = memo(function SpiritBeastNode({
  side,
  beastId,
  modelName,
  quality = 'balanced',
  playbackSpeed = 1,
  clockRef,
}: SpiritBeastNodeProps) {
  const [loaded, setLoaded] = useState<LoadedSpiritModel | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const idleActionRef = useRef<THREE.AnimationAction | null>(null);
  const castActionRef = useRef<THREE.AnimationAction | null>(null);
  const pulseRef = useRef(0);
  const lastTokenRef = useRef(-1);
  const groupRef = useRef<THREE.Group>(null);
  const castRemainingRef = useRef(0);
  const castRestoredRef = useRef(true);

  const primaryUrl = useMemo(
    () => spiritBeastModelUrl(beastId, modelName, quality),
    [beastId, modelName, quality],
  );

  useEffect(() => {
    let cancelled = false;
    let instanceRoot: THREE.Object3D | null = null;
    let instanceMixer: THREE.AnimationMixer | null = null;
    let ownedMaterials: readonly THREE.Material[] = [];
    setLoaded(null);

    const load = async (url: string): Promise<LoadedSpiritModel | null> => {
      const first = await loadNormalizedCapitalGlb(url, {
        targetSize: 3.1,
        fitAxis: 'max',
        groundY: false,
        castShadow: false,
        receiveShadow: false,
        batchStatic: false,
        activeAnimationPattern: /stand|idle|attack/i,
      });
      if (first) return { root: first.root, animations: first.animations };
      if (url === SPIRIT_BEAST_FALLBACK_URL) return null;
      const fallback = await loadNormalizedCapitalGlb(SPIRIT_BEAST_FALLBACK_URL, {
        targetSize: 2.5,
        fitAxis: 'footprint',
        groundY: true,
        castShadow: false,
        receiveShadow: false,
        batchStatic: false,
        activeAnimationPattern: /stand|idle|attack/i,
      });
      return fallback ? { root: fallback.root, animations: fallback.animations } : null;
    };

    void load(primaryUrl).then((model) => {
      if (cancelled || !model) return;
      ownedMaterials = stabilizeBeastMaterials(model.root);
      instanceRoot = model.root;
      const mixer = new THREE.AnimationMixer(model.root);
      instanceMixer = mixer;
      mixerRef.current = mixer;
      const idleClip =
        model.animations.find((clip) => /stand|idle/i.test(clip.name)) ?? model.animations[0];
      if (idleClip) {
        const action = mixer.clipAction(idleClip);
        action.loop = THREE.LoopRepeat;
        action.play();
        idleActionRef.current = action;
      }
      const castClip = model.animations.find((clip) => /attack01|attack/i.test(clip.name));
      if (castClip) {
        const action = mixer.clipAction(castClip);
        action.loop = THREE.LoopOnce;
        action.clampWhenFinished = true;
        castActionRef.current = action;
      }
      setLoaded(model);
    });

    return () => {
      cancelled = true;
      idleActionRef.current = null;
      castActionRef.current = null;
      mixerRef.current = null;
      disposeBeastRuntimeResources({
        root: instanceRoot,
        mixer: instanceMixer,
        ownedMaterials,
      });
    };
  }, [primaryUrl]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const speed = Math.max(0.5, Math.min(3, playbackSpeed));
    const clock = clockRef.current;
    mixerRef.current?.update(dt * speed);

    const active = clock.activeSpiritAction;
    if (active && active.side === side && clock.triggerToken !== lastTokenRef.current) {
      lastTokenRef.current = clock.triggerToken;
      pulseRef.current = 1;
      const cast = castActionRef.current;
      if (cast) {
        cast.reset();
        cast.setEffectiveWeight(1);
        cast.play();
        idleActionRef.current?.fadeOut(0.08);
        castRemainingRef.current = 0.52 / speed;
        castRestoredRef.current = false;
      }
    }
    if (!castRestoredRef.current) {
      castRemainingRef.current -= dt;
      if (castRemainingRef.current <= 0) {
        castRestoredRef.current = true;
        castActionRef.current?.fadeOut(0.14);
        idleActionRef.current?.reset().fadeIn(0.14).play();
      }
    }
    pulseRef.current = Math.max(0, pulseRef.current - dt * 2.4);

    const group = groupRef.current;
    if (group) {
      const [mx, my, mz] = spiritMountWorldPosition(side);
      const t = state.clock.elapsedTime;
      const breathe = Math.sin(t * 1.55 + (side === 'PLAYER' ? 0 : 1.7)) * 0.08;
      group.position.set(mx, my + 2.05 + breathe, mz);
      group.rotation.y = side === 'PLAYER' ? Math.PI / 2 : -Math.PI / 2;
      const pulse = pulseRef.current;
      const scale = 1 + pulse * 0.12 + Math.sin(t * 2.1) * 0.012;
      group.scale.setScalar(scale);
    }
  });

  if (!loaded) return null;
  return (
    <group ref={groupRef} name={`spirit-beast-${side}`} userData={{ side, beastId, modelName }}>
      <primitive object={loaded.root} />
    </group>
  );
});
