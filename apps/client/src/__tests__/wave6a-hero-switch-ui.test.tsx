import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { HeroSwitchPreviewResponse } from '@js/shared';
import { buildHeroSwitchRequest, heroSwitchApi } from '../net/hero-switch-api';
import {
  HeroSwitchCompareView,
  isHeroSwitchConfirmDisabled,
} from '../ui/panels/hero-switch/HeroSwitchModal';

const PREVIEW: HeroSwitchPreviewResponse = {
  heroA: {
    before: {
      heroId: 'instance-a-001',
      templateId: 'hero_gen_1208',
      name: '关羽',
      level: 40,
      exp: 1250,
      star: 3,
      soul: {
        soulLevel: 8,
        soulExp: 200,
        blue: 10,
        purple: 5,
        orange: 2,
        red: 1,
        skillPoints: 3,
        gatherLevel: 2,
      },
      equipmentCount: 4,
      equipmentIds: ['eq-a-1'],
      amuletId: 'amulet-instance-secret-a',
      artifactId: 'artifact-instance-secret-a',
      formationSlots: [1],
      combatPower: 5200,
    },
    after: {
      heroId: 'instance-a-001',
      templateId: 'hero_gen_1208',
      name: '关羽',
      level: 68,
      exp: 4800,
      star: 5,
      soul: {
        soulLevel: 2,
        soulExp: 40,
        blue: 3,
        purple: 1,
        orange: 0,
        red: 0,
        skillPoints: 0,
        gatherLevel: 1,
      },
      equipmentCount: 2,
      equipmentIds: ['eq-b-1'],
      amuletId: 'amulet-instance-secret-b',
      artifactId: 'artifact-instance-secret-b',
      formationSlots: [4],
      combatPower: 8600,
    },
  },
  heroB: {
    before: {
      heroId: 'instance-b-002',
      templateId: 'hero_gen_1001',
      name: '赵云',
      level: 68,
      exp: 4800,
      star: 5,
      equipmentCount: 2,
      equipmentIds: ['eq-b-2'],
      amuletId: null,
      artifactId: null,
      formationSlots: [4],
      combatPower: 8600,
    },
    after: {
      heroId: 'instance-b-002',
      templateId: 'hero_gen_1001',
      name: '赵云',
      level: 40,
      exp: 1250,
      star: 3,
      equipmentCount: 4,
      equipmentIds: ['eq-a-2'],
      amuletId: null,
      artifactId: null,
      formationSlots: [1],
      combatPower: 5200,
    },
  },
  formationChanges: [
    {
      formationId: 'main',
      kind: 'main',
      name: '主阵型',
      before: [
        { slot: 1, heroId: 'instance-a-001' },
        { slot: 4, heroId: 'instance-b-002' },
      ],
      after: [
        { slot: 1, heroId: 'instance-b-002' },
        { slot: 4, heroId: 'instance-a-001' },
      ],
    },
  ],
  swapEquipment: true,
  swapArtifact: true,
};

function renderCompare(overrides: Partial<Parameters<typeof HeroSwitchCompareView>[0]> = {}): string {
  return renderToStaticMarkup(
    <HeroSwitchCompareView
      heroIdA="instance-a-001"
      heroIdB="instance-b-002"
      preview={PREVIEW}
      previewLoading={false}
      previewError={null}
      busy={false}
      confirming={false}
      onConfirm={vi.fn()}
      {...overrides}
    />,
  );
}

describe('Wave 6A · T6A-3 武将互换前端', () => {
  it('并排渲染 before→after 等级/经验/星级/装备/战力与 slot+1 阵位变化', () => {
    const html = renderCompare();
    expect(html).toContain('将 A');
    expect(html).toContain('将 B');
    expect(html).toContain('关羽');
    expect(html).toContain('Lv.40 → Lv.68');
    expect(html).toContain('1,250 → 4,800');
    expect(html).toContain('3★ → 5★');
    expect(html).toContain('聚魂');
    expect(html).toContain('Lv.8 · 18魂 → Lv.2 · 4魂');
    expect(html).toContain('5,200 → 8,600');
    expect(html).toContain('text-jade-300');
    expect(html).toContain('text-cinnabar-400');
    expect(html).toContain('4 件 → 2 件');
    expect(html).toContain('2号位 → 5号位');
    expect(html).toContain('5号位 → 2号位');
    expect(html).toContain('主阵型');
    expect(html).toContain('两名武将在该阵型中的站位已对调');
    expect(html).toContain('护符：');
    expect(html).toContain('跟随互换');
    expect(html).toContain('法宝：');

    const noFormation = renderCompare({
      preview: { ...PREVIEW, formationChanges: [], swapEquipment: false, swapArtifact: false },
    });
    expect(noFormation).toContain('当前两名武将均不在阵型中，站位无变化');
    expect(noFormation).toContain('保持原样');
  });

  it('界面不暴露 amuletId / artifactId / 实例 UUID 黑话', () => {
    const uuidPreview: HeroSwitchPreviewResponse = {
      ...PREVIEW,
      heroA: {
        ...PREVIEW.heroA,
        before: {
          ...PREVIEW.heroA.before,
          amuletId: '11111111-2222-3333-4444-555555555555',
          artifactId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
        },
      },
    };
    const html = renderCompare({ preview: uuidPreview });
    expect(html).not.toContain('amuletId');
    expect(html).not.toContain('artifactId');
    expect(html).not.toContain('11111111-2222-3333-4444-555555555555');
    expect(html).not.toContain('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
    expect(html).not.toContain('instance-a-001');
  });

  it('确认按钮在未选满、选同一人、预览未就绪/失败、执行中时禁用', () => {
    const base = {
      heroIdA: 'a',
      heroIdB: 'b',
      preview: PREVIEW,
      previewLoading: false,
      previewError: null,
      busy: false,
    };
    const enabledHtml = renderCompare();
    expect(enabledHtml).not.toMatch(/data-testid="hero-switch-confirm"[^>]*disabled=""/);

    for (const patch of [
      { heroIdA: null },
      { heroIdB: null },
      { heroIdA: 'b' },
      { preview: null },
      { previewLoading: true },
      { previewError: '主角不可互换' },
      { busy: true },
    ]) {
      expect(isHeroSwitchConfirmDisabled({ ...base, ...patch })).toBe(true);
      const html = renderCompare(patch);
      expect(html).toMatch(/data-testid="hero-switch-confirm"[^>]*disabled=""/);
    }
    expect(renderCompare({ heroIdA: 'instance-b-002' })).toContain('请选择两名不同的武将');
  });

  it('开关参数默认 true、按开关透传，API 路径与 Schema 正确', async () => {
    expect(
      buildHeroSwitchRequest({ heroIdA: 'a', heroIdB: 'b', swapEquipment: true, swapArtifact: true }),
    ).toEqual({ heroIdA: 'a', heroIdB: 'b', swapEquipment: true, swapArtifact: true });
    expect(
      buildHeroSwitchRequest({ heroIdA: 'a', heroIdB: 'b', swapEquipment: false, swapArtifact: false }),
    ).toEqual({ heroIdA: 'a', heroIdB: 'b', swapEquipment: false, swapArtifact: false });

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/v1/heroes/switch/preview' && init?.method === 'POST') {
        return new Response(JSON.stringify(PREVIEW), { status: 200 });
      }
      return new Response(JSON.stringify({ code: 'NOT_FOUND', message: '未知路由' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(
        heroSwitchApi.preview({
          heroIdA: 'instance-a-001',
          heroIdB: 'instance-b-002',
          swapEquipment: false,
          swapArtifact: true,
        }),
      ).resolves.toEqual(PREVIEW);
      expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(
        JSON.stringify({
          heroIdA: 'instance-a-001',
          heroIdB: 'instance-b-002',
          swapEquipment: false,
          swapArtifact: true,
        }),
      );
    } finally {
      vi.unstubAllGlobals();
    }

    const apiSource = fs.readFileSync(
      path.resolve(__dirname, '../net/hero-switch-api.ts'),
      'utf8',
    );
    expect(apiSource).toContain('HeroSwitchPreviewResponseSchema');
    expect(apiSource).toContain('HeroSwitchResponseSchema');
    expect(apiSource).toContain("'/heroes/switch/preview'");
    expect(apiSource).toContain("'/heroes/switch'");
    expect(apiSource).not.toMatch(/\bany\b/);

    const modalSource = fs.readFileSync(
      path.resolve(__dirname, '../ui/panels/hero-switch/HeroSwitchModal.tsx'),
      'utf8',
    );
    expect(modalSource).not.toMatch(/\bany\b/);
  });

  it('HeroStagePanel 顶部工具区提供武将互换入口并挂载弹窗', () => {
    const panelSource = fs.readFileSync(
      path.resolve(__dirname, '../ui/panels/HeroStagePanel.tsx'),
      'utf8',
    );
    expect(panelSource).toContain('data-testid="hero-switch-entry"');
    expect(panelSource).toContain('<HeroSwitchModal');
  });

  it('新增源码遵守 Android WebView Chrome 110 与 UI 红线', () => {
    const root = path.resolve(__dirname, '..');
    const files = [
      path.join(root, 'net/hero-switch-api.ts'),
      path.join(root, 'ui/panels/hero-switch/HeroSwitchModal.tsx'),
    ];
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8');
      expect(source, `${file} 禁止 color-mix()`).not.toMatch(/color-mix\s*\(/i);
      expect(source, `${file} 禁止 :has(`).not.toContain(':has(');
      expect(source, `${file} 禁止 dvh/svh`).not.toMatch(/\d+(?:dvh|svh)/);
      expect(source, `${file} 禁止 transition-all`).not.toContain('transition-all');
      expect(source, `${file} 禁止蚂蚁字`).not.toMatch(/text-\[(?:9|10)px\]/);
      expect(source, `${file} 禁止随根字号缩放`).not.toMatch(/\btext-(?:xs|sm|base|lg|xl)\b/);
      expect(source, `${file} 禁止 P5Card/P5Shell`).not.toMatch(/P5(?:Card|Shell)/);
      expect(source, `${file} 禁止 table`).not.toMatch(/<table\b/i);
    }
  });
});
