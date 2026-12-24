/**
 * Phase 4 排兵布阵面板。
 *
 * 交互（Pointer Events，鼠标与触屏共用同一套逻辑，touch-action: none）：
 *  - 点击：先点武将卡选中，再点九宫格阵位落位；已上阵武将可再选后换位；
 *  - 拖拽：候补武将拖入空位/已上阵阵位（替换，原阵位清空）；阵位间拖拽互换；阵位拖回武将列表下阵；
 *  - 拖拽期间使用 setPointerCapture 跟手并渲染跟手浮层，松手按落点命中阵位/武将列表结算；
 *  - 主角（isMainHero）必须上阵且不可下阵（拖到列表会被拒绝并提示，与服务端 PUT /formation 校验一致）。
 * 保存后以服务端返回的 playerState / combatPower 为准覆盖本地快照。
 */
import { motion } from 'framer-motion';
import { ArrowLeft, Save, ShieldAlert, Sparkles } from 'lucide-react';
import { formatNumber } from '../../lib/format';
import { FOCUS_RING, TOUCH_TARGET } from '../lib/styles';
import { FormationDragGhost } from './formation/FormationDragGhost';
import { FormationGrid } from './formation/FormationGrid';
import { FormationRoster } from './formation/FormationRoster';
import { FormationSetsPanel } from './formation/FormationSetsPanel';
import { FormationTemplatePicker } from './formation/FormationTemplatePicker';
import { useFormationState } from './formation/useFormationState';

export interface FormationPanelProps {
  onClose: () => void;
}

export function FormationPanel({ onClose }: FormationPanelProps) {
  const {
    heroes,
    draft,
    heroById,
    deployedSlotByHero,
    selectedHeroId,
    selectedHero,
    deployedCount,
    maxDeploySlots,
    formations,
    selectedTemplateId,
    selectedTemplate,
    draftPower,
    powerPreview,
    sets,
    activeSetId,
    presetName,
    setPresetName,
    presetBusy,
    newbieFormationIds,
    draftInitiative,
    saving,
    hint,
    dragVisual,
    dragOver,
    handleRosterClick,
    handleSlotClick,
    handleRemoveSelected,
    handleDragPointerDown,
    handleDragPointerMove,
    handleDragPointerUp,
    handleDragPointerCancel,
    handleReset,
    handleSave,
    handleSelectTemplate,
    handleSavePreset,
    handleActivateSet,
  } = useFormationState();

  return (
    <motion.div
      data-testid="formation-panel"
      className="flex h-full min-h-0 w-full flex-col"
      initial={{ opacity: 0, x: 18 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
    >
      {/* 顶部工具条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2 pt-2 sm:px-6 sm:pb-3 sm:pt-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            data-testid="formation-back-btn"
            onClick={onClose}
            className={`ghost-button inline-flex items-center gap-1.5 rounded-full px-3 text-sm ${TOUCH_TARGET} ${FOCUS_RING}`}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            返回征战
          </button>
          <div>
            <h1 className="gold-text font-display text-lg font-semibold tracking-wide sm:text-2xl">排兵布阵</h1>
            <p className="hidden text-[11px] text-mist-300 sm:block">
              4×4 原版阵型站位：不同阵型拥有专属有效格位，拖动武将到高亮阵位，或点选武将再点阵位。
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden items-center gap-1 rounded-full border border-gold-300/25 bg-gold-400/10 px-3 py-1.5 text-xs text-gold-200 sm:inline-flex">
            <Sparkles size={13} aria-hidden="true" />
            {selectedTemplate?.name ?? '阵型'} ·
            阵容战力 <span className="tabular font-semibold">{formatNumber(draftPower)}</span>
            <span className="mx-0.5 text-gold-300/50">·</span>
            先手 <span className="tabular font-semibold">{formatNumber(draftInitiative)}</span>
          </span>
          <button
            type="button"
            data-testid="formation-reset-btn"
            onClick={handleReset}
            className={`ghost-button rounded-full px-3 text-xs sm:text-sm ${TOUCH_TARGET} ${FOCUS_RING}`}
          >
            还原
          </button>
          <button
            type="button"
            data-testid="formation-save-btn"
            onClick={() => void handleSave()}
            disabled={saving}
            className={`gold-cta inline-flex items-center gap-1.5 rounded-full px-4 text-sm font-semibold ${TOUCH_TARGET} ${FOCUS_RING} disabled:cursor-wait disabled:opacity-60`}
          >
            {saving ? <Sparkles size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
            {saving ? '保存中…' : '保存布阵'}
          </button>
        </div>
      </div>

      <div
        data-testid="formation-scroll-container"
        className="thin-scroll flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 pb-4 sm:gap-3 sm:px-6 sm:pb-6"
      >
        <div
          data-testid="formation-editor-stage"
          className="flex shrink-0 flex-col gap-2 landscape:flex-row landscape:items-start lg:flex-row lg:items-start"
        >
          <FormationGrid
            draft={draft}
            heroById={heroById}
            deployedCount={deployedCount}
            totalHeroes={heroes.length}
            maxDeploySlots={maxDeploySlots}
            locations={selectedTemplate?.locations}
            templateName={selectedTemplate?.name}
            selectedHeroId={selectedHeroId}
            selectedHero={selectedHero}
            deployedSlotByHero={deployedSlotByHero}
            dragVisual={dragVisual}
            dragOver={dragOver}
            onSlotClick={handleSlotClick}
            onRemoveSelected={handleRemoveSelected}
            onDragPointerDown={handleDragPointerDown}
            onDragPointerMove={handleDragPointerMove}
            onDragPointerUp={handleDragPointerUp}
            onDragPointerCancel={handleDragPointerCancel}
          />

          <FormationRoster
            heroes={heroes}
            selectedHeroId={selectedHeroId}
            deployedSlotByHero={deployedSlotByHero}
            dragVisual={dragVisual}
            dragOver={dragOver}
            onRosterClick={handleRosterClick}
            onDragPointerDown={handleDragPointerDown}
            onDragPointerMove={handleDragPointerMove}
            onDragPointerUp={handleDragPointerUp}
            onDragPointerCancel={handleDragPointerCancel}
          />
        </div>

        <FormationTemplatePicker
          formations={formations}
          selectedTemplateId={selectedTemplateId}
          onSelect={handleSelectTemplate}
          preview={{
            basePower: powerPreview.basePower,
            power: powerPreview.power,
            delta: powerPreview.delta,
            effectText: powerPreview.effectText,
          }}
          newbieFormationIds={newbieFormationIds}
        />
        <FormationSetsPanel
          sets={sets}
          activeSetId={activeSetId}
          presetName={presetName}
          onPresetNameChange={setPresetName}
          onSavePreset={() => void handleSavePreset()}
          onActivateSet={(setId) => void handleActivateSet(setId)}
          busy={presetBusy}
        />
      </div>

      {hint ? (
        <div
          role="status"
          data-testid="formation-hint"
          className="pointer-events-none absolute inset-x-0 bottom-3 z-20 mx-auto flex w-fit max-w-[92%] items-center gap-1.5 rounded-full border border-gold-300/40 bg-ink-950/90 px-3.5 py-1.5 text-xs text-gold-200 shadow-lg"
        >
          <ShieldAlert size={14} aria-hidden="true" />
          {hint}
        </div>
      ) : null}

      <FormationDragGhost dragVisual={dragVisual} />
    </motion.div>
  );
}
