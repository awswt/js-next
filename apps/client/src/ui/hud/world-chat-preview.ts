import type { ChatMessageState } from '@js/shared';

export function formatWorldChatPreview(messages: readonly ChatMessageState[]): string {
  const latestMessage = messages[messages.length - 1];
  return latestMessage
    ? `${latestMessage.senderName}：${latestMessage.content}`
    : '点击查看世界频道最新消息';
}
