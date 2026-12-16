import { useCallback, useEffect, useRef } from 'react';
import { Canvas, useThree, type GLProps, type RootState } from '@react-three/fiber';
import { PCFShadowMap } from 'three';
import { disposeObject3D } from '../../assets/asset-registry';
import { disposeProceduralModels } from '../../assets/procedural-meshes';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { createGameRenderer } from '../renderer-factory';
import { BuildingNode } from './BuildingNode';
import { CameraRig } from './CameraRig';
import { CityEventNode } from './CityEventNode';
import { CloudSea } from './CloudSeaShader';
import { FloatingIsland, FloatingWorld } from './FloatingIsland';
import { BUILDING_LAYOUT } from './layout';
import { PostEffects } from './PostEffects';
import { SceneLighting } from './SceneLighting';
import { SkyDome } from './SkyDome';
import { BubbleProjector, WorldBubbleLayer } from './world-bubbles';

export interface CapitalSceneProps {
  onReady?: () => void;
}

const CAMERA_CONFIG = {
  position: [0, 14.5, 20] as [number, number, number],
  fov: 38,
  near: 0.1,
  far: 180,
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
        disposeProceduralModels();
      }, 0);
    };
  }, [scene]);

  return null;
}

/**
 * 主城浮空岛场景（CapitalScene）。
 * 外层只订阅 quality 与 snapshot；未登录 / 加载中 snapshot 为 null 时仍渲染完整的岛体、云海、灯光与相机。
 */
export function CapitalScene({ onReady }: CapitalSceneProps) {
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

  const buildings = snapshot?.buildings ?? [];
  const activeEvents = (snapshot?.events ?? []).filter((event) => event.status === 'ACTIVE');

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#071f27]">
      <Canvas
        className="h-full w-full"
        dpr={[1, 2]}
        gl={createRenderer}
        camera={CAMERA_CONFIG}
        onCreated={handleCreated}
      >
        <SceneDisposal />

        {/* 深青墨色背景与同色系雾，突出云海与金色灯火 */}
        <color attach="background" args={['#071f27']} />
        <fog attach="fog" args={['#0a2731', 38, 125]} />

        <CameraRig />
        {/* 必须排在 CameraRig 之后：同一帧内先更新相机，再把气泡锚点投影为屏幕坐标 */}
        <BubbleProjector />
        <SceneLighting quality={quality} />
        <SkyDome />
        <CloudSea />

        <FloatingWorld>
          <FloatingIsland />
          {buildings.map((building) => (
            <BuildingNode
              key={building.buildingType}
              building={building}
              position={BUILDING_LAYOUT[building.buildingType]}
            />
          ))}
          {activeEvents.map((event) => (
            <CityEventNode key={event.id} event={event} />
          ))}
        </FloatingWorld>

        {/* 按画质重挂载：saver 档不渲染 composer，由 renderer 自带 ACESFilmic 直接输出 */}
        <PostEffects key={quality} quality={quality} />
      </Canvas>

      {/* DOM 气泡层（名称/倒计时/收菜/事件按钮）：与 HUD 同处主 React 根，由 BubbleProjector 每帧直写 transform */}
      <WorldBubbleLayer buildings={buildings} events={activeEvents} />
    </div>
  );
}

export default CapitalScene;
