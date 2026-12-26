import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ArenaPanel } from '../ui/panels/ArenaPanel';
import { PvpPanel } from '../ui/panels/PvpPanel';
import { ChatDrawer } from '../ui/panels/ChatDrawer';
import { WelfarePanel } from '../ui/panels/WelfarePanel';
import { AdventurePanel } from '../ui/panels/AdventurePanel';
import { BuildingModal } from '../ui/panels/BuildingModal';

const UI_ROOT = path.resolve(__dirname, '../ui');
const PANELS_ROOT = path.join(UI_ROOT, 'panels');

describe('Batch 4 竞技、社交拆页与建筑抽屉', () => {
  it('神将榜主屏只突出三位对手，完整榜单收进右侧 FloatingDrawer', () => {
    const html = renderToStaticMarkup(<ArenaPanel />);
    expect(html).toContain('神将榜');
    expect(html).toContain('演武台');
    expect(html).toContain('防守阵容');

    const source = fs.readFileSync(path.join(PANELS_ROOT, 'ArenaPanel.tsx'), 'utf8');
    expect(source).toContain('FloatingDrawer');
    expect(source).toContain('.slice(0, 3)');
    expect(source).toContain('arena-replay-3d-btn');
    expect(source).not.toContain('P5Shell');
    expect(source).not.toContain('P5Card');
  });

  it('实时 PVP 使用左右 VS 对峙舞台并保留匹配、好友房、4×4 盲选与 3D 回放', () => {
    const html = renderToStaticMarkup(<PvpPanel />);
    expect(html).toContain('实时在线 PK');
    expect(html).toContain('灵脉已连接');

    const source = fs.readFileSync(path.join(PANELS_ROOT, 'PvpPanel.tsx'), 'utf8');
    expect(source).toContain('grid-cols-[minmax(0,1fr)_96px_minmax(0,1fr)]');
    expect(source).toContain('data-pvp-grid="4x4"');
    expect(source).not.toContain('Array.from({ length: 9 }');
    expect(source).toContain('buildPvpSpectateSession');
    expect(source).toContain('pvp-replay-3d-btn');
    expect(source).not.toContain('P5Shell');
    expect(source).not.toContain('P5Card');
  });

  it('世界聊天、仙缘礼册与历练奇遇已拆为独立入口', () => {
    const chatHtml = renderToStaticMarkup(
      <ChatDrawer open onClose={() => undefined} />,
    );
    expect(chatHtml).toContain('世界聊天');
    expect(chatHtml).toContain('输入世界聊天内容');

    const welfareHtml = renderToStaticMarkup(<WelfarePanel />);
    expect(welfareHtml).toContain('仙缘礼册');
    expect(welfareHtml).toContain('七日签到');
    expect(welfareHtml).toContain('成就福利');
    expect(welfareHtml).toContain('一键领取');

    const adventureHtml = renderToStaticMarkup(<AdventurePanel />);
    expect(adventureHtml).toContain('历练奇遇');
    expect(adventureHtml).toContain('秘宝迷宫');
    expect(adventureHtml).toContain('押镖劫镖');
    expect(adventureHtml).toContain('科举答题');

    const adventureSource = fs.readFileSync(
      path.join(PANELS_ROOT, 'AdventurePanel.tsx'),
      'utf8',
    );
    expect(adventureSource).not.toContain("{ key: 'chat'");
    expect(adventureSource).not.toContain("{ key: 'checkin'");
    expect(adventureSource).not.toContain("{ key: 'welfare'");
    expect(adventureSource).toContain('data-testid="adventure-maze-board"');
    expect(adventureSource).toContain('data-testid="adventure-yabiao-route"');
    expect(adventureSource).not.toContain('P5Card');
    expect(adventureSource).not.toContain('P5Shell');
  });

  it('建筑详情使用 320px 右侧 FloatingDrawer 与 StatLine，保留收取、升级和直达玩法', () => {
    const html = renderToStaticMarkup(
      <BuildingModal buildingType="MAIN_HALL" />,
    );
    expect(html).toContain('role="dialog"');

    const source = fs.readFileSync(
      path.join(PANELS_ROOT, 'BuildingModal.tsx'),
      'utf8',
    );
    expect(source).toContain('side="right"');
    expect(source).toContain('width={320}');
    expect(source).toContain('collectBuilding');
    expect(source).toContain('upgradeBuilding');
    expect(source).toContain('StatLine');
    expect(source).toContain('RESOURCE_LABELS');
    expect(source).not.toContain('<dl');
    expect(source).not.toContain('ModalHeader');
  });

  it('旧 MorePanel / RosterPanel 已移除，ModalHost 不再引用旧大杂烩壳', () => {
    expect(fs.existsSync(path.join(PANELS_ROOT, 'MorePanel.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(PANELS_ROOT, 'RosterPanel.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(PANELS_ROOT, 'SocialPanel.tsx'))).toBe(false);

    const modalHost = fs.readFileSync(
      path.join(UI_ROOT, 'overlays/ModalHost.tsx'),
      'utf8',
    );
    expect(modalHost).not.toContain('MorePanel');
    expect(modalHost).not.toContain('RosterPanel');
    expect(modalHost).not.toContain('SocialPanel');
    expect(modalHost).toContain('WelfarePanel');
    expect(modalHost).toContain('AdventurePanel');
    expect(fs.existsSync(path.join(PANELS_ROOT, 'campaign/StageSidebar.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(PANELS_ROOT, 'campaign/StageDetailPane.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(PANELS_ROOT, 'campaign/EnemyCard.tsx'))).toBe(false);
  });

  it('本批新页面遵守显式过渡、12px 字号下限与无 P5 厚框红线', () => {
    const files = [
      'ArenaPanel.tsx',
      'PvpPanel.tsx',
      'WelfarePanel.tsx',
      'BuildingModal.tsx',
      'ChatDrawer.tsx',
      'AdventurePanel.tsx',
    ];
    for (const file of files) {
      const source = fs.readFileSync(path.join(PANELS_ROOT, file), 'utf8');
      expect(source, `${file} 禁止 transition-all`).not.toContain('transition-all');
      expect(source, `${file} 禁止 9/10px 蚂蚁字`).not.toMatch(/text-\[(?:9|10)px\]/);
      expect(source, `${file} 禁止随根字号缩小的文字类`).not.toMatch(
        /\btext-(?:xs|sm|base|lg|xl)\b/,
      );
      expect(source, `${file} 禁止新建 P5Card/P5Shell`).not.toMatch(/P5(?:Card|Shell)/);
    }
  });

  it('窄屏高风险布局提供单列回落，ModalHost 注释与全屏清单一致', () => {
    const welfare = fs.readFileSync(path.join(PANELS_ROOT, 'WelfarePanel.tsx'), 'utf8');
    expect(welfare).toContain('grid-cols-1');
    expect(welfare).toContain('sm:grid-cols-[minmax(320px,0.92fr)_minmax(0,1.08fr)]');

    const equipment = fs.readFileSync(
      path.join(PANELS_ROOT, 'EquipmentPanel.tsx'),
      'utf8',
    );
    expect(equipment).toContain('grid-cols-1');
    expect(equipment).toContain('md:grid-cols-[minmax(270px,0.9fr)_minmax(310px,1.1fr)]');

    const modalHost = fs.readFileSync(
      path.join(UI_ROOT, 'overlays/ModalHost.tsx'),
      'utf8',
    );
    expect(modalHost).not.toContain('仅保留真正需要沉浸式舞台的 2 个界面全屏');
  });
});
