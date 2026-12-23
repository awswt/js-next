import { describe, expect, it, vi } from 'vitest';
import { collectFxUrlsForProfiles, OriginalFxProPlayer } from '../scenes/battle/vfx/OriginalFxProPlayer';
import { getHeroVfxProfile } from '../scenes/battle/vfx/hero-vfx-profiles';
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
});
