import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CampaignChapter, CampaignStage, HeroState, PlayerBackup } from '@js/shared';
import { makePlayerState } from '../stories/fixtures/player';
import { CampaignPanel } from '../ui/panels/CampaignPanel';
import { FormationPanel } from '../ui/panels/FormationPanel';
import { GmConsolePanel } from '../ui/panels/GmConsolePanel';
import { StageDetailPane } from '../ui/panels/campaign/StageDetailPane';
import { StageSidebar } from '../ui/panels/campaign/StageSidebar';
import { buildInitialDraft, slotLabel } from '../ui/panels/formation/formation-utils';
import { FormationGrid } from '../ui/panels/formation/FormationGrid';
import { FormationRoster } from '../ui/panels/formation/FormationRoster';
import { BackupPreviewCard } from '../ui/panels/gm/BackupPreviewCard';
import { GmAccountCards } from '../ui/panels/gm/GmAccountCards';
import { backupSummaryLine, formatCount, rowText } from '../ui/panels/gm/gm-utils';

const SAMPLE_PLAYER = makePlayerState({
  name: '青云掌门',
  level: 12,
  copper: 12000,
  gold: 888,
}).player;

const SAMPLE_HERO: HeroState = {
  id: 'h-main',
  templateId: 'hero_main',
  name: '云策',
  title: '天命掌门',
  faction: 'SHEN',
  quality: 'GOLD',
  heroClass: 'WARRIOR',
  level: 12,
  exp: 0,
  star: 2,
  isMainHero: true,
  equipment: {},
  amuletId: null,
  skillIds: [],
  stats: {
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
  },
};

const SAMPLE_STAGE: CampaignStage = {
  stageId: 'stage_1_1',
  chapter: 1,
  chapterName: '黄巾起义',
  index: 1,
  name: '颖川初战',
  difficulty: 'NORMAL',
  recommendedPower: 1200,
  staminaCost: 6,
  description: '黄巾初起，挥师破敌。',
  unlockAfter: null,
  enemies: [],
  firstClearRewards: [],
  normalRewards: [],
};

const SAMPLE_CHAPTER: CampaignChapter = {
  chapter: 1,
  chapterName: '黄巾起义',
  stages: [SAMPLE_STAGE],
};

describe('拆分后大面板组件导出、子模块与工具函数回归', () => {
  it('GmConsolePanel 与 gm 子模块渲染与纯函数正常', () => {
    const shellHtml = renderToStaticMarkup(createElement(GmConsolePanel));
    expect(shellHtml).toContain('data-testid="phase6-panel"');
    expect(shellHtml).toContain('天机阁 · 调试与存档');

    const accountHtml = renderToStaticMarkup(
      createElement(GmAccountCards, { player: SAMPLE_PLAYER }),
    );
    expect(accountHtml).toContain('青云掌门');
    expect(accountHtml).toContain('Lv.12');
    expect(accountHtml).toContain('12,000');

    const backup: PlayerBackup = {
      schemaVersion: 1,
      exportedAt: 1_700_000_000_000,
      playerId: 'p-1',
      tables: {
        players: [{ id: 'p-1', name: '青云掌门', level: 12, copper: 12000, gold: 888 }],
        buildings: [],
        heroes: [],
        formations: [],
        inventory: [],
        campaign: [],
        events: [],
        techSpirit: [],
        fragments: [],
        equipment: [],
        amulets: [],
        welfare: [],
        maze: [],
        yabiao: [],
        arenaClaims: [],
      },
    };
    const previewHtml = renderToStaticMarkup(
      createElement(BackupPreviewCard, {
        fileName: 'backup.json',
        preview: backup,
        authPlayerId: 'p-1',
        confirmed: false,
        busy: null,
        importBusy: false,
        onConfirmChange: () => undefined,
        onImport: () => undefined,
        onCancel: () => undefined,
      }),
    );
    expect(previewHtml).toContain('data-testid="backup-preview"');
    expect(previewHtml).toContain('data-testid="backup-import-submit"');
    expect(formatCount(12000)).toBe('12,000');
    expect(rowText(backup.tables.players[0], 'name')).toBe('青云掌门');
    expect(backupSummaryLine(backup)).toContain('建筑 0 · 武将 0');
  });

  it('FormationPanel 与 formation 子模块九宫格及列表正常', () => {
    const rootHtml = renderToStaticMarkup(
      createElement(FormationPanel, { onClose: () => undefined }),
    );
    expect(rootHtml).toContain('data-testid="formation-panel"');
    expect(rootHtml).toContain('data-testid="formation-grid"');
    expect(rootHtml).toContain('data-testid="formation-slot-4"');
    expect(rootHtml).toContain('data-testid="roster-list"');

    const draft = buildInitialDraft([{ slot: 4, heroId: 'h-main' }]);
    expect(draft).toEqual({ 4: 'h-main' });
    expect(slotLabel(0)).toBe('前排 · 左');
    expect(slotLabel(4)).toBe('中排 · 中');

    const heroById = new Map([[SAMPLE_HERO.id, SAMPLE_HERO]]);
    const deployedSlotByHero = new Map([[SAMPLE_HERO.id, 4]]);
    const noop = () => undefined;

    const gridHtml = renderToStaticMarkup(
      createElement(FormationGrid, {
        draft,
        heroById,
        deployedCount: 1,
        totalHeroes: 1,
        selectedHeroId: SAMPLE_HERO.id,
        selectedHero: SAMPLE_HERO,
        deployedSlotByHero,
        dragVisual: null,
        dragOver: null,
        onSlotClick: noop,
        onRemoveSelected: noop,
        onDragPointerDown: noop,
        onDragPointerMove: noop,
        onDragPointerUp: noop,
        onDragPointerCancel: noop,
      }),
    );
    expect(gridHtml).toContain('data-testid="formation-slot-4"');
    expect(gridHtml).toContain('云策');

    const rosterHtml = renderToStaticMarkup(
      createElement(FormationRoster, {
        heroes: [SAMPLE_HERO],
        selectedHeroId: SAMPLE_HERO.id,
        deployedSlotByHero,
        dragVisual: null,
        dragOver: null,
        onRosterClick: noop,
        onDragPointerDown: noop,
        onDragPointerMove: noop,
        onDragPointerUp: noop,
        onDragPointerCancel: noop,
      }),
    );
    expect(rosterHtml).toContain('data-testid="roster-hero-hero_main"');
    expect(rosterHtml).toContain('已上阵');
  });

  it('CampaignPanel 与 campaign 子模块章节及关卡详情正常', () => {
    const rootHtml = renderToStaticMarkup(createElement(CampaignPanel));
    expect(rootHtml).toContain('data-testid="campaign-panel"');
    expect(rootHtml).toContain('data-testid="campaign-stamina"');
    expect(rootHtml).toContain('data-testid="open-formation-btn"');
    expect(rootHtml).toContain('data-testid="stage-list"');

    const sidebarHtml = renderToStaticMarkup(
      createElement(StageSidebar, {
        chapters: [SAMPLE_CHAPTER],
        visibleChapters: [SAMPLE_CHAPTER],
        currentChapter: SAMPLE_CHAPTER,
        chapterStages: [SAMPLE_STAGE],
        activeSagaKey: 'sanguo',
        selectedStageId: 'stage_1_1',
        progressByStage: new Map(),
        isCleared: () => false,
        isLocked: () => false,
        onChapterTab: () => undefined,
        onJumpLatest: () => undefined,
        onSelectStage: () => undefined,
      }),
    );
    expect(sidebarHtml).toContain('data-testid="chapter-tab-1"');
    expect(sidebarHtml).toContain('data-testid="stage-card-stage_1_1"');
    expect(sidebarHtml).toContain('颖川初战');

    const detailHtml = renderToStaticMarkup(
      createElement(StageDetailPane, {
        stage: SAMPLE_STAGE,
        combatPower: 9500,
        stageLocked: false,
        stageCleared: false,
        staminaEnough: true,
        challenging: false,
        sweeping: false,
        anyPending: false,
        selectedStars: 0,
        selectedReplayId: undefined,
        onReplay: () => undefined,
        onSweep: () => undefined,
        onChallenge: () => undefined,
      }),
    );
    expect(detailHtml).toContain('data-testid="stage-detail"');
    expect(detailHtml).toContain('data-testid="challenge-btn"');
    expect(detailHtml).toContain('颖川初战');
  });
});
