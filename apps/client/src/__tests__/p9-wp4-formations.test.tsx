import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeCombatPower,
  computeFormationCombatPower,
  previewFormationPower,
  type FormationSet,
} from '@js/shared';
import { formationApi, setAuthTokenProvider, setUnauthorizedHandler } from '../net/http';
import { useUiStore } from '../stores/ui-store';
import { FormationPanel } from '../ui/panels/FormationPanel';
import { FormationSetsPanel } from '../ui/panels/formation/FormationSetsPanel';
import { FormationTemplatePicker } from '../ui/panels/formation/FormationTemplatePicker';
import { buildFallbackFormationOptions } from '../ui/panels/formation/formation-utils';

const SAMPLE_STATS = {
  hp: 1500,
  atk: 260,
  def: 120,
  speed: 110,
  critRate: 0.1,
  critDamage: 1.5,
  dodgeRate: 0.05,
  blockRate: 0.05,
  dmgBonus: 0,
  dmgReduction: 0,
  initRage: 0,
};

const SAMPLE_SET: FormationSet = {
  id: 'set-1',
  idset: 1,
  name: '推图阵',
  formationTemplateId: '1',
  maincharArmyId: null,
  maincharSkillId: null,
  active: true,
  heroes: [{ slot: 0, heroId: 'h-main', weaponEquipmentId: null, armorEquipmentId: null, amuletInstanceId: null, artifactId: null, godListSlotId: null }],
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
};

afterEach(() => {
  vi.unstubAllGlobals();
  setAuthTokenProvider(() => null);
  setUnauthorizedHandler(null);
  useUiStore.setState({ toasts: [] });
});

describe('Phase 9.5 WP4 客户端：8 阵选择器与阵容预设 UI', () => {
  it('8 阵卡片选择器渲染真实名称/效果/解锁门槛与战力实时预览', () => {
    const formations = buildFallbackFormationOptions(8);
    expect(formations.filter((item) => item.unlocked).map((item) => item.id)).toEqual(['1', '2']);

    const preview = previewFormationPower([SAMPLE_STATS], '1')!;
    const html = renderToStaticMarkup(
      createElement(FormationTemplatePicker, {
        formations,
        selectedTemplateId: '1',
        onSelect: () => undefined,
        preview: {
          basePower: preview.basePower,
          power: preview.power,
          delta: preview.delta,
          effectText: preview.effectText,
        },
        newbieFormationIds: [2, 4, 6, 8],
      }),
    );

    expect(html).toContain('data-testid="formation-template-picker"');
    for (const name of ['天覆阵', '鸟翔阵', '地载阵', '蛇蟠阵', '风扬阵', '龙飞阵', '虎翼阵', '云垂阵']) {
      expect(html).toContain(name);
    }
    for (let id = 1; id <= 8; id += 1) {
      expect(html).toContain(`data-testid="formation-template-${id}"`);
    }
    expect(html).toContain('暴击 +15%');
    expect(html).toContain('命中 +20%');
    expect(html).toContain('Lv.16 解锁');
    expect(html).toContain('data-testid="formation-power-preview"');
    expect(html).toContain('战力预览');
    expect(html).toContain('data-testid="newbie-formation-preview"');
    expect(html).toContain('天覆阵');
  });

  it('阵容预设面板：空态、保存输入与激活按钮可用', () => {
    const emptyHtml = renderToStaticMarkup(
      createElement(FormationSetsPanel, {
        sets: [],
        activeSetId: null,
        presetName: '',
        onPresetNameChange: () => undefined,
        onSavePreset: () => undefined,
        onActivateSet: () => undefined,
        busy: false,
      }),
    );
    expect(emptyHtml).toContain('data-testid="formation-sets-empty"');
    expect(emptyHtml).toContain('data-testid="formation-set-name-input"');

    const listHtml = renderToStaticMarkup(
      createElement(FormationSetsPanel, {
        sets: [SAMPLE_SET],
        activeSetId: SAMPLE_SET.id,
        presetName: '守阵',
        onPresetNameChange: () => undefined,
        onSavePreset: () => undefined,
        onActivateSet: () => undefined,
        busy: false,
      }),
    );
    expect(listHtml).toContain('data-testid="formation-sets-list"');
    expect(listHtml).toContain('推图阵');
    expect(listHtml).toContain('使用中');
    expect(listHtml).toContain(`data-testid="formation-set-activate-${SAMPLE_SET.id}"`);
    expect(listHtml).not.toContain('data-testid="formation-sets-empty"');
  });

  it('FormationPanel 集成阵型选择器、预设面板与原有九宫格', () => {
    const html = renderToStaticMarkup(createElement(FormationPanel, { onClose: () => undefined }));
    expect(html).toContain('data-testid="formation-panel"');
    expect(html).toContain('data-testid="formation-scroll-container"');
    expect(html).toContain('overflow-y-auto');
    expect(html).toContain('data-testid="formation-template-picker"');
    expect(html).toContain('data-testid="formation-sets-panel"');
    expect(html).toContain('data-testid="formation-template-1"');
    expect(html).toContain('data-testid="formation-grid"');
    expect(html).toContain('data-formation-grid="4x4"');
    expect(html).toContain('data-testid="formation-slot-0"');
    expect(html).toContain('data-testid="formation-slot-7"');
    expect(html).not.toContain('data-testid="formation-slot-8"');
    // 天覆阵 [6,2,7,5,10,11,3,8]：格位 1 与 16 不属于天覆阵，为非激活空位
    expect(html).toContain('data-testid="formation-cell-inactive-1"');
    expect(html).toContain('data-testid="formation-cell-inactive-16"');
    expect(html).toContain('data-testid="roster-list"');
    expect(html).toContain('天覆阵');
    // 回归：九宫格与麾下武将优先置于首屏（阵型与预设之前），避免短视口被挤出裁切
    expect(html.indexOf('data-testid="formation-grid"')).toBeLessThan(
      html.indexOf('data-testid="formation-template-picker"'),
    );
    expect(html.indexOf('data-testid="roster-list"')).toBeLessThan(
      html.indexOf('data-testid="formation-sets-panel"'),
    );
  });

  it('阵型战力预览纯函数与服务端同口径（暴击阵提升战力）', () => {
    const stats = [SAMPLE_STATS];
    const base = computeCombatPower(stats);
    expect(computeFormationCombatPower(stats, '1')).toBeGreaterThan(base);
    const preview = previewFormationPower(stats, '1')!;
    expect(preview.basePower).toBe(base);
    expect(preview.power).toBe(computeFormationCombatPower(stats, '1'));
    expect(preview.delta).toBe(preview.power - base);
  });

  it('formationApi 调用真实接口路径并携带 formationTemplateId', async () => {
    setAuthTokenProvider(() => 'jwt-123');
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(formationApi.update([{ slot: 0, heroId: 'h-main' }], '2')).rejects.toBeTruthy();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/formation');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({
      formation: [{ slot: 0, heroId: 'h-main' }],
      formationTemplateId: '2',
    });

    fetchMock.mockClear();
    await expect(formationApi.activateSet('set-1')).rejects.toBeTruthy();
    const [activateUrl, activateInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(activateUrl).toBe('/api/v1/formation/sets/set-1/activate');
    expect(activateInit.method).toBe('POST');
  });
});
