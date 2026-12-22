import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  FloatingDrawer,
  ITEM_QUALITY_NAME_COLOR,
  ItemSlot,
  SealButton,
  StageShell,
  StatLine,
  ToggleSwitch,
} from '../ui/kit';

const KIT_DIR = path.resolve(__dirname, '../ui/kit');
const KIT_FILES = [
  'StageShell.tsx',
  'FloatingDrawer.tsx',
  'StatLine.tsx',
  'SealButton.tsx',
  'ItemSlot.tsx',
  'ToggleSwitch.tsx',
] as const;

describe('P8 统一轻透 UI 底座', () => {
  it('StageShell 提供安全区、单行标题、可访问页签与 48px 关闭/返回键', () => {
    const html = renderToStaticMarkup(
      <StageShell
        title="武将殿"
        subtitle="云海群英"
        tabs={[
          { key: 'overview', label: '总览' },
          { key: 'skills', label: '绝技', badge: 2 },
        ]}
        activeTab="overview"
        onTabChange={vi.fn()}
        onBack={vi.fn()}
        onClose={vi.fn()}
        resources={<span>灵玉 120</span>}
      >
        <p>舞台内容</p>
      </StageShell>,
    );

    expect(html).toContain('hud-safe');
    expect(html).toContain('武将殿');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('aria-label="返回武将殿"');
    expect(html).toContain('aria-label="关闭武将殿"');
    expect(html).toContain('h-[48px] w-[48px]');
    expect(html).toContain('舞台内容');
  });

  it('FloatingDrawer 渲染模态语义、受控宽度、侧边与底部操作区', () => {
    const html = renderToStaticMarkup(
      <FloatingDrawer
        open
        side="right"
        title="战前简报"
        width={360}
        onClose={vi.fn()}
        footer={<button type="button">出征</button>}
      >
        <p>敌将信息</p>
      </FloatingDrawer>,
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby=');
    expect(html).toContain('width:360px');
    expect(html).toContain('max-width:calc(100vw - 44px)');
    expect(html).toContain('aria-label="关闭战前简报"');
    expect(html).toContain('敌将信息');
    expect(html).toContain('出征');
  });

  it('StatLine 用符号、文字与颜色共同表达增减，并锁定数值字号', () => {
    const html = renderToStaticMarkup(
      <StatLine
        label="攻击"
        value="1,280"
        delta={{ direction: 'increase', value: '120' }}
      />,
    );

    expect(html).toContain('tabular-nums');
    expect(html).toContain('提升');
    expect(html).toContain('+');
    expect(html).toContain('120');
    expect(html).toContain('text-jade-300');
  });

  it('SealButton 在加载时保持禁用与忙状态，并暴露主操作高度', () => {
    const html = renderToStaticMarkup(
      <SealButton variant="primary" loading loadingLabel="出征中…">
        出征
      </SealButton>,
    );

    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('min-h-[52px]');
    expect(html).toContain('出征中…');
    expect(html).not.toContain('>出征<');
  });

  it('ItemSlot 将品质、强化、数量和选中态同时写入可访问名称', () => {
    const html = renderToStaticMarkup(
      <ItemSlot
        label="青龙偃月刀"
        imageSrc="/weapons/guan-dao.webp"
        quality="GOLD"
        enhancement={12}
        quantity={3}
        selected
      />,
    );

    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-label="青龙偃月刀，金品，强化加12，数量3"');
    expect(html).toContain('+12');
    expect(html).toContain('alt=""');
    expect(html).toContain('h-[64px] w-[64px]');
    expect(html).toContain('ring-gold-200/85');
    expect(html).not.toContain('>金<');
    expect(html).not.toContain('rotate-45');
    expect(ITEM_QUALITY_NAME_COLOR.GOLD).toBe('#f2d58f');
  });

  it('ToggleSwitch 使用 switch 语义且不产生原生表单控件', () => {
    const html = renderToStaticMarkup(
      <ToggleSwitch
        checked
        onCheckedChange={vi.fn()}
        label="锁定首条词条"
        description="洗练时保留该属性"
      />,
    );

    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('aria-describedby=');
    expect(html).toContain('min-h-[44px]');
    expect(html).not.toContain('<input');
  });

  it('全部底座组件遵守显式过渡、减少动态效果、无原生表单与无卡片套壳红线', () => {
    for (const file of KIT_FILES) {
      const source = fs.readFileSync(path.join(KIT_DIR, file), 'utf8');
      expect(source, `${file} 不得使用 transition-all`).not.toContain('transition-all');
      expect(source, `${file} 不得使用 transition: all`).not.toMatch(/transition:\s*all/);
      expect(source, `${file} 不得渲染原生输入框`).not.toContain('<input');
      expect(source, `${file} 不得渲染原生选择框`).not.toContain('<select');
      expect(source, `${file} 不得回退到 P5Card`).not.toContain('P5Card');
      expect(source, `${file} 字号必须显式使用 px，避免横屏根字号缩小`).not.toMatch(
        /\btext-(?:xs|sm|base|lg|xl)\b/,
      );
    }

    const drawerSource = fs.readFileSync(path.join(KIT_DIR, 'FloatingDrawer.tsx'), 'utf8');
    expect(drawerSource).toContain('useReducedMotion');
    expect(drawerSource).toContain("event.key === 'Escape'");
    expect(drawerSource).toContain("window.addEventListener('keydown', handleKeyDown, true)");
    expect(drawerSource).toContain('openDrawerStack');

    const sealSource = fs.readFileSync(path.join(KIT_DIR, 'SealButton.tsx'), 'utf8');
    expect(sealSource).toContain('motion-reduce:transition-none');
    expect(sealSource).toContain('min-h-[44px]');

    const toggleSource = fs.readFileSync(path.join(KIT_DIR, 'ToggleSwitch.tsx'), 'utf8');
    expect(toggleSource).toContain('motion-reduce:transition-none');
    expect(toggleSource).toContain('role="switch"');
  });
});
