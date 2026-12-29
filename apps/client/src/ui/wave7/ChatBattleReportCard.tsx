/**
 * 世界聊天消息内嵌战报卡片（T7-C1）。
 * ref: PHASE-7-TASK-LIST §四 T7-C1 7. C 世界聊天卡片渲染
 */
import { PlayCircle } from 'lucide-react';
import type { ChatBattleReportCard as ChatBattleReportCardData } from '@js/shared';

export interface ChatBattleReportCardProps {
  card: ChatBattleReportCardData;
  onWatch: (reportId: string, token: string) => void;
}

export function ChatBattleReportCard({ card, onWatch }: ChatBattleReportCardProps) {
  return (
    <div
      data-testid={`chat-report-card-${card.reportId}`}
      className="mt-2 flex items-center gap-2 rounded-xl border border-gold-300/45 bg-gold-300/10 px-2.5 py-2"
    >
      <PlayCircle size={20} className="shrink-0 text-gold-200" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-semibold text-gold-100">{card.title}</p>
        <p className="text-[12px] text-mist-300">战报回放 · 点击观看</p>
      </div>
      <button
        type="button"
        data-testid={`chat-report-watch-${card.reportId}`}
        onClick={() => onWatch(card.reportId, card.shareToken)}
        className="inline-flex min-h-[44px] items-center rounded-xl border border-gold-300/55 bg-gold-300/18 px-3 text-[12px] font-semibold text-gold-100 transition-colors hover:border-gold-300/80"
      >
        观看
      </button>
    </div>
  );
}
