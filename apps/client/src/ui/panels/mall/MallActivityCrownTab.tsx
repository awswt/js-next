import { useState } from 'react';
import { Award, Crown, Send } from 'lucide-react';
import type { MallCrownApplicationView, MallOverviewResponse } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { MALL_CARD, MALL_PRIMARY_BTN, formatTimeShort } from './mall-shared';

interface MallActivityCrownTabProps {
  overview: MallOverviewResponse;
  applications: MallCrownApplicationView[];
  busyKey: string | null;
  onApplyCrown: (title: string, note: string) => Promise<boolean>;
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  pending: { label: '审核中', cls: 'bg-[rgba(229,179,70,0.25)] text-[#fae0a2]' },
  approved: { label: '已通过', cls: 'bg-[rgba(48,148,96,0.3)] text-[#9be7b9]' },
  rejected: { label: '已驳回', cls: 'bg-[rgba(196,65,52,0.3)] text-[#f5b4ac]' },
};

export function MallActivityCrownTab({
  overview,
  applications,
  busyKey,
  onApplyCrown,
}: MallActivityCrownTabProps) {
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const submitting = busyKey === 'crown:apply';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (trimmed.length < 2) return;
    const ok = await onApplyCrown(trimmed, note.trim());
    if (ok) {
      setTitle('');
      setNote('');
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-1.5 overflow-x-hidden">
      {/* 仙途成长与元宝消耗汇总 */}
      <div className="grid grid-cols-2 gap-1.5">
        <div className={`${MALL_CARD} flex min-w-0 items-center gap-2 px-2.5 py-1.5`}>
          <Award size={16} className="shrink-0 text-[#f2d58f]" aria-hidden="true" />
          <div className="min-w-0">
            <div className="text-[11px] text-[#b9b2a1]">当前仙缘等级</div>
            <div className="tabular truncate text-[13px] font-bold text-[#fae7b5]">
              VIP {overview.wallet.vipLevel}（成长 {formatNumber(overview.wallet.vipGrowth)}）
            </div>
          </div>
        </div>
        <div className={`${MALL_CARD} flex min-w-0 items-center gap-2 px-2.5 py-1.5`}>
          <Crown size={16} className="shrink-0 text-[#f2b857]" aria-hidden="true" />
          <div className="min-w-0">
            <div className="text-[11px] text-[#b9b2a1]">累计消耗元宝</div>
            <div className="tabular truncate text-[13px] font-bold text-[#fae7b5]">
              {formatNumber(overview.activitySummary.totalGoldSpent)} 元宝
            </div>
          </div>
        </div>
      </div>

      {/* 殿堂题名申请表单（严格控宽杜绝 640px 横屏提交按钮右溢） */}
      <form onSubmit={handleSubmit} className={`${MALL_CARD} space-y-1.5 p-2.5`}>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <h4 className="text-[13px] font-bold text-[#f7e9c4]">荣耀题名申请</h4>
          <span className="text-[11px] text-[#a7a08f]">
            {overview.flags.crownApplyEnabled
              ? '审核结果将通过游戏内传书信箱通知'
              : '当前暂未开放申请'}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <input
            type="text"
            value={title}
            maxLength={12}
            disabled={!overview.flags.crownApplyEnabled || submitting}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="期望殿堂冠名（2–12 字）"
            className="min-h-[40px] w-full min-w-0 rounded-md border border-[rgba(236,217,173,0.28)] bg-[rgba(10,16,28,0.8)] px-2.5 text-[12px] text-[#f3edde] placeholder:text-[#7f7b70] focus:border-[#f2d58f] focus:outline-none"
          />
          <input
            type="text"
            value={note}
            maxLength={120}
            disabled={!overview.flags.crownApplyEnabled || submitting}
            onChange={(e) => setNote(e.target.value)}
            placeholder="题名寄语（可选）"
            className="min-h-[40px] w-full min-w-0 rounded-md border border-[rgba(236,217,173,0.28)] bg-[rgba(10,16,28,0.8)] px-2.5 text-[12px] text-[#f3edde] placeholder:text-[#7f7b70] focus:border-[#f2d58f] focus:outline-none"
          />
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={
              !overview.flags.crownApplyEnabled ||
              busyKey !== null ||
              title.trim().length < 2
            }
            className={`${MALL_PRIMARY_BTN} min-h-[40px] shrink-0 whitespace-nowrap px-4`}
          >
            <Send size={13} aria-hidden="true" />
            {submitting ? '提交中…' : '提交题名'}
          </button>
        </div>
      </form>

      {/* 我的申请记录 */}
      <div className={`${MALL_CARD} overflow-hidden`}>
        <div className="border-b border-[rgba(236,217,173,0.14)] px-3 py-2 text-[12px] font-bold text-[#e6d6a8]">
          我的冠名申请（{applications.length}）
        </div>
        {applications.length === 0 ? (
          <div className="py-6 text-center text-[12px] text-[#9e9788]">暂无申请记录</div>
        ) : (
          <div className="divide-y divide-[rgba(236,217,173,0.12)]">
            {applications.map((app) => {
              const meta = STATUS_META[app.status] ?? STATUS_META.pending!;
              return (
                <div
                  key={app.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[12px]"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#f3edde]">{app.requestedTitle}</div>
                    <div className="tabular text-[12px] text-[#9e9788]">
                      {formatTimeShort(app.createdAt)}
                      {app.reviewNote ? ` · 审核备注：${app.reviewNote}` : ''}
                    </div>
                  </div>
                  <span className={`rounded px-2 py-0.5 text-[10px] font-semibold ${meta.cls}`}>
                    {meta.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
