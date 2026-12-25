import { createElement } from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  ParallaxStage,
  QuantityStepper,
  RadarChart,
  RewardIconRow,
  ScrollSheet,
  SelectMenu,
  TreasureCard,
} from '../ui/kit';

const PANELS_DIR = path.resolve(__dirname, '../ui/panels');
const HUD_DIR = path.resolve(__dirname, '../ui/hud');
const OVERLAYS_DIR = path.resolve(__dirname, '../ui/overlays');
const PHASE5_DIR = path.resolve(__dirname, '../ui/phase5');
const KIT_DIR = path.resolve(__dirname, '../ui/kit');

const FORBIDDEN_JARGON = [
  'rollSeed',
  '随机种子',
  'computeCombatPower',
  '对账差值',
  'battleValue',
  '前端不自行计算',
  '原版未提供套装描述',
  '服务端权威模式',
  '服务端权威结算',
  '数据库唯一约束',
  '原版宝石 / 护符 / 封神位模板尚未对齐',
  '窗口来源：GM',
  '原版循环排期',
  '原版礼包映射',
  'GM 覆盖窗口',
  '原版礼包 #',
  '1 HP（每场一次）',
  's CD</span>',
  '8,800 行按需分页',
  'tech_tree_node_infos',
  '原版资源 #',
  '同种子同阵容结果',
  '飞书信箱',
] as const;

function collectPanelFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectPanelFiles(full));
    } else if (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) {
      out.push(full);
    }
  }
  return out;
}

describe('UI 现代化波次 A1 静态门禁（零表格 / 零原生控件 / 零工程黑话）', () => {
  const panelFiles = [
    ...collectPanelFiles(PANELS_DIR),
    ...collectPanelFiles(HUD_DIR),
    ...collectPanelFiles(OVERLAYS_DIR),
    ...collectPanelFiles(PHASE5_DIR),
  ];

  it('玩家端 panels 目录下零 <table>/<thead>/<tbody>/<tr>/<td> 标签', () => {
    const offenders: string[] = [];
    for (const file of panelFiles) {
      const src = fs.readFileSync(file, 'utf8');
      if (/<(?:table|thead|tbody|tr|td)\b/.test(src)) {
        offenders.push(path.relative(PANELS_DIR, file));
      }
    }
    expect(offenders, `存在裸表格标签: ${offenders.join(', ')}`).toEqual([]);
  });

  it('玩家端 panels 目录下零原生 <select>、<input type="number|checkbox">', () => {
    const offenders: string[] = [];
    for (const file of panelFiles) {
      const src = fs.readFileSync(file, 'utf8');
      if (/<select\b|type\s*=\s*["'](?:number|checkbox)["']/.test(src)) {
        offenders.push(path.relative(PANELS_DIR, file));
      }
    }
    expect(offenders, `存在原生表单控件: ${offenders.join(', ')}`).toEqual([]);
  });

  it('玩家端 panels 目录下零工程黑话泄露', () => {
    const hits: string[] = [];
    for (const file of panelFiles) {
      const src = fs.readFileSync(file, 'utf8');
      for (const word of FORBIDDEN_JARGON) {
        if (word === 'computeCombatPower' && path.basename(file) === 'useFormationState.ts') {
          continue;
        }
        if (src.includes(word)) {
          hits.push(`${path.relative(PANELS_DIR, file)} -> ${word}`);
        }
      }
      if (/飞书信箱通知/.test(src) && !/游戏内飞书信箱通知/.test(src)) {
        hits.push(`${path.relative(PANELS_DIR, file)} -> 飞书信箱通知（应为游戏内飞书信箱通知）`);
      }
    }
    expect(hits, `发现未清洗工程黑话:\n${hits.join('\n')}`).toEqual([]);
  });

  it('新增 7 个手游器物组件可正常 SSR 渲染且无 transition-all / 原生控件', () => {
    const newKitFiles = [
      'ScrollSheet.tsx',
      'ParallaxStage.tsx',
      'TreasureCard.tsx',
      'QuantityStepper.tsx',
      'RewardIconRow.tsx',
      'RadarChart.tsx',
      'SelectMenu.tsx',
    ];
    for (const file of newKitFiles) {
      const src = fs.readFileSync(path.join(KIT_DIR, file), 'utf8');
      expect(src, `${file} 不得使用 transition-all`).not.toContain('transition-all');
      expect(src, `${file} 不得使用 transition: all`).not.toMatch(/transition:\s*all/);
      expect(src, `${file} 不得包含原生输入框`).not.toMatch(/<input\b/);
      expect(src, `${file} 不得包含原生选择框`).not.toMatch(/<select\b/);
      expect(src, `${file} 字号必须显式使用 px`).not.toMatch(/\btext-(?:xs|sm|base|lg|xl)\b/);
    }

    expect(
      renderToStaticMarkup(createElement(ScrollSheet, { title: '万宝天阁', children: '内容' })),
    ).toContain('scroll-sheet');
    expect(
      renderToStaticMarkup(
        createElement(ParallaxStage, { sceneSrc: '/assets/ui/redesign/mall/mall_hero_scene.webp' }),
      ),
    ).toContain('parallax-stage');
    expect(
      renderToStaticMarkup(
        createElement(TreasureCard, {
          name: '每日聚灵匣',
          priceLabel: '80 元宝',
          sealText: '超值',
          onAction: vi.fn(),
        }),
      ),
    ).toContain('seal-cta');
    expect(
      renderToStaticMarkup(
        createElement(QuantityStepper, { value: 3, min: 1, max: 10, onChange: vi.fn() }),
      ),
    ).toContain('role="slider"');
    expect(
      renderToStaticMarkup(
        createElement(RewardIconRow, {
          items: [{ label: '元宝', quantity: 60, type: 'GOLD' }],
        }),
      ),
    ).toContain('元宝');
    expect(
      renderToStaticMarkup(
        createElement(RadarChart, {
          data: [
            { key: 'a', label: '武将', value: 80 },
            { key: 'b', label: '装备', value: 60 },
            { key: 'c', label: '星图', value: 50 },
          ],
        }),
      ),
    ).toContain('role="img"');
    expect(
      renderToStaticMarkup(
        createElement(SelectMenu, {
          value: 'a',
          onChange: vi.fn(),
          options: [
            { value: 'a', label: '选项甲' },
            { value: 'b', label: '选项乙' },
          ],
        }),
      ),
    ).toContain('aria-haspopup="listbox"');
  });

  it('聚贤馆彻底退场 P5Shell / P5Chip', () => {
    const recruitSrc = fs.readFileSync(path.join(PANELS_DIR, 'RecruitHallPanel.tsx'), 'utf8');
    expect(recruitSrc).not.toContain('P5Shell');
    expect(recruitSrc).not.toContain('P5Chip');
  });
});
