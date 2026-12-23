import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import type { P97FestivalDrawResponse } from '@js/shared';
import { describe, expect, it } from 'vitest';
import {
  FestivalEventsPanel,
  createFestivalPanelSession,
  festivalPanelSessionReducer,
  festivalResultsForWave,
  rechargeTierActionState,
} from '../ui/panels/p97/FestivalEventsPanel';
import { Wp14bSocialEventsPanel } from '../ui/panels/wp14b/SocialEventsPanel';

describe('P9.7 WP17 节日活动客户端', () => {
  it('活动中心新增节日抽奖入口并展示三类原版奖池', () => {
    const panel = renderToStaticMarkup(<FestivalEventsPanel />);
    expect(panel).toContain('p97-festival-panel');
    expect(panel).toContain('周年庆典');
    expect(panel).toContain('春节祈福');
    expect(panel).toContain('圣诞雪夜');
    expect(panel).toContain('正在读取 11 张节日活动表');

    const social = renderToStaticMarkup(
      <Wp14bSocialEventsPanel initialTab="festivals" />,
    );
    expect(social).toContain('节日抽奖');
    expect(social).toContain('p97-festival-panel');
  });

  it('新增节日源码禁用旧 WebView 不兼容 CSS 与小字', () => {
    const root = path.resolve(__dirname, '..');
    const files = [
      path.join(root, 'ui/panels/p97/FestivalEventsPanel.tsx'),
      path.join(root, 'net/p97-festivals-api.ts'),
    ];
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8');
      expect(source).not.toContain('color-mix(');
      expect(source).not.toContain(':has(');
      expect(source).not.toMatch(/\d+(?:dvh|svh)/);
      expect(source).not.toContain('transition-all');
      expect(source).not.toMatch(/text-\[(?:9|10)px\]/);
      expect(source).not.toMatch(/\btext-(?:xs|sm|base|lg|xl)\b/);
    }
  });

  it('切换活动清空抽奖结果/忙碌/错误态，旧活动与旧波次结果不会串页', () => {
    const results: P97FestivalDrawResponse['results'] = [
      {
        itemId: 305,
        waveId: 3,
        title: '将领卡牌',
        rawRewards: [
          { treasureType: 0, amount: 2, label: '将领' },
        ],
        rewards: [],
      },
    ];
    let session = createFestivalPanelSession('festival_lottery');
    session = festivalPanelSessionReducer(session, {
      type: 'load-error',
      message: '旧活动错误',
    });
    session = festivalPanelSessionReducer(session, {
      type: 'action-start',
      eventKey: 'festival_lottery',
      key: 'draw:1',
    });
    session = festivalPanelSessionReducer(session, {
      type: 'draw-result',
      eventKey: 'festival_lottery',
      waveId: 3,
      results,
    });
    expect(festivalResultsForWave(session.lastResults, 'festival_lottery', 3)).toBe(results);
    expect(festivalResultsForWave(session.lastResults, 'festival_lottery', 4)).toEqual([]);
    expect(festivalResultsForWave(session.lastResults, 'christmas', 3)).toEqual([]);

    const switched = festivalPanelSessionReducer(session, {
      type: 'switch-event',
      eventKey: 'christmas',
    });
    expect(switched).toEqual({
      eventKey: 'christmas',
      lastResults: null,
      busyKey: null,
      loadError: null,
    });

    const staleResult = festivalPanelSessionReducer(switched, {
      type: 'draw-result',
      eventKey: 'festival_lottery',
      waveId: 3,
      results,
    });
    expect(staleResult.lastResults).toBeNull();

    const christmasBusy = festivalPanelSessionReducer(switched, {
      type: 'action-start',
      eventKey: 'christmas',
      key: 'draw:1',
    });
    const staleFinish = festivalPanelSessionReducer(christmasBusy, {
      type: 'action-finish',
      eventKey: 'festival_lottery',
      key: 'draw:1',
    });
    expect(staleFinish.busyKey).toBe('draw:1');
    const finished = festivalPanelSessionReducer(christmasBusy, {
      type: 'action-finish',
      eventKey: 'christmas',
      key: 'draw:1',
    });
    expect(finished.busyKey).toBeNull();
  });

  it('圣诞累充宝箱按钮由服务端窗口与档位状态共同门控', () => {
    expect(
      rechargeTierActionState(false, {
        claimable: true,
        unlocked: true,
        claimed: false,
      }),
    ).toEqual({ disabled: true, label: '活动未开放' });
    expect(
      rechargeTierActionState(true, {
        claimable: true,
        unlocked: true,
        claimed: false,
      }),
    ).toEqual({ disabled: false, label: '领取' });
    expect(
      rechargeTierActionState(true, {
        claimable: false,
        unlocked: false,
        claimed: false,
      }),
    ).toEqual({ disabled: true, label: '未解锁' });
    expect(
      rechargeTierActionState(true, {
        claimable: false,
        unlocked: true,
        claimed: false,
      }),
    ).toEqual({ disabled: true, label: '暂不可领' });
    expect(
      rechargeTierActionState(true, {
        claimable: false,
        unlocked: true,
        claimed: true,
      }),
    ).toEqual({ disabled: true, label: '已领取' });
  });
});
