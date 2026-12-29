import { openCapitalMonstersModal } from './capital-monsters-bus';

/**
 * 主城驱怪 HUD 入口（始终可见的 DOM 按钮）：
 * 3D 模型 / 气泡点击精度受限，这里提供确定性入口，点击后通过 `openCapitalMonstersModal()`
 * 打开 ModalHost 注册的 `capital-monsters` 面板（内含本人怪物挑战/清剿与好友助战视图）。
 *
 * 独立成文件以便单测直接渲染真实按钮并触发其 onClick（不引入 Three.js 场景依赖）。
 */
export function CapitalMonsterEntryButton({
  activeCount,
  onClick = openCapitalMonstersModal,
}: {
  activeCount: number;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      data-testid="capital-monsters-entry"
      onClick={onClick}
      className="pointer-events-auto min-h-11 rounded-xl border border-gold-300/60 bg-[#12233d]/88 px-4 py-2 text-sm font-semibold text-gold-100 shadow-lg active:scale-95"
    >
      主城驱怪{activeCount > 0 ? ` · 可挑战 ${activeCount}` : ''}
    </button>
  );
}
