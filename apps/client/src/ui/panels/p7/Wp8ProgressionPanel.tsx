import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Layers,
  RefreshCw,
  ScrollText,
  Sparkles,
  Star,
  Swords,
} from 'lucide-react';
import type {
  Reward,
  Wp8ActionResponse,
  Wp8GeneralBookResponse,
  Wp8GeneralUpgradePageResponse,
  Wp8ProgressionState,
} from '@js/shared';
import { BattleReportSchema, HERO_CLASS_LABELS, type BattleReport, type HeroClass } from '@js/shared';
import { wp8ProgressionApi } from '../../../net/wp8-progression-api';
import { formatStatLabel } from '../../../lib/zh-labels';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { useWp8ViewNavStore } from '../../../stores/wp8-view-nav-store';
import { QuantityStepper, SealButton, SelectMenu, StatLine } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';
import { openReportReplay } from '../wp15/Wp15Shared';
import {
  DivineSoulTierSection,
  GeneralStarLineupSection,
  GeneralStarReviveSection,
  ShengjieBagProgressSection,
  ShengjieBuySection,
  ShengjieDisassembleSection,
} from './Wp8Wave6aSections';

type Wp8View =
  | 'general-book'
  | 'general-star'
  | 'shengjie'
  | 'divine'
  | 'book-copy'
  | 'general-upgrades';

const VIEWS: ReadonlyArray<{ key: Wp8View; label: string; icon: typeof BookOpen }> = [
  { key: 'general-book', label: '神将录', icon: BookOpen },
  { key: 'general-star', label: '将星挑战', icon: Swords },
  { key: 'shengjie', label: '名将升阶', icon: Layers },
  { key: 'divine', label: '神将星图', icon: Sparkles },
  { key: 'book-copy', label: '残卷抄录', icon: ScrollText },
  { key: 'general-upgrades', label: '将星录', icon: Star },
];

const SUB_TAB =
  `inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-transparent px-3 text-[13px] font-semibold text-mist-300 transition-colors hover:bg-white/6 hover:text-mist-100 ${FOCUS_RING}`;
const SUB_TAB_ACTIVE =
  'border-gold-300/55 bg-ink-900/75 text-gold-100';
const CARD =
  'rounded-xl border border-gold-300/20 bg-ink-950/58 p-3 shadow-[0_12px_30px_rgba(0,0,0,0.18)]';
const MINI_BTN =
  `inline-flex min-h-[44px] items-center justify-center rounded-full border border-gold-300/30 bg-ink-900/60 px-3 text-[12px] font-semibold text-gold-100 transition-colors hover:border-gold-200/70 hover:bg-ink-800/80 disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING}`;

const WP8_STAT_LABELS: Readonly<Record<string, string>> = {
  HP: '兵力',
  ATK: '攻击',
  DEF: '防御',
  SPEED: '速度',
  CRIT_RATE: '暴击',
  CRIT_DAMAGE: '暴伤',
  DODGE_RATE: '闪避',
  BLOCK_RATE: '格挡',
  DAMAGE_BONUS: '增伤',
  DAMAGE_REDUCTION: '减伤',
  HEAL_BONUS: '治疗',
  ALL_ATK_PCT: '全体攻击',
  ALL_HP_PCT: '全体兵力',
  ALL_DEF_PCT: '全体防御',
};

const WP8_SCOPE_LABELS: Readonly<Record<string, string>> = {
  SELF: '自身',
  ALL: '全体',
  ALL_HEROES: '全体武将',
  TEAM: '全队',
  MAIN: '主角',
  SOLDIER: '兵种',
};

function formatWp8Stat(stat: string): string {
  return WP8_STAT_LABELS[stat] ?? WP8_STAT_LABELS[stat.toUpperCase()] ?? stat;
}

function formatWp8Scope(scope: string): string {
  return WP8_SCOPE_LABELS[scope] ?? WP8_SCOPE_LABELS[scope.toUpperCase()] ?? scope;
}

function bonusText(bonus: { stat: string; value: number; unit: 'flat' | 'pct' }): string {
  const label = formatWp8Stat(bonus.stat);
  return bonus.unit === 'pct'
    ? `${label} +${(bonus.value * 100).toFixed(2)}%`
    : `${label} +${Number.isInteger(bonus.value) ? bonus.value : bonus.value.toFixed(2)}`;
}

function resultNumber(result: Record<string, unknown>, key: string): number | null {
  const value = result[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function resultBoolean(result: Record<string, unknown>, key: string): boolean | null {
  const value = result[key];
  return typeof value === 'boolean' ? value : null;
}

function parseTreeNumber(treeId: string): number {
  const match = /(\d+)$/.exec(treeId);
  return match ? Number(match[1]) : 0;
}

export function Wp8ProgressionPanel() {
  const [state, setState] = useState<Wp8ProgressionState | null>(null);
  const [books, setBooks] = useState<Wp8GeneralBookResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [view, setView] = useState<Wp8View>('general-star');
  const externalPendingView = useWp8ViewNavStore((s) => s.pendingView);
  const externalNavNonce = useWp8ViewNavStore((s) => s.nonce);
  const consumeExternalView = useWp8ViewNavStore((s) => s.consumeView);
  useEffect(() => {
    if (!externalPendingView) return;
    setView(externalPendingView);
    consumeExternalView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPendingView, externalNavNonce]);
  const [busy, setBusy] = useState<string | null>(null);
  const [bookPage, setBookPage] = useState(1);
  const [cardPage, setCardPage] = useState(1);
  const [selectedTreeId, setSelectedTreeId] = useState('divine_tree_1');
  const [upgradePageNo, setUpgradePageNo] = useState(1);
  const [upgradeFilter, setUpgradeFilter] = useState('');
  const [upgradePage, setUpgradePage] = useState<Wp8GeneralUpgradePageResponse | null>(null);
  const [upgradeReload, setUpgradeReload] = useState(0);
  // 不设硬编码默认武将：默认项来自将星录配置分页返回的第一位在册名将。
  const [injectGeneralId, setInjectGeneralId] = useState('');
  const [injectExp, setInjectExp] = useState('');
  const [selectedBagId, setSelectedBagId] = useState<number | null>(null);
  const [lastShengjieDraw, setLastShengjieDraw] = useState<{
    isBaodi: boolean;
    rank: number;
  } | null>(null);
  const [lastDisassemble, setLastDisassemble] = useState<{
    sealGained: number;
    disassembledCount: number;
  } | null>(null);
  const [lastBoughtCard, setLastBoughtCard] = useState<{
    templateId: string;
    sealCost: number;
  } | null>(null);
  const [lastStarBattle, setLastStarBattle] = useState<{
    won: boolean;
    rounds: number;
    battleReport?: BattleReport;
    rewards: Reward[];
  } | null>(null);

  const loadAll = async () => {
    setLoading(true);
    setError(false);
    try {
      const [nextState, nextBooks] = await Promise.all([
        wp8ProgressionApi.getState(),
        wp8ProgressionApi.getGeneralBook(),
      ]);
      setState(nextState);
      setBooks(nextBooks);
      const firstTree = nextState.divineGeneral.trees[0]?.id;
      if (firstTree) setSelectedTreeId((current) => current || firstTree);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  useEffect(() => {
    if (view !== 'general-upgrades') return;
    let cancelled = false;
    void wp8ProgressionApi
      .getGeneralUpgradePage(upgradePageNo, 20, upgradeFilter || undefined)
      .then((page) => {
        if (cancelled) return;
        setUpgradePage(page);
        if (!upgradeFilter) {
          setInjectGeneralId((current) => current || page.rows[0]?.generalId || '');
        }
      })
      .catch(() => {
        if (!cancelled) setUpgradePage(null);
      });
    return () => {
      cancelled = true;
    };
  }, [view, upgradePageNo, upgradeFilter, upgradeReload]);

  const perform = async (
    key: string,
    task: () => Promise<Wp8ActionResponse>,
    successTitle: string,
    describe: (response: Wp8ActionResponse) => string,
  ): Promise<Wp8ActionResponse | null> => {
    if (busy) return null;
    setBusy(key);
    try {
      const response = await task();
      setState(response.state);
      void usePlayerStore.getState().fetchState({ silent: true });
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: successTitle,
        message: describe(response),
      });
      return response;
    } catch {
      return null;
    } finally {
      setBusy(null);
    }
  };

  const refreshBookList = async () => {
    setBooks(await wp8ProgressionApi.getGeneralBook());
  };

  const runShengjieDraw = (mode: 'free' | 'money' | 'gold') => {
    const bagId = state
      ? (selectedBagId ?? state.shengjie.bagId ?? state.shengjie.bags?.[0] ?? 1)
      : (selectedBagId ?? 1);
    const title = mode === 'free' ? '免费升阶抽卡' : mode === 'money' ? '铜钱升阶抽卡' : '元宝升阶抽卡';
    return perform(
      `sj-${mode}`,
      () => wp8ProgressionApi.drawShengjie(mode, bagId),
      title,
      (response) => {
        const card = response.result.card as { templateId?: string; cardRank?: number } | undefined;
        setLastShengjieDraw({
          isBaodi: resultBoolean(response.result, 'isBaodi') ?? false,
          rank: resultNumber(response.result, 'rank') ?? card?.cardRank ?? 0,
        });
        return card?.templateId ?? '已获得新卡牌';
      },
    );
  };

  const extractBattleReport = (result: Record<string, unknown>): BattleReport | undefined => {
    const parsed = BattleReportSchema.safeParse(result.battleReport);
    return parsed.success ? parsed.data : undefined;
  };

  /** 神将录收录：真实守卫战，失败时服务端不收录且前端必须如实提示失败而非成功。 */
  const acquireBookWithGuard = async (item: NonNullable<Wp8GeneralBookResponse['items'][number]>) => {
    if (busy) return;
    const key = `book-acquire-${item.id}`;
    setBusy(key);
    try {
      const response = await wp8ProgressionApi.acquireBook(item.id);
      setState(response.state);
      void usePlayerStore.getState().fetchState({ silent: true });
      const acquired = resultBoolean(response.result, 'acquired') === true;
      const won = resultBoolean(response.result, 'won');
      const rounds = resultNumber(response.result, 'rounds') ?? 0;
      if (acquired) {
        useUiStore.getState().pushToast({
          tone: 'reward',
          title: `神将录 #${item.origId} 已收录`,
          message: `守卫战胜利 · ${rounds} 回合 · ${item.bonusLabel}`,
        });
      } else if (won === false) {
        useUiStore.getState().pushToast({
          tone: 'error',
          title: '守卫战失败，神将录未收录',
          message: `经过 ${rounds} 回合未能战胜守卫（Lv.${item.guard?.enemyLevel ?? item.unlockLevel}），提升战力后再来挑战`,
        });
      } else {
        useUiStore.getState().pushToast({
          tone: 'info',
          title: '守卫战未分胜负',
          message: '本次未能战胜守卫，神将录未收录',
        });
      }
      if (item.owned || acquired) await refreshBookList();
    } catch {
      // apiRequest 已负责错误 Toast；这里只保留当前列表与状态。
    } finally {
      setBusy(null);
    }
  };

  /** 神将试炼：真实战斗+统一发奖，次数耗尽或未胜不发奖。 */
  const runDivineTrial = async (questId: string, treeName: string) => {
    if (busy) return;
    const key = `divine-quest-${questId}`;
    setBusy(key);
    try {
      const response = await wp8ProgressionApi.finishDivineQuest(questId);
      setState(response.state);
      void usePlayerStore.getState().fetchState({ silent: true });
      const won = resultBoolean(response.result, 'won') === true;
      const rounds = resultNumber(response.result, 'rounds') ?? 0;
      if (won) {
        useUiStore.getState().pushToast({
          tone: 'reward',
          title: `神将试炼·${treeName} 胜利`,
          message: `经过 ${rounds} 回合获胜，奖励已通过统一发奖通道入账`,
        });
      } else {
        useUiStore.getState().pushToast({
          tone: 'error',
          title: `神将试炼·${treeName} 失败`,
          message: `经过 ${rounds} 回合未能取胜，本次试炼次数已扣除且不发放奖励`,
        });
      }
    } catch {
      // apiRequest 已负责错误 Toast（含等级门槛 / 次数上限 / 重复完成）。
    } finally {
      setBusy(null);
    }
  };

  const currentTree = useMemo(() => {
    if (!state) return null;
    return (
      state.divineGeneral.trees.find((tree) => tree.id === selectedTreeId) ??
      state.divineGeneral.trees[0] ??
      null
    );
  }, [state, selectedTreeId]);

  if (loading) {
    return (
      <div
        data-testid="wp8-progression-panel"
        className="flex h-full min-h-[240px] items-center justify-center text-[14px] text-mist-300"
      >
        正在同步将星录、神将录与名将库存…
      </div>
    );
  }

  if (error || !state) {
    return (
      <div
        data-testid="wp8-progression-panel"
        className="flex h-full min-h-[240px] flex-col items-center justify-center gap-3 text-center"
      >
        <p className="text-[14px] text-cinnabar-400">深度养成数据加载失败</p>
        <SealButton variant="secondary" onClick={() => void loadAll()}>
          重新加载
        </SealButton>
      </div>
    );
  }

  const globalBusy = busy !== null;
  const bookItems = books?.items ?? [];
  const bookPageSize = 12;
  const bookTotalPages = Math.max(1, Math.ceil(bookItems.length / bookPageSize));
  const pagedBooks = bookItems.slice((bookPage - 1) * bookPageSize, bookPage * bookPageSize);
  const upgradeRecordByGeneral = new Map(
    state.generalUpgrades.records.map((record) => [record.generalId, record]),
  );
  const cardPageSize = 12;
  const cardTotalPages = Math.max(1, Math.ceil(state.shengjie.cards.length / cardPageSize));
  const safeCardPage = Math.min(cardPage, cardTotalPages);
  const pagedCards = state.shengjie.cards.slice(
    (safeCardPage - 1) * cardPageSize,
    safeCardPage * cardPageSize,
  );
  const generalUpgradeConsume = state.generalUpgrades.expConsume;
  const upgradeExpStep = Math.max(1, generalUpgradeConsume.expPerItem);
  const injectExpValue = Math.max(upgradeExpStep, Number(injectExp) || upgradeExpStep);
  const injectGeneralOptions = Array.from(
    new Set(
      [
        injectGeneralId.trim(),
        ...state.generalUpgrades.records.map((record) => record.generalId),
        ...(upgradePage?.rows ?? []).map((row) => String(row.generalId)),
      ].filter((id) => id.length > 0),
    ),
  );

  return (
    <div
      data-testid="wp8-progression-panel"
      className="flex h-full min-h-0 flex-col overflow-hidden px-3 pb-2"
    >
      <nav
        aria-label="兵书与星盘子页签"
        className="mb-1.5 flex shrink-0 items-center gap-1 overflow-x-auto pb-1 scrollbar-none"
      >
        {VIEWS.map((item) => {
          const Icon = item.icon;
          const active = view === item.key;
          return (
            <button
              key={item.key}
              type="button"
              data-testid={`wp8-tab-${item.key}`}
              aria-current={active ? 'page' : undefined}
              onClick={() => setView(item.key)}
              className={`${SUB_TAB} ${active ? SUB_TAB_ACTIVE : ''}`}
            >
              <Icon size={15} aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
        {view === 'general-book' ? (
          <div data-testid="wp8-general-book" className="space-y-3">
            <div className={CARD}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-display text-[16px] font-semibold text-gold-100">
                    神将录图鉴 · {books?.summary.owned ?? state.generalBook.ownedCount}/{books?.summary.total ?? books?.items.length ?? 0}
                  </h4>
                  <p className="text-[12px] text-mist-300">
                    达到条目的等级门槛并经守卫战检验（战斗胜利）后收录，激活图鉴加成；上阵切换会替换同槽位条目。
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="神将录上一页"
                    disabled={bookPage <= 1}
                    onClick={() => setBookPage((page) => Math.max(1, page - 1))}
                    className={MINI_BTN}
                  >
                    <ChevronLeft size={16} aria-hidden="true" />
                  </button>
                  <span className="text-[12px] tabular-nums text-mist-300">
                    {bookPage}/{bookTotalPages}
                  </span>
                  <button
                    type="button"
                    aria-label="神将录下一页"
                    disabled={bookPage >= bookTotalPages}
                    onClick={() => setBookPage((page) => Math.min(bookTotalPages, page + 1))}
                    className={MINI_BTN}
                  >
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {pagedBooks.map((item) => (
                  <article key={item.id} className="rounded-lg border border-gold-300/15 bg-ink-900/45 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-mist-100">
                          神将录 #{item.origId}
                        </div>
                        <div className="text-[12px] text-mist-300">
                          {item.bonusLabel} · Lv.{item.unlockLevel} · {item.generalLimit} 将
                        </div>
                        {item.guard ? (
                          <div className="text-[12px] text-mist-400" data-testid={`wp8-book-guard-${item.id}`}>
                            守卫战：{item.guard.enemyTemplateIds.length} 将 · 敌方 Lv.{item.guard.enemyLevel} · ★{item.guard.enemyStar} · 至多 {item.guard.maxRounds} 回合
                          </div>
                        ) : null}
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-1 text-[12px] ${
                          item.owned ? 'bg-jade-500/15 text-jade-300' : 'bg-ink-800 text-mist-300'
                        }`}
                      >
                        {item.owned ? (item.deployedSlot === null ? '已收录' : `槽 ${item.deployedSlot}`) : '未收录'}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {!item.owned ? (
                        <button
                          type="button"
                          disabled={globalBusy}
                          className={MINI_BTN}
                          onClick={() => void acquireBookWithGuard(item)}
                        >
                          守卫战 · 收录图鉴
                        </button>
                      ) : (
                        <>
                          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((slot) => (
                            <button
                              key={slot}
                              type="button"
                              disabled={globalBusy}
                              className={MINI_BTN}
                              onClick={() =>
                                void perform(
                                  `book-deploy-${item.id}-${slot}`,
                                  () => wp8ProgressionApi.deployBook(item.id, slot),
                                  `神将录 #${item.origId} 上阵`,
                                  () => `已部署至槽位 ${slot}`,
                                ).then(async (response) => {
                                  if (response) {
                                    await refreshBookList();
                                    setState(response.state);
                                  }
                                })
                              }
                            >
                              槽{slot}
                            </button>
                          ))}
                          <button
                            type="button"
                            disabled={globalBusy}
                            className={MINI_BTN}
                            onClick={() =>
                              void perform(
                                `book-remove-${item.id}`,
                                () => wp8ProgressionApi.deployBook(item.id, null),
                                `神将录 #${item.origId} 卸下`,
                                () => '已卸下图鉴阵容',
                              ).then(async (response) => {
                                if (response) {
                                  await refreshBookList();
                                  setState(response.state);
                                }
                              })
                            }
                          >
                            卸下
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {view === 'general-star' ? (
          <div data-testid="wp8-general-star" className="grid gap-3 xl:grid-cols-[1.15fr_0.85fr]">
            <section className={CARD}>
              <h4 className="font-display text-[16px] font-semibold text-gold-100">
                将星挑战 · 10 回合抢将战
              </h4>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <StatLine label="将星等级" value={`Lv.${state.generalStar.level}`} />
                <StatLine label="将星经验" value={state.generalStar.exp} />
                <StatLine
                  label="今日挑战"
                  value={`${state.generalStar.dailyUsed}/${state.generalStar.dailyLimit}`}
                />
                <StatLine
                  label="突破概率"
                  value={`${state.generalStar.breakthroughChancePct}%`}
                />
                <StatLine label="行动回合上限" value={`${state.generalStar.maxRound} 回合`} />
                <StatLine
                  label="免费复活"
                  value={`${Math.max(0, state.generalStar.reviveFreeLimit - state.generalStar.reviveFreeUsed)}/${state.generalStar.reviveFreeLimit}`}
                />
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <SealButton
                  variant="secondary"
                  loading={busy === 'star-refresh'}
                  disabled={globalBusy}
                  onClick={() =>
                    void perform(
                      'star-refresh',
                      () => wp8ProgressionApi.refreshGeneralStar(),
                      '将星池已刷新',
                      (response) => `本次消耗 ${JSON.stringify(response.result.cost)}`,
                    )
                  }
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  刷新将星池
                </SealButton>
                <SealButton
                  loading={busy === 'star-challenge'}
                  disabled={globalBusy}
                  onClick={() =>
                    void perform(
                      'star-challenge',
                      () => wp8ProgressionApi.challengeGeneralStar(),
                      '将星挑战结算',
                      (response) => {
                        const won = resultBoolean(response.result, 'won');
                        const rounds = resultNumber(response.result, 'rounds') ?? 0;
                        const expGained = Math.max(
                          0,
                          Math.floor(resultNumber(response.result, 'expGained') ?? 0),
                        );
                        const battleReport = extractBattleReport(response.result);
                        setLastStarBattle({
                          won: Boolean(won),
                          rounds,
                          rewards:
                            expGained > 0
                              ? [
                                  {
                                    type: 'CURRENCY',
                                    currencyId: 'general_star_exp',
                                    currencyLabel: '将星经验',
                                    amount: expGained,
                                  },
                                ]
                              : [],
                          ...(battleReport ? { battleReport } : {}),
                        });
                        return `已通过 ${rounds} 回合的真实战报结算`;
                      },
                    )
                  }
                >
                  <Swords size={15} aria-hidden="true" />
                  发起 10 回合挑战
                </SealButton>
                {state.generalStar.activeChallenge ? (
                  <SealButton
                    variant="secondary"
                    loading={busy === 'star-revive'}
                    disabled={globalBusy}
                    onClick={() =>
                      void perform(
                        'star-revive',
                        () =>
                          wp8ProgressionApi.reviveGeneralStar(
                            state.generalStar.activeChallenge?.id,
                          ),
                        '将星挑战复活',
                        (response) => {
                          const won = resultBoolean(response.result, 'won');
                          const rounds = resultNumber(response.result, 'rounds') ?? 0;
                          const expGained = Math.max(
                            0,
                            Math.floor(resultNumber(response.result, 'expGained') ?? 0),
                          );
                          const battleReport = extractBattleReport(response.result);
                          setLastStarBattle({
                            won: Boolean(won),
                            rounds,
                            rewards:
                              expGained > 0
                                ? [
                                    {
                                      type: 'CURRENCY',
                                      currencyId: 'general_star_exp',
                                      currencyLabel: '将星经验',
                                      amount: expGained,
                                    },
                                  ]
                                : [],
                            ...(battleReport ? { battleReport } : {}),
                          });
                          const free = resultBoolean(response.result, 'free');
                          return free ? '本次免费复活' : '已消耗元宝复活';
                        },
                      )
                    }
                  >
                    复活继续（{state.generalStar.reviveGoldCost} 元宝兜底）
                  </SealButton>
                ) : null}
              </div>
              {state.generalStar.activeChallenge ? (
                <p className="mt-2 text-[12px] text-amber-200">
                  未结算挑战 {state.generalStar.activeChallenge.id} · 第{' '}
                  {state.generalStar.activeChallenge.round} 轮 · 已复活{' '}
                  {state.generalStar.activeChallenge.usedRevives} 次
                </p>
              ) : null}
              {lastStarBattle ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <p className={`text-[12px] ${lastStarBattle.won ? 'text-jade-300' : 'text-cinnabar-400'}`}>
                    最近战报：{lastStarBattle.won ? '胜利' : '失败'} · {lastStarBattle.rounds} 回合
                  </p>
                  {lastStarBattle.battleReport ? (
                    <SealButton
                      variant="secondary"
                      onClick={() =>
                        openReportReplay(lastStarBattle.battleReport!, {
                          won: lastStarBattle.won,
                          source: 'wp8',
                          title: '将星挑战',
                          opponentName: '将星守关阵容',
                          chapterName: '将星录',
                          chapter: null,
                          rewards: lastStarBattle.rewards,
                        })
                      }
                      className="min-h-[40px] px-3 text-[12px]"
                      data-testid="wp8-star-3d-replay"
                    >
                      <Swords size={14} aria-hidden="true" />
                      3D 回放
                    </SealButton>
                  ) : null}
                </div>
              ) : null}
            </section>
            <section className={CARD}>
              <h4 className="mb-2 font-display text-[16px] font-semibold text-gold-100">
                抢将池 · 选择出战将
              </h4>
              {state.generalStar.pool.length === 0 ? (
                <p className="text-[13px] text-mist-300">将星池为空，请先点击「刷新将星池」。</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {state.generalStar.pool.map((entry) => {
                    const active = state.generalStar.selectedPoolId === entry.id;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        disabled={globalBusy}
                        onClick={() =>
                          void perform(
                            `star-select-${entry.id}`,
                            () => wp8ProgressionApi.selectGeneralStar(entry.id),
                            '已选定将星候选',
                            () => `${entry.name} · ${HERO_CLASS_LABELS[entry.heroClass as HeroClass] ?? entry.heroClass}`,
                          )
                        }
                        className={`min-h-[64px] rounded-xl border p-3 text-left transition-colors ${FOCUS_RING} ${
                          active
                            ? 'border-gold-200/80 bg-gold-300/12 text-gold-100'
                            : 'border-gold-300/15 bg-ink-900/45 text-mist-100 hover:border-gold-300/45'
                        }`}
                      >
                        <div className="text-[13px] font-semibold">{entry.name}</div>
                        <div className="text-[12px] text-mist-300">
                          {HERO_CLASS_LABELS[entry.heroClass as HeroClass] ?? entry.heroClass} · 职阶 {entry.classId} · 模板 {entry.sourceTemplateId}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
            <div className="space-y-3 xl:col-span-2">
              <GeneralStarLineupSection
                generalStar={state.generalStar}
                busy={globalBusy}
                onConfirm={(poolIds) =>
                  void perform(
                    'star-select-multi',
                    () => wp8ProgressionApi.selectGeneralStar(poolIds),
                    '已确认多将出战阵容',
                    (response) => {
                      const lineup = Array.isArray(response.result.lineupPoolIds)
                        ? response.result.lineupPoolIds.length
                        : poolIds.length;
                      return `已上阵 ${lineup} 名武将`;
                    },
                  )
                }
              />
              <GeneralStarReviveSection
                generalStar={state.generalStar}
                gold={state.player.gold}
                busy={globalBusy}
                onReviveTarget={(poolId) =>
                  void perform(
                    `star-revive-target-${poolId}`,
                    () =>
                      wp8ProgressionApi.reviveGeneralStar({
                        challengeId: state.generalStar.activeChallenge?.id,
                        poolId,
                      }),
                    '指定武将复活再战',
                    (response) => {
                      const won = resultBoolean(response.result, 'won') === true;
                      const free = resultBoolean(response.result, 'free') === true;
                      const rounds = resultNumber(response.result, 'rounds') ?? 0;
                      const expGained = Math.max(
                        0,
                        Math.floor(resultNumber(response.result, 'expGained') ?? 0),
                      );
                      const battleReport = extractBattleReport(response.result);
                      setLastStarBattle({
                        won,
                        rounds,
                        rewards:
                          expGained > 0
                            ? [
                                {
                                  type: 'CURRENCY',
                                  currencyId: 'general_star_exp',
                                  currencyLabel: '将星经验',
                                  amount: expGained,
                                },
                              ]
                            : [],
                        ...(battleReport ? { battleReport } : {}),
                      });
                      return `${free ? '本次免费复活' : '已消耗元宝复活'} · 再战 ${rounds} 回合 · ${won ? '胜利' : '未分胜负'}`;
                    },
                  )
                }
              />
            </div>
          </div>
        ) : null}

        {view === 'shengjie' ? (
          <div data-testid="wp8-shengjie" className="space-y-3">
            <section className={CARD}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-display text-[16px] font-semibold text-gold-100">
                    名将录·升阶抽卡与卡库
                  </h4>
                  <p className="text-[12px] text-mist-300">
                    免费剩余 {state.shengjie.freeDrawsRemaining} · 铜钱剩余{' '}
                    {state.shengjie.moneyDrawsRemaining}（{state.shengjie.moneyCost}）· 元宝剩余{' '}
                    {state.shengjie.goldDrawsRemaining}（{state.shengjie.goldCost}）
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <SealButton
                    variant="secondary"
                    loading={busy === 'sj-free'}
                    disabled={globalBusy || state.shengjie.freeDrawsRemaining <= 0}
                    onClick={() => void runShengjieDraw('free')}
                  >
                    免费抽卡
                  </SealButton>
                  <SealButton
                    variant="secondary"
                    loading={busy === 'sj-money'}
                    disabled={globalBusy || state.shengjie.moneyDrawsRemaining <= 0}
                    onClick={() => void runShengjieDraw('money')}
                  >
                    铜钱抽卡
                  </SealButton>
                  <SealButton
                    loading={busy === 'sj-gold'}
                    disabled={globalBusy || state.shengjie.goldDrawsRemaining <= 0}
                    onClick={() => void runShengjieDraw('gold')}
                  >
                    元宝抽卡
                  </SealButton>
                </div>
              </div>
              <div className="mt-2 grid gap-1 sm:grid-cols-3">
                {state.shengjie.resonances
                  .filter((item) => item.active)
                  .slice(0, 6)
                  .map((item) => (
                    <StatLine
                      key={item.id}
                      label={`共鸣 ${item.shengjieLevel} 阶（${item.needCount} 卡）`}
                      value={`${formatStatLabel(item.statType)} +${item.bonusValue}`}
                    />
                  ))}
              </div>
            </section>
            <ShengjieBagProgressSection
              shengjie={state.shengjie}
              selectedBagId={
                selectedBagId ?? state.shengjie.bagId ?? state.shengjie.bags?.[0] ?? 1
              }
              onSelectBag={setSelectedBagId}
              lastDraw={lastShengjieDraw}
              busy={globalBusy}
            />
            <section className={CARD}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-display text-[16px] font-semibold text-gold-100">
                  卡牌实例 · {state.shengjie.totalCards} 张
                </h4>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="名将卡牌上一页"
                    disabled={safeCardPage <= 1}
                    onClick={() => setCardPage((page) => Math.max(1, Math.min(page, cardTotalPages) - 1))}
                    className={MINI_BTN}
                  >
                    <ChevronLeft size={16} aria-hidden="true" />
                  </button>
                  <span className="text-[12px] tabular-nums text-mist-300">
                    {safeCardPage}/{cardTotalPages}
                  </span>
                  <button
                    type="button"
                    aria-label="名将卡牌下一页"
                    disabled={safeCardPage >= cardTotalPages}
                    onClick={() => setCardPage((page) => Math.min(cardTotalPages, page + 1))}
                    className={MINI_BTN}
                  >
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
              {state.shengjie.cards.length === 0 ? (
                <p className="text-[13px] text-mist-300">尚未抽到升阶卡牌。</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {pagedCards.map((card) => (
                    <article key={card.id} className="rounded-lg border border-gold-300/15 bg-ink-900/45 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold text-mist-100">
                            {card.templateId}
                          </div>
                          <div className="text-[12px] text-mist-300">
                            {card.cardRank} 阶 · 进度 {card.upgradeId}/{card.maxUpgradeId}
                          </div>
                        </div>
                        <span className="rounded-full bg-ink-800 px-2 py-1 text-[12px] text-gold-200">
                          {card.source}
                        </span>
                      </div>
                      <div className="mt-1 min-h-[18px] text-[12px] text-jade-300">
                        {card.bonuses.slice(0, 2).map(bonusText).join(' · ') || '基础卡牌'}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={globalBusy}
                          className={MINI_BTN}
                          onClick={() =>
                            void perform(
                              `sj-up-${card.id}`,
                              () => wp8ProgressionApi.upgradeShengjie(card.id),
                              '名将卡升阶',
                              () => '已消耗同名卡完成单步升阶',
                            )
                          }
                        >
                          单步升阶
                        </button>
                        <button
                          type="button"
                          disabled={globalBusy}
                          className={MINI_BTN}
                          onClick={() =>
                            void perform(
                              `sj-resolve-${card.id}`,
                              () => wp8ProgressionApi.resolveShengjie(card.id, 2),
                              '批量解析升阶',
                              (response) => `完成 ${String(response.result.stepsApplied ?? 0)} 步`,
                            )
                          }
                        >
                          解析 2 步
                        </button>
                        <button
                          type="button"
                          disabled={globalBusy}
                          className={MINI_BTN}
                          onClick={() =>
                            void perform(
                              `sj-ex-${card.id}`,
                              () => wp8ProgressionApi.exchangeShengjie(card.id),
                              '卡牌分解兑换',
                              (response) => {
                                const reward = response.result.reward as
                                  | { amount?: number }
                                  | undefined;
                                return `已兑换将魂 ${reward?.amount ?? 0}`;
                              },
                            )
                          }
                        >
                          拆为灵力
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
            <ShengjieDisassembleSection
              cards={state.shengjie.cards}
              generalSeal={state.shengjie.generalSeal}
              busy={globalBusy}
              lastResult={lastDisassemble}
              onDisassemble={(input) =>
                void perform(
                  `sj-disassemble-${input.templateId}`,
                  () => wp8ProgressionApi.disassembleShengjie(input),
                  '圣阶卡分解为将印',
                  (response) => {
                    const sealGained = resultNumber(response.result, 'sealGained') ?? 0;
                    const disassembledCount = resultNumber(response.result, 'disassembledCount') ?? input.count;
                    const nextSeal =
                      resultNumber(response.result, 'generalSeal') ?? state.shengjie.generalSeal ?? 0;
                    setLastDisassemble({ sealGained, disassembledCount });
                    return `分解 ${disassembledCount} 张，将印 +${sealGained}，当前余额 ${nextSeal}`;
                  },
                )
              }
            />
            <ShengjieBuySection
              cards={state.shengjie.cards}
              generalSeal={state.shengjie.generalSeal}
              busy={globalBusy}
              lastBought={lastBoughtCard}
              onBuy={(input) =>
                void perform(
                  `sj-buy-${input.templateId}`,
                  () => wp8ProgressionApi.buyShengjie(input),
                  '将印购买指定卡成功',
                  (response) => {
                    const templateId =
                      typeof response.result.templateId === 'string'
                        ? response.result.templateId
                        : input.templateId;
                    const sealCost = resultNumber(response.result, 'sealCost') ?? 0;
                    setLastBoughtCard({ templateId, sealCost });
                    return `获得 ${templateId}，消耗 ${sealCost} 将印，可前往升阶`;
                  },
                )
              }
            />
          </div>
        ) : null}

        {view === 'divine' ? (
          <div data-testid="wp8-divine" className="grid gap-3 xl:grid-cols-[0.82fr_1.18fr]">
            <section className={CARD}>
              <h4 className="font-display text-[16px] font-semibold text-gold-100">
                神将培养·试炼与兑换
              </h4>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <StatLine label="神将等级" value={`Lv.${state.divineGeneral.level}`} />
                <StatLine label="培养经验" value={state.divineGeneral.exp} />
                <StatLine label="橙魂" value={state.divineGeneral.soul} />
                <StatLine label="技能点" value={state.divineGeneral.skillPoints} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <SealButton
                  variant="secondary"
                  loading={busy === 'divine-train-1'}
                  disabled={globalBusy}
                  onClick={() =>
                    void perform(
                      'divine-train-1',
                      () => wp8ProgressionApi.trainDivine(1),
                      '神将培养',
                      (response) =>
                        `获得经验 ${String(response.result.expGained ?? 0)}，消耗铜钱 ${String(response.result.copperCost ?? 0)}`,
                    )
                  }
                >
                  培养 1 次
                </SealButton>
                <SealButton
                  variant="secondary"
                  loading={busy === 'divine-train-5'}
                  disabled={globalBusy}
                  onClick={() =>
                    void perform(
                      'divine-train-5',
                      () => wp8ProgressionApi.trainDivine(5),
                      '神将培养 ×5',
                      (response) => `获得经验 ${String(response.result.expGained ?? 0)}`,
                    )
                  }
                >
                  培养 5 次
                </SealButton>
                <SealButton
                  variant="secondary"
                  loading={busy === 'divine-soul'}
                  disabled={globalBusy}
                  onClick={() =>
                    void perform(
                      'divine-soul',
                      () => wp8ProgressionApi.exchangeDivine('soul', 1),
                      '兑换橙魂',
                      (response) => `橙魂 +${String(response.result.soulGained ?? 1)}`,
                    )
                  }
                >
                  铜钱换橙魂
                </SealButton>
                <SealButton
                  loading={busy === 'divine-skill'}
                  disabled={globalBusy}
                  onClick={() =>
                    void perform(
                      'divine-skill',
                      () => wp8ProgressionApi.exchangeDivine('skill', 1),
                      '橙魂换技能点',
                      (response) =>
                        `技能点 +${String(response.result.skillPointsGained ?? 0)}`,
                    )
                  }
                >
                  橙魂换技能点
                </SealButton>
              </div>
              <DivineSoulTierSection
                tiers={state.divineGeneral.orangeSoulTiers}
                soul={state.divineGeneral.soul}
                skillPoints={state.divineGeneral.skillPoints}
                busy={globalBusy}
                onExchange={(tierId, amount) =>
                  void perform(
                    `divine-soul-tier-${tierId}`,
                    () => wp8ProgressionApi.exchangeDivine('skill', amount, tierId),
                    `橙魂档位 ${tierId} 兑换`,
                    (response) => {
                      const unitCost =
                        state.divineGeneral.orangeSoulTiers?.find((tier) => tier.tierId === tierId)
                          ?.orangeCost ?? 0;
                      const cost = resultNumber(response.result, 'soulCost') ?? unitCost * amount;
                      const gained = resultNumber(response.result, 'skillPointsGained') ?? 0;
                      return `消耗 ${cost} 橙魂，技能点 +${gained}`;
                    },
                  )
                }
              />
              <h5 className="mt-4 text-[13px] font-semibold text-gold-100">专属试炼任务</h5>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {state.divineGeneral.trees.map((tree) => {
                  const treeRowId = parseTreeNumber(tree.id);
                  const questId = `divine_quest_${treeRowId}`;
                  const trial = (state.divineGeneral.trials ?? []).find((item) => item.treeId === treeRowId);
                  const done = trial?.completed ?? state.divineGeneral.completedQuestIds.includes(questId);
                  const attemptsLeft = trial ? Math.max(0, trial.dailyLimit - trial.attemptsUsed) : null;
                  const exhausted = attemptsLeft !== null && attemptsLeft <= 0;
                  return (
                    <button
                      key={tree.id}
                      type="button"
                      data-testid={`wp8-divine-trial-${tree.id}`}
                      disabled={globalBusy || done || exhausted}
                      onClick={() => void runDivineTrial(questId, tree.name)}
                      className={`min-h-[56px] rounded-xl border p-2.5 text-left transition-colors ${FOCUS_RING} ${
                        done
                          ? 'border-jade-400/35 bg-jade-500/10 text-jade-300'
                          : 'border-gold-300/18 bg-ink-900/45 text-mist-100 hover:border-gold-300/55'
                      }`}
                    >
                      <div className="text-[13px] font-semibold">
                        试炼 #{treeRowId} · {tree.name}
                      </div>
                      <div className="text-[12px] text-mist-300">
                        {done
                          ? '已通关'
                          : exhausted
                            ? '今日试炼次数已用尽'
                            : '真实战斗 · 胜利后经统一发奖通道入账'}
                      </div>
                      {trial ? (
                        <div
                          className="text-[12px] text-mist-400"
                          data-testid={`wp8-divine-trial-meta-${tree.id}`}
                        >
                          门槛 Lv.{trial.minPlayerLevel} · 敌 {trial.enemyTemplateIds.length} 将 Lv.{trial.enemyLevel} ★{trial.enemyStar} ·
                          今日 {trial.attemptsUsed}/{trial.dailyLimit} · 橙魂 +{trial.soulReward} · 技能点 +{trial.skillPointReward}
                        </div>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </section>
            <section className={CARD}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-display text-[16px] font-semibold text-gold-100">
                    神将星图 · 已点亮 {state.divineGeneral.ownedNodeIds.length}/{state.divineGeneral.nodes.length}
                  </h4>
                  <p className="text-[12px] text-mist-300">
                    共 {state.divineGeneral.trees.length} 棵星树 {state.divineGeneral.nodes.length} 个星位，点亮消耗技能点并实时进入战斗属性。
                  </p>
                </div>
                <SelectMenu
                  ariaLabel="选择神将星树"
                  value={currentTree?.id ?? ''}
                  onChange={setSelectedTreeId}
                  className="min-w-[210px]"
                  options={state.divineGeneral.trees.map((tree) => ({
                    value: tree.id,
                    label: `${tree.name}（${tree.startId}–${tree.maxId}）`,
                  }))}
                />
              </div>
              {currentTree ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                  {state.divineGeneral.nodes
                    .filter((node) => {
                      const id = Number(node.id);
                      return id >= currentTree.startId && id <= currentTree.maxId;
                    })
                    .map((node) => {
                      const owned = state.divineGeneral.ownedNodeIds.includes(node.id);
                      const affordable = state.divineGeneral.skillPoints >= node.skillPointCost;
                      return (
                        <button
                          key={node.id}
                          type="button"
                          disabled={globalBusy || owned || !affordable}
                          onClick={() =>
                            void perform(
                              `divine-node-${node.id}`,
                              () => wp8ProgressionApi.starDivine(node.id),
                              '神将星节点点亮',
                              () => `节点 #${node.id} · 技能点 -${node.skillPointCost}`,
                            )
                          }
                          className={`min-h-[72px] rounded-xl border p-2.5 text-left transition-colors ${FOCUS_RING} ${
                            owned
                              ? 'border-jade-400/45 bg-jade-500/12 text-jade-300'
                              : affordable
                                ? 'border-gold-300/22 bg-ink-900/50 text-mist-100 hover:border-gold-200/70'
                                : 'border-gold-300/10 bg-ink-950/45 text-mist-400'
                          }`}
                        >
                          <div className="text-[12px] font-semibold">星位 {node.id}</div>
                          <div className="text-[12px] text-mist-300">{node.spec}</div>
                          <div className="text-[12px]">
                            {node.skillPointCost} 技能点 · 战力 {node.powerValue}
                          </div>
                        </button>
                      );
                    })}
                </div>
              ) : null}
            </section>
          </div>
        ) : null}

        {view === 'book-copy' ? (
          <div data-testid="wp8-book-copy" className="grid gap-3 xl:grid-cols-[0.85fr_1.15fr]">
            <section className={CARD}>
              <h4 className="font-display text-[16px] font-semibold text-gold-100">残卷抄录</h4>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <StatLine label="残卷库存" value={state.bookCopy.scrolls} />
                <StatLine
                  label="今日免费抄录"
                  value={`${state.bookCopy.freeUsed}/${state.bookCopy.freeLimit}`}
                />
                <StatLine label="免费冷却" value={`${Math.round(state.bookCopy.freeCooldownMs / 1000)} 秒`} />
                <StatLine label="元宝抄录成本" value={`${state.bookCopy.goldCost} 元宝`} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <SealButton
                  variant="secondary"
                  loading={busy === 'copy-free'}
                  disabled={globalBusy}
                  onClick={() =>
                    void perform(
                      'copy-free',
                      () => wp8ProgressionApi.freeBookCopy(),
                      '已加入免费抄录队列',
                      () => '完成后请到右侧领取残卷',
                    )
                  }
                >
                  免费抄录
                </SealButton>
                <SealButton
                  loading={busy === 'copy-gold'}
                  disabled={globalBusy}
                  onClick={() =>
                    void perform(
                      'copy-gold',
                      () => wp8ProgressionApi.goldBookCopy(),
                      '已加入元宝抄录队列',
                      (response) => `消耗 ${String(resultNumber(response.result, 'goldCost') ?? state.bookCopy.goldCost)} 元宝`,
                    )
                  }
                >
                  元宝抄录
                </SealButton>
              </div>
            </section>
            <section className={CARD}>
              <h4 className="mb-2 font-display text-[16px] font-semibold text-gold-100">
                抄录队列 · {state.bookCopy.queue.length}
              </h4>
              {state.bookCopy.queue.length === 0 ? (
                <p className="text-[13px] text-mist-300">当前没有待领取的抄录任务。</p>
              ) : (
                <div className="space-y-2">
                  {state.bookCopy.queue.map((job) => (
                    <article
                      key={job.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gold-300/15 bg-ink-900/45 p-3"
                    >
                      <div>
                        <div className="text-[13px] font-semibold text-mist-100">
                          {job.kind === 'gold' ? '元宝抄录' : '免费抄录'} · 基础 {job.quantity} 残卷
                        </div>
                        <div className="text-[12px] text-mist-300">
                          暴击 {job.critChance}% ×{job.critRatio} · 预计完成{' '}
                          {new Date(job.readyAt).toLocaleTimeString('zh-CN', { hour12: false })}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={globalBusy || job.readyAt > Date.now()}
                        onClick={() =>
                          void perform(
                            `copy-claim-${job.id}`,
                            () => wp8ProgressionApi.claimBookCopy(job.id),
                            '残卷抄录领取',
                            (response) => `获得残卷 ${String(response.result.quantity ?? 0)}`,
                          )
                        }
                        className={MINI_BTN}
                      >
                        {job.readyAt > Date.now() ? '抄录中' : '领取残卷'}
                      </button>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : null}

        {view === 'general-upgrades' ? (
          <div data-testid="wp8-general-upgrades" className="space-y-2.5">
            <section className={CARD}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-display text-[15px] font-semibold text-gold-100">
                    将星录 · 名将共修
                  </h4>
                  <p className="text-[12px] text-mist-300">
                    为麾下名将注入修为经验（每 {generalUpgradeConsume.expPerItem} 经验消耗{' '}
                    {generalUpgradeConsume.copperCost} 铜钱），按配置经验表逐级突破。
                  </p>
                </div>
                {upgradeFilter ? (
                  <button
                    type="button"
                    className={MINI_BTN}
                    onClick={() => {
                      setUpgradePageNo(1);
                      setUpgradeFilter('');
                    }}
                  >
                    查看全部名将
                  </button>
                ) : null}
              </div>
              <div className="mt-2.5 grid gap-2 sm:grid-cols-[minmax(160px,1fr)_minmax(220px,1.4fr)_auto] sm:items-end">
                <div className="space-y-1">
                  <span className="block text-[12px] text-mist-300">选择共修名将</span>
                  <SelectMenu
                    ariaLabel="注入经验武将"
                    value={injectGeneralId}
                    onChange={(nextId) => {
                      setInjectGeneralId(nextId);
                      setUpgradePageNo(1);
                      setUpgradeFilter(nextId);
                    }}
                    placeholder="选择将星录名将"
                    options={injectGeneralOptions.map((id) => ({
                      value: id,
                      label: `名将卷宗 · ${id}`,
                    }))}
                  />
                </div>
                <div className="space-y-1">
                  <span className="block text-[12px] text-mist-300">注入经验数量</span>
                  <QuantityStepper
                    ariaLabel="注入经验数量"
                    value={injectExpValue}
                    min={upgradeExpStep}
                    max={upgradeExpStep * 50}
                    step={upgradeExpStep}
                    tone="stage"
                    onChange={(next) => setInjectExp(String(next))}
                  />
                </div>
                <SealButton
                  variant="secondary"
                  loading={busy === 'record-inject'}
                  disabled={globalBusy || injectGeneralId.trim().length === 0}
                  onClick={() =>
                    void perform(
                      'record-inject',
                      () =>
                        wp8ProgressionApi.injectGeneralUpgrade(
                          injectGeneralId.trim(),
                          injectExpValue,
                        ),
                      '将星录经验注入',
                      (response) => `当前经验 ${String(response.result.exp ?? 0)}`,
                    ).then((response) => {
                      if (response) setUpgradeReload((value) => value + 1);
                    })
                  }
                >
                  注入经验
                </SealButton>
              </div>
              <div className="thin-scroll mt-2 grid max-h-[220px] gap-2 overflow-y-auto sm:grid-cols-2">
                {state.generalUpgrades.records.map((record) => (
                  <article
                    key={record.generalId}
                    className="rounded-xl border border-gold-300/18 bg-ink-950/45 px-3 py-2 text-[12px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-gold-100">{record.generalId}</span>
                      <span className="shrink-0 tabular-nums text-mist-200">
                        Lv.{record.level}/{record.maxLevel}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 tabular-nums text-mist-300">
                      <span>经验 {record.exp}/{record.nextExp ?? 'MAX'}</span>
                      <span>消耗 {record.nextCost ?? '—'}</span>
                    </div>
                    <div className="mt-1 truncate text-mist-400">
                      {record.bonuses.slice(0, 2).map((bonus) => `${formatWp8Scope(bonus.scope)}·${formatWp8Stat(bonus.stat)} +${bonus.value}`).join(' / ') || '暂无附加词条'}
                    </div>
                  </article>
                ))}
                {state.generalUpgrades.records.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-gold-300/20 px-3 py-4 text-center text-[12px] text-mist-300 sm:col-span-2">
                    尚未注入任何将星录武将，可从下方名册选择后注入。
                  </div>
                ) : null}
              </div>
            </section>

            <section className={CARD}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="text-[13px] text-mist-300">
                  共 {upgradePage?.total ?? state.generalUpgrades.configRows} 行 · 第{' '}
                  {upgradePage?.page ?? upgradePageNo}/
                  {Math.max(1, Math.ceil((upgradePage?.total ?? state.generalUpgrades.configRows) / 20))}{' '}
                  页
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="将星录上一页"
                    disabled={upgradePageNo <= 1}
                    onClick={() => setUpgradePageNo((page) => Math.max(1, page - 1))}
                    className={MINI_BTN}
                  >
                    <ChevronLeft size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="将星录下一页"
                    disabled={
                      upgradePage !== null &&
                      upgradePageNo >= Math.max(1, Math.ceil(upgradePage.total / upgradePage.pageSize))
                    }
                    onClick={() => setUpgradePageNo((page) => page + 1)}
                    className={MINI_BTN}
                  >
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="grid gap-2 lg:grid-cols-2">
                {(upgradePage?.rows ?? []).map((row) => {
                  const owned = upgradeRecordByGeneral.get(row.generalId);
                  return (
                    <article
                      key={row.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gold-300/15 bg-ink-900/45 p-3"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-mist-100">
                          #{row.id} · {row.generalId} → Lv.{row.level}
                        </div>
                        <div className="text-[12px] text-mist-300">
                          需经验 {row.exp} · 单将 {row.singleType}/{row.singleParam} · 全队{' '}
                          {row.totalType}/{row.totalParam} · 成本 {row.cost}
                        </div>
                        {owned ? (
                          <div className="text-[12px] text-jade-300">
                            当前 Lv.{owned.level} · 经验 {owned.exp}
                          </div>
                        ) : null}
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          disabled={globalBusy}
                          className={MINI_BTN}
                          onClick={() =>
                            void perform(
                              `record-inject-row-${row.generalId}`,
                              () => wp8ProgressionApi.injectGeneralUpgrade(row.generalId, 100),
                              '注入 100 将星录经验',
                              (response) => `当前经验 ${String(response.result.exp ?? 0)}`,
                            ).then((response) => {
                              if (response) setUpgradeReload((value) => value + 1);
                            })
                          }
                        >
                          注入100
                        </button>
                        <button
                          type="button"
                          disabled={globalBusy}
                          className={MINI_BTN}
                          onClick={() =>
                            void perform(
                              `record-upgrade-row-${row.generalId}`,
                              () => wp8ProgressionApi.upgradeGeneralRecord(row.generalId),
                              '将星录升级',
                              (response) => `升至 Lv.${String(response.result.level ?? '')}`,
                            ).then((response) => {
                              if (response) setUpgradeReload((value) => value + 1);
                            })
                          }
                        >
                          升级
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          </div>
        ) : null}
      </div>
    </div>
  );
}
