import { describe, expect, it, vi } from 'vitest';
import {
  AnimationClip,
  BoxGeometry,
  DataTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  RGBAFormat,
  VectorKeyframeTrack,
} from 'three';
import { collectFxUrlsForProfiles, OriginalFxProPlayer } from '../scenes/battle/vfx/OriginalFxProPlayer';
import { getHeroVfxProfile } from '../scenes/battle/vfx/hero-vfx-profiles';
import {
  computeSafeUnityFxBounds,
  createUnityVfxController,
  prebakeUnityNodeTracks,
} from '../scenes/battle/vfx/UnityVfxRuntime';
import { VfxIsolationBoundary } from '../scenes/battle/VfxIsolationBoundary';

describe('战斗特效缺席时的容错', () => {
  it('烘焙粒子 GLB 无法加载/未就绪时，生成绝技、普通特效与每帧更新都不抛异常', async () => {
    const player = new OriginalFxProPlayer();
    const profile = getHeroVfxProfile('hero_gen_1208');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      expect(() => player.spawnNormal(profile, 0, 0, 0, 0, 1, 0)).not.toThrow();
      expect(() => player.spawnUlt(profile, 0, 0, 0, 1, 0, 1, 0, 1)).not.toThrow();
      expect(() => player.update(0.016)).not.toThrow();

      // 让尚未加载完成的粒子请求走完失败回调，再确认更新循环仍安全。
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(warn).toHaveBeenCalled();
      expect(() => player.update(0.016)).not.toThrow();
      player.dispose();
      expect(() => player.update(0.016)).not.toThrow();
    } finally {
      warn.mockRestore();
    }
  });

  it('dispose 后再触发生成也安全返回，不创建悬挂加载任务', () => {
    const player = new OriginalFxProPlayer();
    const profile = getHeroVfxProfile('hero_gen_69');
    player.dispose();

    expect(() => player.spawnNormal(profile, 0, 0, 0, 0, 1)).not.toThrow();
    expect(() => player.spawnUlt(profile, 0, 0, 0, 1, 1, 1, 0, 1)).not.toThrow();
    expect(() => player.update(0.016)).not.toThrow();
  });

  it('VfxIsolationBoundary 仅在特效子树异常时返回空渲染，正常时透传子节点', () => {
    const boundary = new VfxIsolationBoundary({ children: 'battle-hud' });
    expect(boundary.render()).toBe('battle-hud');

    Object.assign(boundary.state, VfxIsolationBoundary.getDerivedStateFromError());
    expect(boundary.render()).toBeNull();
  });

  it('collectFxUrlsForProfiles 仅收集本场参战武将所需特效并去重，远少于全量 32 个 GLB', () => {
    const profiles = [
      getHeroVfxProfile('hero_main'),
      getHeroVfxProfile('hero_gen_69'),
      getHeroVfxProfile('hero_gen_69'),
    ];
    const urls = collectFxUrlsForProfiles(profiles);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.length).toBeLessThanOrEqual(6);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it('computeSafeUnityFxBounds 过滤 MCamera_16_9 过场摄像机子树与极端离群坐标', () => {
    const root = new Group();
    const mainMesh = new Mesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial());
    mainMesh.name = 'main_fx';
    root.add(mainMesh);

    const camRig = new Group();
    camRig.name = 'MCamera_16_9';
    const camDummy = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    camDummy.position.set(-200, 200, 200);
    camRig.add(camDummy);
    root.add(camRig);

    const outlier = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    outlier.name = 'broken_outlier';
    outlier.position.set(1e6, 0, 0);
    root.add(outlier);

    const bounds = computeSafeUnityFxBounds(root);
    expect(bounds.maxDim).toBeCloseTo(2, 3);
    expect(Math.abs(bounds.center.x)).toBeLessThan(0.01);
  });

  it('createUnityVfxController 支持 keepSolid 实体保护及安全更新/释放', () => {
    const root = new Group();
    const mat = new MeshBasicMaterial({ color: 0xffffff });
    mat.name = 'SceneWallMat';
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), mat);
    mesh.name = 'wall';
    root.add(mesh);

    const ctrl = createUnityVfxController(
      root,
      {
        mainClip: 'idle',
        clips: [{ name: 'idle', duration: 1.0, floatCurves: [] }],
        materials: { SceneWallMat: { shader: 'Diffuse', isAdditive: false } },
      },
      { keepSolid: true },
    );
    expect(mesh.material).toBe(mat);
    expect(() => ctrl.bakeNodeTracks(null, [])).not.toThrow();
    expect(() => ctrl.update(0.25, null, true)).not.toThrow();
    expect(() => ctrl.dispose()).not.toThrow();
  });

  it('createUnityVfxController 隐藏无贴图的 DefaultMaterial、*-Default 及丢失主贴图的 AlphaTest 网格', () => {
    const root = new Group();
    const mk = (name: string, matName: string) => {
      const m = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0xffffff }));
      m.name = name;
      (m.material as MeshBasicMaterial).name = matName;
      root.add(m);
      return m;
    };
    const defaultMesh = mk('emitter_ball', 'DefaultMaterial');
    const defaultSuffixMesh = mk('emitter_axe', 'DefaultMaterial.001');
    const dashDefaultMesh = mk('broken_geo', 'dujiandi-Default');
    const lostAlphaTestMesh = mk('sn_ani_xiancao', 'ydsn_cao');

    const ctrl = createUnityVfxController(root, {
      mainClip: 'idle',
      clips: [{ name: 'idle', duration: 1.0, floatCurves: [] }],
      materials: {
        ydsn_cao: { shader: 'AlphaTest-Diffuse', isAdditive: false },
      },
    });
    expect(defaultMesh.visible).toBe(false);
    expect(defaultSuffixMesh.visible).toBe(false);
    expect(dashDefaultMesh.visible).toBe(false);
    expect(lostAlphaTestMesh.visible).toBe(false);
    ctrl.dispose();
  });

  it('prebakeUnityNodeTracks 在局部空间按 30fps 预烘焙轨迹且不污染源场景，支持复用与 reset', () => {
    const srcRoot = new Group();
    const prefab = new Group();
    prefab.name = 'vfx_prefab_root';
    const emitter = new Group();
    emitter.name = 'fx_emitter';
    emitter.position.set(1, 2, 3);
    prefab.add(emitter);
    srcRoot.add(prefab);

    const clip = new AnimationClip('play', 1.0, [
      new VectorKeyframeTrack('fx_emitter.position', [0, 1], [1, 2, 3, 4, 5, 6]),
    ]);
    const meta = {
      mainClip: 'play',
      clips: [{ name: 'play', duration: 1.0, floatCurves: [] }],
      particleSystems: [
        {
          path: 'fx_emitter',
          delay: 0,
          length: 0.5,
          init: { maxNum: 10, lifetime: { k: 0.4 }, speed: { k: 1 }, size: { k: 0.5 } },
          emission: { enabled: true, rate: { k: 10 } },
        },
      ],
    };

    const prebaked = prebakeUnityNodeTracks(srcRoot, [clip], meta);
    expect(prebaked.sampleFps).toBe(30);
    const track = prebaked.tracksByPath.get('fx_emitter');
    expect(track).toBeDefined();
    // delay=0, length=0.5, lifetime=0.4 → loopEnd=0.9s，30fps 下采样 ceil(0.9*30)+1 = 28 帧
    expect(track!.pos.length).toBe(Math.ceil(prebaked.loopEnd * 30) + 1);
    // 源场景节点未被烘焙修改
    expect(emitter.position.x).toBe(1);
    expect(emitter.position.y).toBe(2);
    expect(emitter.position.z).toBe(3);

    const wrapper = new Group();
    const inst = srcRoot.clone(true);
    wrapper.add(inst);
    wrapper.position.set(10, 0, -5);
    const ctrl = createUnityVfxController(inst, meta, { prebakedTracks: prebaked });
    wrapper.add(ctrl.fxGroup);
    expect(() => ctrl.update(0.25, null, true)).not.toThrow();
    expect(() => ctrl.reset()).not.toThrow();
    // 池化重定位后继续更新仍安全
    wrapper.position.set(-8, 1, 4);
    expect(() => ctrl.update(0.5, null, true)).not.toThrow();
    ctrl.dispose();
  });

  it('createUnityVfxController 贴图复用与浅克隆均不递增 source.version（避免 GPU 重传）', () => {
    const texA = new DataTexture(new Uint8Array(16), 2, 2, RGBAFormat);
    const texB = new DataTexture(new Uint8Array(16), 2, 2, RGBAFormat);
    const verA0 = texA.source.version;
    const verB0 = texB.source.version;

    const root = new Group();
    const prefab = new Group();
    prefab.name = 'vfx_prefab_root';
    root.add(prefab);

    const matA = new MeshBasicMaterial({ map: texA });
    matA.name = 'StaticMat';
    const meshA = new Mesh(new BoxGeometry(1, 1, 1), matA);
    meshA.name = 'mesh_static';
    prefab.add(meshA);

    const matB = new MeshBasicMaterial({ map: texB });
    matB.name = 'ScrollMat';
    const meshB = new Mesh(new BoxGeometry(1, 1, 1), matB);
    meshB.name = 'mesh_scroll';
    prefab.add(meshB);

    const ctrl = createUnityVfxController(root, {
      mainClip: 'idle',
      clips: [
        {
          name: 'idle',
          duration: 1.0,
          floatCurves: [{ path: 'mesh_scroll', attr: '_MainTex.offset.x', keys: [[0, 0], [1, 1]] }],
        },
      ],
      materials: {
        StaticMat: { shader: 'Particles/Additive', isAdditive: true },
        ScrollMat: { shader: 'Particles/Additive', isAdditive: true },
      },
    });

    // 无 UV 动画曲线与默认 repeat/offset：直接共享原贴图句柄，零克隆
    expect((meshA.material as MeshBasicMaterial).map).toBe(texA);
    // 有 UV 动画曲线：浅克隆句柄共享底层 source，绝不递增 source.version 触发 gl.texImage2D
    const scrollMap = (meshB.material as MeshBasicMaterial).map!;
    expect(scrollMap).not.toBe(texB);
    expect(scrollMap.source).toBe(texB.source);
    expect(texA.source.version).toBe(verA0);
    expect(texB.source.version).toBe(verB0);
    ctrl.dispose();
    texA.dispose();
    texB.dispose();
  });
});
