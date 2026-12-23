import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { Wp14bSocialEventsPanel } from '../ui/panels/wp14b/SocialEventsPanel';
import { WelfarePanel } from '../ui/panels/WelfarePanel';
import { useUiStore } from '../stores/ui-store';

describe('WP14B 社交/活动中心客户端入口', () => {
  beforeEach(() => {
    useUiStore.setState({ modalStack: [], toasts: [] });
  });

  it('活动中心默认渲染活动一览、服务端窗口与每日排行入口', () => {
    const html = renderToStaticMarkup(<Wp14bSocialEventsPanel />);
    expect(html).toContain('仙缘社交 · 活动中心');
    expect(html).toContain('活动中心');
    expect(html).toContain('节日抽奖');
    expect(html).toContain('好友社交');
    expect(html).toContain('频道私聊');
    expect(html).toContain('友情抽奖');
    expect(html).toContain('服务端时钟与活动窗口');
    expect(html).toContain('活动一览');
    expect(html).toContain('每日排行结算');
    expect(html).toContain('查看全部');
  });

  it('好友、私聊与友情抽奖页签均可独立打开并展示简化完整 UI', () => {
    const friends = renderToStaticMarkup(
      <Wp14bSocialEventsPanel initialTab="friends" />,
    );
    expect(friends).toContain('好友与关系');
    expect(friends).toContain('好友动态');
    expect(friends).toContain('输入玩家 ID 关注');
    expect(friends).toContain('发现玩家');

    const chat = renderToStaticMarkup(<Wp14bSocialEventsPanel initialTab="chat" />);
    expect(chat).toContain('表情码');
    expect(chat).toContain('当前频道暂无消息');
    expect(chat).toContain('限频：');

    const lottery = renderToStaticMarkup(
      <Wp14bSocialEventsPanel initialTab="lottery" />,
    );
    expect(lottery).toContain('当前友情点');
    expect(lottery).toContain('友情奖池等级');
    expect(lottery).toContain('友情宝箱');
    expect(lottery).toContain('升级宝箱');
  });

  it('仙缘礼册提供直达入口，ui-store 与 ModalHost 已接入全屏面板', () => {
    const welfareHtml = renderToStaticMarkup(<WelfarePanel />);
    expect(welfareHtml).toContain('data-testid="welfare-open-wp14b"');
    expect(welfareHtml).toContain('社交活动');

    useUiStore.getState().openModal({ type: 'wp14b-social', initialTab: 'events' });
    expect(useUiStore.getState().modalStack[0]).toMatchObject({
      type: 'wp14b-social',
      initialTab: 'events',
    });
    expect(useUiStore.getState().gameplayMenuOpen).toBe(false);

    const root = path.resolve(__dirname, '..');
    const modalHost = fs.readFileSync(path.join(root, 'ui/overlays/ModalHost.tsx'), 'utf8');
    expect(modalHost).toContain('Wp14bSocialEventsPanel');
    expect(modalHost).toContain("case 'wp14b-social'");
    expect(modalHost).toContain("'wp14b-social'");
  });

  it('新增客户端源码遵守 Android WebView Chrome 110 与排版红线', () => {
    const root = path.resolve(__dirname, '..');
    const files = [
      path.join(root, 'ui/panels/wp14b/SocialEventsPanel.tsx'),
      path.join(root, 'net/wp14b-social-events-api.ts'),
    ];
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8');
      expect(source, `${file} 禁止 color-mix`).not.toContain('color-mix(');
      expect(source, `${file} 禁止 :has`).not.toContain(':has(');
      expect(source, `${file} 禁止 dvh`).not.toMatch(/\d+(?:dvh|svh)/);
      expect(source, `${file} 禁止 transition-all`).not.toContain('transition-all');
      expect(source, `${file} 禁止蚂蚁字`).not.toMatch(/text-\[(?:9|10)px\]/);
      expect(source, `${file} 禁止随根字号缩放`).not.toMatch(
        /\btext-(?:xs|sm|base|lg|xl)\b/,
      );
    }
  });
});
