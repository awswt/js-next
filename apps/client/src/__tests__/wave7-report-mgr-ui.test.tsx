/**
 * 阶段 7 · Wave 7C · T7-C1 前端测试（#10 内嵌渲染 / #11 4 个管理动作 / #12 免登录公开回放页 / #13 聊天战报卡）。
 * 断言依据：PHASE-7-TASK-LIST §四 T7-C1 7.A~7.D、9.C；battle_report_storages 表值；原版 C# BattleReportUrl。
 */
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type {
  BattleReport,
  ReportManagerBoardResponse,
  ReportManagerItem,
  ReportSummary,
  ReportViewResponse,
} from '@js/shared';
import {
  ReportManagerSection,
  buildReportManagerUrl,
  reportManagerCopy,
  reportManagerPublish,
  reportManagerUnfavorite,
  reportManagerWatch,
  type ReportManagerDeps,
  type ReportManagerSectionProps,
} from '../ui/panels/wp15/ReportManagerSection';
import { ReportsTab } from '../ui/panels/wp15/ReportsTab';
import { ChatBattleReportCard } from '../ui/wave7/ChatBattleReportCard';
import {
  PublicBattleReportPage,
  PublicBattleReportView,
  loadPublicBattleReport,
  parsePublicBattleTarget,
  type PublicBattleDeps,
  type PublicBattleState,
} from '../ui/wave7/PublicBattleReportPage';

const ManagerSection = ReportManagerSection as unknown as (props: ReportManagerSectionProps) => ReactElement;

// ref: battle_report_storages.character_recent_limit=5 / character_saved_limit=5 / store_period_length=259200s=72h
const LIMITS = { recentLimit: 5, savedLimit: 5, storePeriodHours: 72 } as const;
const NOW = 1_800_000_000_000;

function makeSummary(id: string, over: Partial<ReportSummary> = {}): ReportSummary {
  return {
    id,
    stageId: 'stage_101',
    mode: 'PVE',
    source: 'stage',
    sourceLabel: '关卡征战',
    seed: 20260701,
    won: true,
    opponentId: null,
    opponentName: null,
    createdAt: NOW - 3_600_000,
    engineVersion: '1.0.0',
    compatible: true,
    expired: false,
    message: null,
    favorite: false,
    visibility: 'PRIVATE',
    share: null,
    ...over,
  };
}

function makeItem(
  id: string,
  over: Partial<ReportManagerItem> = {},
): ReportManagerItem {
  return { ...makeSummary(id), isOwner: true, shareToken: null, ...over };
}

function makeBoard(
  recent: ReportManagerItem[],
  saved: ReportManagerItem[],
): ReportManagerBoardResponse {
  return { now: NOW, recent, saved, limits: { ...LIMITS } };
}

// ref: packages/shared/src/battle/types.ts:490 BattleReportSchema（空回合即可演算的最小形态）
function makeReport(over: Partial<BattleReport> = {}): BattleReport {
  return {
    engineVersion: '1.0.0',
    mode: 'PVE',
    seed: 20260701,
    firstMover: 'PLAYER',
    maxRounds: 30,
    maxRage: 100,
    setupEvents: [],
    rounds: [],
    finalUnits: [],
    summary: {
      winnerSide: 'PLAYER',
      loserSide: 'ENEMY',
      outcomeReason: 'ANNIHILATION',
      roundsPlayed: 3,
      stars: 3,
      firstMover: 'PLAYER',
      playerSurvivors: 1,
      enemySurvivors: 0,
      playerHpPct: 80,
      enemyHpPct: 0,
      playerTotalDamage: 5000,
      enemyTotalDamage: 100,
    },
    ...over,
  };
}

function makeView(over: Partial<ReportViewResponse> = {}): ReportViewResponse {
  return {
    id: 'rp_123',
    status: 'OK',
    message: '回放可用',
    sanitized: true,
    report: makeReport(),
    metadata: {
      seed: 20260701,
      mode: 'PVE',
      stageId: 'stage_101',
      engineVersion: '1.0.0',
      currentEngineVersion: '1.0.0',
      createdAt: NOW - 3_600_000,
      expiresAt: null,
      ownerName: '李逍遥',
    },
    ...over,
  };
}

function makeDeps(over: Partial<ReportManagerDeps> = {}): ReportManagerDeps {
  return {
    board: vi.fn(async () => makeBoard([], [])),
    ensureShare: vi.fn(async (reportId: string) => ({
      reportId,
      token: 'tok_fresh',
      webPath: `/battle/${reportId}?token=tok_fresh`,
      viewUrl: `https://game.example/battle/${reportId}?token=tok_fresh`,
      expiresAt: NOW + 72 * 3_600_000,
    })),
    publishChat: vi.fn(async (reportId: string, _requestId: string) => ({
      messageId: 9001,
      webPath: `/world/chat/${reportId}`,
      chatMessage: {
        id: 9001,
        channel: 'world' as const,
        senderPlayerId: 'p_me',
        senderName: '我',
        content: '分享战报',
        createdAt: NOW,
        battleReport: { reportId, shareToken: 'tok_own', title: '精彩回放' },
      },
    })),
    viewReport: vi.fn(async () => makeView()),
    unfavorite: vi.fn(async (reportId: string) => ({
      reportId,
      favorite: false,
      updatedAt: NOW,
    })),
    openReplay: vi.fn(),
    toast: vi.fn(),
    clipboardWrite: vi.fn(async () => true),
    origin: () => 'https://game.example',
    makeRequestId: vi.fn(() => 'req_w7c_1'),
    ...over,
  };
}

describe('T7-C1 #10 全服战报管理内嵌 ReportsTab 与双栏渲染', () => {
  it('ReportsTab 真实入口内嵌 ReportManagerSection，保留既有战报收藏区', () => {
    // ref: T7-C1 7.A ReportsTab 中顶层 div 内嵌 <ReportManagerSection />，不破坏既有内容
    const html = renderToStaticMarkup(createElement(ReportsTab));
    expect(html).toContain('data-testid="wp15-reports-tab"');
    expect(html).toContain('data-testid="report-mgr-section"');
    expect(html).toContain('战报收藏 · 公开分享 · 脱敏 URL');
    expect(html).toContain('战报管理');
  });

  it('管理区渲染最近/收藏双栏与 5/5 名额（配置表值），本人项有 观看/复制/展示，他人收藏项有 观看/复制/取消收藏', () => {
    // ref: task T7-C1 7.B 双栏（最近战报 / 我的收藏）+ 4 个动作按钮 + battle_report_storages 限值 5
    const own = makeItem('rep_own', { isOwner: true, shareToken: 'tok_own' });
    const other = makeItem('rep_other', { isOwner: false, shareToken: 'tok_other' });
    const html = renderToStaticMarkup(
      createElement(ManagerSection, {
        initialBoard: makeBoard([own], [other]),
      }),
    );
    expect(html).toContain('最近战报（1/5）');
    expect(html).toContain('我的收藏（1/5）');
    expect(html).toContain('data-testid="report-mgr-item-recent-rep_own"');
    expect(html).toContain('data-testid="report-mgr-item-saved-rep_other"');
    expect(html).toContain('data-testid="report-mgr-watch-rep_own"');
    expect(html).toContain('data-testid="report-mgr-copy-rep_own"');
    expect(html).toContain('data-testid="report-mgr-publish-rep_own"');
    expect(html).toContain('data-testid="report-mgr-watch-rep_other"');
    expect(html).toContain('data-testid="report-mgr-copy-rep_other"');
    expect(html).toContain('data-testid="report-mgr-unfavorite-rep_other"');
    // 非本人战报无展示按钮
    expect(html).not.toContain('data-testid="report-mgr-publish-rep_other"');
    // 收藏满 5 条时提示取消旧收藏
    const fullSaved = [1, 2, 3, 4, 5].map((n) => makeItem(`rep_s${n}`, { isOwner: false, shareToken: `tok_s${n}` }));
    const htmlFull = renderToStaticMarkup(
      createElement(ManagerSection, { initialBoard: makeBoard([], fullSaved) }),
    );
    expect(htmlFull).toContain('data-testid="report-mgr-saved-full"');
    expect(htmlFull).toContain('收藏已满 5 条，取消旧收藏后可继续保存新战报');
  });
});

describe('T7-C1 #11 管理动作（4 按钮逻辑）', () => {
  it('展示到世界聊天带非空 requestId；本人观看不传 token；复制链接走 /battle/<id>?token=；取消收藏', async () => {
    // ref: T7-C1 7.B 按钮 1/2/3 + 取消收藏；公开回放 URL 形式 /battle/<id>?token=<shareToken>
    const deps = makeDeps();
    const own = makeItem('rep_own', { isOwner: true, shareToken: 'tok_own' });

    // 按钮 1：本人观看 → viewReport(id, undefined)，成功 openReplay
    await reportManagerWatch(own, deps);
    expect(deps.viewReport).toHaveBeenCalledWith('rep_own', undefined);
    expect(deps.openReplay).toHaveBeenCalledTimes(1);
    expect((deps.openReplay as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[1]).toMatchObject({
      won: true,
      title: '精彩战报回放',
    });

    // 按钮 2：已有 token 时复制，不再 ensure-share
    const copiedOwn = await reportManagerCopy(own, deps);
    expect(deps.ensureShare).not.toHaveBeenCalled();
    expect(copiedOwn.url).toBe('https://game.example/battle/rep_own?token=tok_own');
    expect(deps.clipboardWrite).toHaveBeenCalledWith('https://game.example/battle/rep_own?token=tok_own');
    expect(deps.toast).toHaveBeenCalledWith(
      expect.objectContaining({ tone: 'success', title: '分享链接已生成' }),
    );

    // 按钮 2 负向：无 token → ensureShare 幂等补齐 token
    const noToken = makeItem('rep_no_tok', { isOwner: true, shareToken: null });
    const copiedFresh = await reportManagerCopy(noToken, deps);
    expect(deps.ensureShare).toHaveBeenCalledWith('rep_no_tok');
    expect(copiedFresh.url).toBe('https://game.example/battle/rep_no_tok?token=tok_fresh');

    // 按钮 3：展示到世界聊天 → requestId 非空
    await reportManagerPublish(own, deps);
    expect(deps.publishChat).toHaveBeenCalledWith('rep_own', 'req_w7c_1');
    const publishArgs = (deps.publishChat as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(publishArgs?.[1]).length).toBeGreaterThanOrEqual(8);
    expect(deps.toast).toHaveBeenCalledWith(
      expect.objectContaining({ tone: 'success', title: '已展示到世界聊天' }),
    );

    // 取消收藏
    await reportManagerUnfavorite(own, deps);
    expect(deps.unfavorite).toHaveBeenCalledWith('rep_own');
    expect(deps.toast).toHaveBeenCalledWith(
      expect.objectContaining({ tone: 'success', title: '已取消收藏' }),
    );
  });

  it('他人收藏项观看与复制使用其 shareToken；URL 编码 reportId/token', async () => {
    // ref: T7-C1 7.B 按钮 1/2；他人收藏项带 shareToken 走公开接口
    const deps = makeDeps();
    const other = makeItem('rep_other', { isOwner: false, shareToken: 'tok_other' });
    await reportManagerWatch(other, deps);
    expect(deps.viewReport).toHaveBeenCalledWith('rep_other', 'tok_other');
    const copied = await reportManagerCopy(other, deps);
    expect(deps.ensureShare).not.toHaveBeenCalled();
    expect(copied.url).toBe('https://game.example/battle/rep_other?token=tok_other');
    // origin 尾部斜杠容错 + 编码
    expect(buildReportManagerUrl('https://game.example/', 'a b', 't/k')).toBe(
      'https://game.example/battle/a%20b?token=t%2Fk',
    );
  });
});

describe('T7-C1 #12 免登录公开回放页 /battle/:id?token=', () => {
  it('目标解析：成功、缺 id、非 /battle 路径、缺 token', () => {
    // ref: T7-C1 7.D 路由形式 /battle/<id>/?token=...
    expect(parsePublicBattleTarget('/battle/rp_123', '?token=tok_abc')).toEqual({
      reportId: 'rp_123',
      token: 'tok_abc',
    });
    expect(parsePublicBattleTarget('/battle/rp_123/', '?token=tok_abc')).toEqual({
      reportId: 'rp_123',
      token: 'tok_abc',
    });
    expect(parsePublicBattleTarget('/battle/', '')).toEqual({ reportId: null, token: null });
    expect(parsePublicBattleTarget('/reports', '?token=tok_abc').reportId).toBeNull();
    expect(parsePublicBattleTarget('/battle/rp_123', '').token).toBeNull();
  });

  it('未登录态下用 token 调 viewReport（确认传参），OK 显示「播放战斗回放」', async () => {
    // ref: T7-C1 7.D 免登录公开接口调用与成功态按钮
    const viewReport = vi.fn(async () => makeView());
    const deps: PublicBattleDeps = { viewReport };
    const state = await loadPublicBattleReport('rp_123', 'tok_abc', deps);
    expect(viewReport).toHaveBeenCalledWith('rp_123', 'tok_abc');
    expect(state.kind).toBe('ok');
    if (state.kind !== 'ok') throw new Error('unreachable');
    const html = renderToStaticMarkup(
      createElement(PublicBattleReportView, {
        state,
        onPlay: () => {},
        onReplay: () => {},
        onGoHome: () => {},
      }),
    );
    expect(html).toContain('将神 · 战报回放');
    expect(html).toContain('data-testid="public-report-play-btn"');
    expect(html).toContain('播放战斗回放');
    expect(html).toContain('胜利');
    expect(html).toContain('关卡征战');
    expect(html).toContain('共 3 回合');
    expect(html).toContain('1.0.0');
    expect(html).toContain('分享者 李逍遥');
  });

  it('UNAVAILABLE / 不存在 → 显示「战报不存在」中文错误页；抛错 → 显示「查看战报出错」', async () => {
    // ref: T7-C1 7.D 失败态中文提示（战报不存在 / 查看战报出错）
    const unavailable: PublicBattleDeps = {
      viewReport: vi.fn(async () => ({
        ...makeView(),
        status: 'UNAVAILABLE' as const,
        message: '战报未找到',
        report: null,
      })),
    };
    const stateA = await loadPublicBattleReport('rp_gone', 'tok_gone', unavailable);
    expect(stateA.kind).toBe('not_found');
    const htmlA = renderToStaticMarkup(
      createElement(PublicBattleReportView, {
        state: stateA,
        onPlay: () => {},
        onReplay: () => {},
        onGoHome: () => {},
      }),
    );
    expect(htmlA).toContain('data-testid="public-report-error"');
    expect(htmlA).toContain('战报不存在');

    const thrown: PublicBattleDeps = {
      viewReport: vi.fn(async () => {
        throw new Error('网络异常');
      }),
    };
    const stateB = await loadPublicBattleReport('rp_x', 'tok_x', thrown);
    expect(stateB.kind).toBe('error');
    const htmlB = renderToStaticMarkup(
      createElement(PublicBattleReportView, {
        state: stateB,
        onPlay: () => {},
        onReplay: () => {},
        onGoHome: () => {},
      }),
    );
    expect(htmlB).toContain('data-testid="public-report-error"');
    expect(htmlB).toContain('查看战报出错');

    // 缺 reportId 也落「战报不存在」
    const stateC = await loadPublicBattleReport(null, null, unavailable);
    expect(stateC.kind).toBe('not_found');
    expect(unavailable.viewReport).toHaveBeenCalledTimes(1);
  });

  it('页面加载中态与 SSR 无 window 安全渲染', () => {
    // ref: T7-C1 7.D 免登录页加载中态
    const html = renderToStaticMarkup(createElement(PublicBattleReportPage));
    expect(html).toContain('data-testid="public-report-loading"');
    expect(html).toContain('正在读取战报');
  });
});

describe('T7-C1 #13 世界聊天战报卡与隐私字段白名单', () => {
  it('渲染 title 与「观看」按钮，data-testid 含 reportId，不泄漏 token/种子/快照隐私', () => {
    // ref: T7-C1 7.C ChatBattleReportCard 白名单：title/reportId/shareToken（token 不进入可见 DOM）
    const html = renderToStaticMarkup(
      createElement(ChatBattleReportCard, {
        card: { reportId: 'rp_123', shareToken: 'tok_secret_abc', title: '精彩战报：三回合速胜' },
        onWatch: () => {},
      }),
    );
    expect(html).toContain('data-testid="chat-report-card-rp_123"');
    expect(html).toContain('data-testid="chat-report-watch-rp_123"');
    expect(html).toContain('精彩战报：三回合速胜');
    expect(html).toContain('观看');
    expect(html).not.toContain('tok_secret_abc');
    expect(html).not.toContain('20260701');
    expect(html).not.toContain('setupEvents');
  });
});
