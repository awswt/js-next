import { describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import { collectFxUrlsForProfiles, OriginalFxProPlayer } from '../scenes/battle/vfx/OriginalFxProPlayer';
import { getHeroVfxProfile } from '../scenes/battle/vfx/hero-vfx-profiles';
import { computeSafeUnityFxBounds, createUnityVfxController } from '../scenes/battle/vfx/UnityVfxRuntime';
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
    const profile = getHeroVfxProfile('hero_zhaoyun');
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
      getHeroVfxProfile('hero_zhaoyun'),
      getHeroVfxProfile('hero_zhaoyun'),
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
});
