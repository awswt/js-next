/**
 * R3-C Ch.25/26：兵书残卷 · 秘术研习面板。
 *
 * 数据来自权威接口 GET /r3c/tech-tree/state：展示兵书残卷余额、研究队列、
 * 每个科技节点的下一级消耗（铜钱 / 灵气 / 兵书残卷）、前置未满足项与不可研习原因；
 * 研习 / 排队研习调用 POST /r3c/tech-tree/research，由服务端校验前置并扣减铜钱、灵气与残卷。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, ScrollText } from 'lucide-react';
import type { R3cTechNodeView, R3cTechStateResponse } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { r3cProgressionApi } from '../../../net/r3c-progression-api';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';

/** 每次展开的节点数量（纯展示分页，不参与任何数值计算）。 */
const BOARD_PAGE_SIZE = 24;

export function TechScrollBoard() {
  const pushToast = useUiStore((state) => state.pushToast);
  const [data, setData] = useState<R3cTechStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [branch, setBranch] = useState<number | null>(null);
  const [visibleCount, setVisibleCount] = useState(BOARD_PAGE_SIZE);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      setData(await r3cProgressionApi.techState());
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const activeNodes = useMemo<R3cTechNodeView[]>(() => {
    if (!data) return [];
    return branch === null ? data.nodes : data.nodes.filter((node) => node.branch === branch);
  }, [branch, data]);

  const visibleNodes = activeNodes.slice(0, visibleCount);

  const research = useCallback(
    async (node: R3cTechNodeView, queue: boolean) => {
      if (busy !== null) return;
      setBusy(`${queue ? 'queue' : 'up'}:${node.id}`);
      try {
        const res = await r3cProgressionApi.researchTech(node.id, queue);
        setData(res.state);
        pushToast({
          tone: 'success',
          title: queue ? `已加入研习队列：${node.name}` : `研习完成：${node.name}`,
          message: res.scrollsSpent > 0 ? `消耗兵书残卷 ${res.scrollsSpent} 卷` : res.message,
        });
      } catch {
        // apiRequest 已弹出统一错误提示
      } finally {
        setBusy(null);
      }
    },
    [busy, pushToast],
  );

  if (loading && !data) {
    return (
      <div
        data-testid="r3c-tech-scroll-board"
        className="flex min-h-0 flex-1 items-center justify-center rounded-xl border border-gold-300/20 bg-ink-950/40 text-[14px] text-mist-300"
      >
        正在展开秘术典籍…
      </div>
    );
  }

  if (failed && !data) {
    return (
      <div
        data-testid="r3c-tech-scroll-board"
        className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-gold-300/20 bg-ink-950/40"
      >
        <p className="text-[14px] text-cinnabar-400">秘术典籍读取失败</p>
        <SealButton variant="secondary" onClick={() => void load()} className="px-4">
          <RefreshCw size={14} aria-hidden="true" />
          重新加载
        </SealButton>
      </div>
    );
  }

  if (!data) return null;

  const queueFull = data.queue.length >= data.queueSlots;

  return (
    <div
      data-testid="r3c-tech-scroll-board"
      className="thin-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto rounded-xl border border-gold-300/20 bg-ink-950/45 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[15px] font-semibold text-gold-100">
          <ScrollText size={18} aria-hidden="true" />
          兵书残卷 · 秘术研习
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <span
            data-testid="r3c-tech-scroll-balance"
            className="rounded-full border border-gold-300/30 bg-gold-300/10 px-2.5 py-1 text-gold-100"
          >
            兵书残卷 {formatNumber(data.scrolls)} 卷
          </span>
          <span className="text-mist-300">
            已研习 {data.totals.researchedNodes}/{data.totals.nodeCount} 项 · 累计 {data.totals.totalLevels} 级
          </span>
          <span className="text-mist-300">
            研习队列 {data.queue.length}/{data.queueSlots}
          </span>
          <SealButton
            variant="secondary"
            loading={loading}
            disabled={busy !== null}
            onClick={() => void load()}
            className="min-h-[36px] px-3 text-[12px]"
          >
            <RefreshCw size={13} aria-hidden="true" />
            刷新
          </SealButton>
        </div>
      </div>

      <p className="text-[12px] text-mist-400">
        研习秘术消耗铜钱、灵气与兵书残卷；兵书残卷可通过兵书抄录与奖励获得。
      </p>

      {data.queue.length > 0 ? (
        <div
          data-testid="r3c-tech-queue"
          className="rounded-[12px] border border-white/10 bg-white/[0.03] px-3 py-2 text-[12px] text-mist-200"
        >
          {data.queue.map((entry) => (
            <div key={`${entry.nodeId}:${entry.targetLevel}`}>
              研习中：节点 #{entry.nodeId} → Lv.{entry.targetLevel}，约{' '}
              {Math.max(1, Math.ceil(entry.remainingMs / 60000))} 分钟后完成
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-pressed={branch === null}
          onClick={() => {
            setBranch(null);
            setVisibleCount(BOARD_PAGE_SIZE);
          }}
          className={`min-h-[36px] rounded-full px-3 text-[12px] ${
            branch === null ? 'bg-gold-300/20 text-gold-100' : 'text-mist-300 hover:bg-white/[0.06]'
          } ${FOCUS_RING}`}
        >
          全部 {data.totals.nodeCount}
        </button>
        {data.branches.map((item) => (
          <button
            key={item.branch}
            type="button"
            aria-pressed={branch === item.branch}
            onClick={() => {
              setBranch(item.branch);
              setVisibleCount(BOARD_PAGE_SIZE);
            }}
            className={`min-h-[36px] rounded-full px-3 text-[12px] ${
              branch === item.branch
                ? 'bg-gold-300/20 text-gold-100'
                : 'text-mist-300 hover:bg-white/[0.06]'
            } ${FOCUS_RING}`}
          >
            {item.label} {item.researchedNodes}/{item.nodeCount}
          </button>
        ))}
      </div>

      {visibleNodes.length === 0 ? (
        <p className="rounded-[14px] border border-white/10 bg-white/[0.03] p-3 text-[12px] text-mist-400">
          该分支下没有可研习的秘术节点。
        </p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {visibleNodes.map((node) => {
            const cost = node.nextCost;
            return (
              <article
                key={node.id}
                data-testid={`r3c-tech-node-${node.id}`}
                className="flex flex-col gap-1.5 rounded-[14px] border border-white/10 bg-white/[0.035] p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-semibold text-gold-100">
                      {node.name}
                    </div>
                    <div className="text-[12px] text-mist-400">
                      节点 #{node.id} · {node.type} +{formatNumber(node.param)}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full border border-gold-300/25 px-2 py-0.5 text-[12px] text-gold-200">
                    Lv.{node.currentLevel}/{node.maxLevel}
                  </span>
                </div>
                {cost ? (
                  <div className="rounded-[10px] bg-ink-950/40 px-2.5 py-1.5 text-[12px] text-mist-200">
                    下一级消耗：铜钱 {formatNumber(cost.copper)} · 灵气 {formatNumber(cost.spirit)} · 残卷{' '}
                    {cost.scrolls} 卷
                  </div>
                ) : (
                  <div className="rounded-[10px] bg-ink-950/40 px-2.5 py-1.5 text-[12px] text-jade-300">
                    已达最高等级
                  </div>
                )}
                {node.missingPrerequisiteIds.length > 0 ? (
                  <div className="text-[12px] text-cinnabar-400">
                    需先研习前置秘术：
                    {node.missingPrerequisiteIds.map((id) => `#${id}`).join('、')}
                  </div>
                ) : node.blockedMessage ? (
                  <div className="text-[12px] text-cinnabar-400">{node.blockedMessage}</div>
                ) : null}
                <div className="mt-auto flex flex-wrap gap-2">
                  <SealButton
                    variant="primary"
                    loading={busy === `up:${node.id}`}
                    disabled={busy !== null || !node.canResearch}
                    onClick={() => void research(node, false)}
                    className="min-h-[40px] px-3 text-[12px]"
                  >
                    研习
                  </SealButton>
                  <SealButton
                    variant="secondary"
                    loading={busy === `queue:${node.id}`}
                    disabled={busy !== null || !node.canResearch || queueFull}
                    onClick={() => void research(node, true)}
                    className="min-h-[40px] px-3 text-[12px]"
                  >
                    排队研习
                  </SealButton>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {activeNodes.length > visibleCount ? (
        <button
          type="button"
          onClick={() => setVisibleCount((count) => count + BOARD_PAGE_SIZE)}
          className={`mx-auto min-h-[40px] rounded-full border border-gold-300/30 bg-gold-300/10 px-4 text-[12px] text-gold-100 ${FOCUS_RING}`}
        >
          展开更多秘术（剩余 {activeNodes.length - visibleCount}）
        </button>
      ) : null}
    </div>
  );
}
