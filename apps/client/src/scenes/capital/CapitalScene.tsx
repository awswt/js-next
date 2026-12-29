import { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas, useThree, type GLProps, type RootState } from '@react-three/fiber';
import { PCFShadowMap } from 'three';
import { isBuildingUnlocked, type CapitalMonster, type CapitalMonstersResponse } from '@js/shared';
import { disposeObject3D } from '../../assets/asset-registry';
import { disposeProceduralModels } from '../../assets/procedural-meshes';
import { disposeProceduralTextures } from '../../assets/procedural-textures';
import { capitalMonstersApi } from '../../net/capital-monsters-api';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import {
  openCapitalMonstersModal,
  publishCapitalMonsters,
  subscribeCapitalMonsters,
} from '../../ui/panels/capital/capital-monsters-bus';
import { CapitalMonsterEntryButton } from '../../ui/panels/capital/CapitalMonsterEntryButton';
import { createGameRenderer } from '../renderer-factory';
import { BuildingNode, BuildingRingsLayer } from './BuildingNode';
import { CapitalLandmarksLayer } from './CapitalLandmarksLayer';
import { CapitalMonsterBubbles } from './CapitalMonsterBubbles';
import { CapitalMonstersLayer } from './CapitalMonstersLayer';
import { CapitalOriginalFxLayer } from './CapitalOriginalFxLayer';
import { CameraRig } from './CameraRig';
import { CelestialWonders } from './CelestialWonders';
import { CityEventNode } from './CityEventNode';
import { CloudSea } from './CloudSeaShader';
import { FloatingIsland, FloatingWorld } from './FloatingIsland';
import { disposeSharedCapitalResources } from './capital-batch';
import { BUILDING_LAYOUT, CAMERA_FAR, CAMERA_FOV, CAMERA_NEAR } from './layout';
import { PostEffects } from './PostEffects';
import { SceneLighting } from './SceneLighting';
import { SkyDome } from './SkyDome';
import { Wp12CityLayer } from './Wp12CityLayer';
import { BubbleProjector, WorldBubbleLayer } from './world-bubbles';

export interface CapitalSceneProps {
  onReady?: () => void;
  /** 进入战斗或观战时暂停主城渲染循环，但保留 WebGL 上下文与全部已编译资源，回城零重建。 */
  paused?: boolean;
}

// 兼容旧引用：HUD 入口按钮从独立文件导出（便于单测渲染真实按钮）
export { CapitalMonsterEntryButton };

/** 低角度电影级广角仰拍初始机位：白玉长阶蜿蜒入云，九柱盘龙主殿高耸凌霄且顶部留足呼吸感。 */
const CAMERA_CONFIG = {
  position: [0, 7.55, 22.2] as [number, number, number],
  fov: CAMERA_FOV,
  near: CAMERA_NEAR,
  far: CAMERA_FAR,
};

/**
 * 渲染器适配：把 R3F 传入的 defaultProps 交给项目统一的 createGameRenderer，
 * 保留 WebGL2 基线（ACESFilmic、PCFShadowMap、sRGB 输出）并强制不透明画布。
 */
const createRenderer: GLProps = (defaultProps) => {
  const canvas = defaultProps.canvas;
  return createGameRenderer({
    ...defaultProps,
    alpha: false,
    antialias: true,
    canvas: canvas instanceof HTMLCanvasElement ? canvas : undefined,
  });
};

/**
 * Canvas 内部清理：真正卸载时先释放场景图中的几何体/材质/贴图，再清空程序化共享模型缓存。
 * StrictMode 下开发环境会「挂载→卸载→再挂载」模拟一次卸载，因此延迟到下一个宏任务执行，
 * 若组件已重新挂载（aliveRef 复位为 true）则取消释放，避免提前 dispose 共享几何体。
 */
function SceneDisposal() {
  const scene = useThree((state) => state.scene);
  const aliveRef = useRef(false);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      window.setTimeout(() => {
        if (aliveRef.current) return;
        disposeObject3D(scene);
        disposeSharedCapitalResources();
        disposeProceduralModels();
        disposeProceduralTextures();
      }, 0);
    };
  }, [scene]);

  return null;
}

/**
 * 主城浮空岛场景（CapitalScene）。
 * 外层只订阅 quality 与 snapshot；未登录 / 加载中 snapshot 为 null 时仍渲染完整的岛体、云海、灯光与相机。
 */
export function CapitalScene({ onReady, paused = false }: CapitalSceneProps) {
  const quality = useUiStore((state) => state.quality);
  const snapshot = usePlayerStore((state) => state.snapshot);

  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const readyFiredRef = useRef(false);

  const handleCreated = useCallback((state: RootState) => {
    const gl = state.gl;
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = PCFShadowMap;
    if (readyFiredRef.current) return;
    readyFiredRef.current = true;
    onReadyRef.current?.();
  }, []);

  const playerLevel = snapshot?.player?.level ?? 1;
  const playerId = snapshot?.player?.id ?? null;
  const buildings = (snapshot?.buildings ?? []).filter((b) =>
    isBuildingUnlocked(b.buildingType, playerLevel),
  );
  const activeEvents = (snapshot?.events ?? []).filter((event) => event.status === 'ACTIVE');

  // Wave 6C · T6C-3 主城清剿怪物：名单与 3D 标记均来自服务端权威接口（GET /capital/monsters）
  const [monsterState, setMonsterState] = useState<CapitalMonstersResponse | null>(null);
  const monstersAliveRef = useRef(true);
  useEffect(() => {
    monstersAliveRef.current = true;
    return () => {
      monstersAliveRef.current = false;
    };
  }, []);
  useEffect(() => {
    // 未登录或进入战斗（paused）时不拉取；回到主城（paused=false）时重新拉取以覆盖跨日刷新
    if (!playerId || paused) return undefined;
    let cancelled = false;
    capitalMonstersApi
      .list()
      .then((response) => {
        if (cancelled || !monstersAliveRef.current) return;
        setMonsterState(response);
        // 广播给气泡/其它订阅者（与 3D 层同源）
        publishCapitalMonsters(response.monsters);
      })
      .catch(() => {
        // 名单拉取失败不阻塞主城渲染；面板打开时会自行请求并展示错误态
      });
    return () => {
      cancelled = true;
    };
  }, [playerId, paused]);

  // 面板（ModalHost 内的 capital-monsters）刷新/战斗/清剿后把最新名单广播回来，同步 3D 怪物标记与气泡
  useEffect(
    () =>
      subscribeCapitalMonsters((next) => {
        if (!monstersAliveRef.current) return;
        setMonsterState((prev) => (prev ? { ...prev, monsters: [...next] } : prev));
      }),
    [],
  );

  const monsters: readonly CapitalMonster[] = monsterState?.monsters ?? [];
  const openMonsterPanel = useCallback(() => {
    openCapitalMonstersModal();
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#1e3a63]">
      <Canvas
        className="h-full w-full"
        frameloop={paused ? 'never' : 'always'}
        dpr={[1, 2]}
        gl={createRenderer}
        camera={CAMERA_CONFIG}
        onCreated={handleCreated}
      >
        <SceneDisposal />

        {/* 电影级破晓晨雾空气透视（暖烟青蓝渐融天际） */}
        <color attach="background" args={['#527aa8']} />
        <fog attach="fog" args={['#7ba0c4', 44, 152]} />

        <CameraRig />
        {/* 必须排在 CameraRig 之后：同一帧内先更新相机，再把气泡锚点投影为屏幕坐标 */}
        <BubbleProjector />
        <SceneLighting quality={quality} />
        <SkyDome />
        <CloudSea />

        <FloatingWorld>
          <FloatingIsland />
          <CelestialWonders />
          {buildings.map((building) => (
            <BuildingNode
              key={building.buildingType}
              building={building}
              position={BUILDING_LAYOUT[building.buildingType]}
              showRing={false}
            />
          ))}
          <BuildingRingsLayer buildings={buildings} />
          <CapitalOriginalFxLayer buildings={buildings} />
          <CapitalLandmarksLayer />
          <Wp12CityLayer />
          {activeEvents.map((event) => (
            <CityEventNode key={event.id} event={event} />
          ))}
          {/* 主城清剿怪物 3D 标记（位置取自原表 building_monsters 坐标） */}
          <CapitalMonstersLayer monsters={monsters} onSelect={openMonsterPanel} />
        </FloatingWorld>

        {/* 按画质重挂载：saver 档不渲染 composer，由 renderer 自带 ACESFilmic 直接输出 */}
        <PostEffects key={quality} quality={quality} />
      </Canvas>

      {/* DOM 气泡层（名称/倒计时/收菜/事件按钮）：暂停/切战斗时卸载，避免内联 visibility/pointer-events 穿透与后台倒计时重渲染 */}
      {!paused ? <WorldBubbleLayer buildings={buildings} events={activeEvents} /> : null}
      {/* 主城怪物气泡层：与事件气泡同策略，暂停/切战斗时卸载 */}
      {!paused ? <CapitalMonsterBubbles monsters={monsters} onSelect={openMonsterPanel} /> : null}

      {/* 主城驱怪 HUD 入口：面板未开时也可直达（覆盖自己被击败怪物与好友助战） */}
      {playerId && !paused ? (
        <div className="pointer-events-none absolute right-3 top-3 z-20">
          <CapitalMonsterEntryButton activeCount={monsters.filter((m) => m.status === 'active').length} />
        </div>
      ) : null}
    </div>
  );
}

export default CapitalScene;
