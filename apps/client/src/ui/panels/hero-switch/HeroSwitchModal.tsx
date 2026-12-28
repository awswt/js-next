import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, X } from 'lucide-react';
import {
  computeHeroCombatPower,
  type HeroState,
  type HeroSwitchFormationChange,
  type HeroSwitchPreviewResponse,
} from '@js/shared';
import { getHeroAvatarUrl } from '../../../assets/hero-visuals';
import { heroSwitchApi } from '../../../net/hero-switch-api';
import { formatNumber } from '../../../lib/format';
import { useHeroGenderStore, resolveHeroVisualId } from '../../../stores/hero-gender-store';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton, SelectMenu, ToggleSwitch } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';

const EMPTY_HEROES: readonly HeroState[] = [];
const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export interface HeroSwitchConfirmState {
  heroIdA: string | null;
  heroIdB: string | null;
  preview: HeroSwitchPreviewResponse | null;
  previewLoading: boolean;
  previewError: string | null;
  busy: boolean;
}

/** 确认互换按钮禁用判定：未选齐、同一人、预览未就绪/失败或执行中均不可提交。 */
export function isHeroSwitchConfirmDisabled(state: HeroSwitchConfirmState): boolean {
  if (!state.heroIdA || !state.heroIdB || state.heroIdA === state.heroIdB) return true;
  if (state.previewLoading || state.previewError || state.busy) return true;
  if (!state.preview) return true;
  return (
    state.preview.heroA.before.heroId !== state.heroIdA ||
    state.preview.heroB.before.heroId !== state.heroIdB
  );
}

function formatSlots(slots: readonly number[]): string {
  if (slots.length === 0) return '未上阵';
  return slots
    .slice()
    .sort((a, b) => a - b)
    .map((slot) => `${slot + 1}号位`)
    .join('、');
}

function findHeroSlots(
  refs: readonly { slot: number; heroId: string }[],
  heroId: string,
): number[] {
  return refs.filter((ref) => ref.heroId === heroId).map((ref) => ref.slot);
}

function formationTitle(change: HeroSwitchFormationChange, index: number): string {
  if (change.kind === 'main') return '主阵型';
  const cleanName = UUID_PATTERN.test(change.name) ? '' : change.name.trim();
  return cleanName ? `预设阵容 · ${cleanName}` : `预设阵容 ${index + 1}`;
}

function powerTone(before: number, after: number): string {
  if (after > before) return 'text-jade-300';
  if (after < before) return 'text-cinnabar-400';
  return 'text-mist-200';
}

function formatSoulBrief(
  soul: HeroSwitchPreviewResponse['heroA']['before']['soul'],
): string {
  const level = soul?.soulLevel ?? 1;
  const total =
    (soul?.blue ?? 0) + (soul?.purple ?? 0) + (soul?.orange ?? 0) + (soul?.red ?? 0);
  return `Lv.${level} · ${formatNumber(total)}魂`;
}

function SideCompareCard({
  tag,
  pair,
  testIdPrefix,
}: {
  tag: string;
  pair: HeroSwitchPreviewResponse['heroA'];
  testIdPrefix: string;
}) {
  const { before, after } = pair;
  return (
    <section
      data-testid={`${testIdPrefix}-card`}
      className="min-w-0 flex-1 rounded-xl border border-gold-300/20 bg-ink-950/45 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="truncate font-display text-[16px] font-semibold text-gold-100">
          {tag} · {before.name}
        </h4>
        <span className="shrink-0 text-[12px] text-mist-300">培养进度前后</span>
      </div>

      <dl className="mt-3 space-y-2 text-[13px]">
        <div className="flex items-center justify-between gap-2">
          <dt className="text-mist-300">等级</dt>
          <dd className="tabular-nums font-semibold text-mist-100">
            Lv.{before.level} → Lv.{after.level}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-mist-300">经验</dt>
          <dd className="tabular-nums text-mist-100">
            {formatNumber(before.exp)} → {formatNumber(after.exp)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-mist-300">星级</dt>
          <dd className="tabular-nums font-semibold text-gold-200">
            {before.star}★ → {after.star}★
          </dd>
        </div>
        {before.soul || after.soul ? (
          <div className="flex items-center justify-between gap-2">
            <dt className="text-mist-300">聚魂</dt>
            <dd className="tabular-nums text-mist-100">
              {formatSoulBrief(before.soul)} → {formatSoulBrief(after.soul)}
            </dd>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-2">
          <dt className="text-mist-300">参考战力</dt>
          <dd className={`tabular-nums font-semibold ${powerTone(before.combatPower, after.combatPower)}`}>
            {formatNumber(before.combatPower)} → {formatNumber(after.combatPower)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-mist-300">穿戴装备件数</dt>
          <dd className="tabular-nums text-mist-100">
            {before.equipmentCount} 件 → {after.equipmentCount} 件
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-mist-300">主阵型站位</dt>
          <dd className="text-right text-mist-100">
            {formatSlots(before.formationSlots)} → {formatSlots(after.formationSlots)}
          </dd>
        </div>
      </dl>
    </section>
  );
}

export interface HeroSwitchCompareViewProps extends HeroSwitchConfirmState {
  confirming: boolean;
  onConfirm: () => void;
}

/** 纯展示对比视图：不读取 store、不发请求，可直接 SSR 测试。 */
export function HeroSwitchCompareView({
  heroIdA,
  heroIdB,
  preview,
  previewLoading,
  previewError,
  busy,
  confirming,
  onConfirm,
}: HeroSwitchCompareViewProps) {
  const confirmDisabled = isHeroSwitchConfirmDisabled({
    heroIdA,
    heroIdB,
    preview,
    previewLoading,
    previewError,
    busy,
  });

  return (
    <div data-testid="hero-switch-compare-view" className="space-y-3">
      {!heroIdA || !heroIdB ? (
        <p className="rounded-xl bg-white/[0.04] px-3 py-4 text-center text-[13px] text-mist-300">
          请选择两名武将进行培养互换
        </p>
      ) : heroIdA === heroIdB ? (
        <p role="status" className="rounded-xl bg-cinnabar-500/15 px-3 py-3 text-center text-[13px] text-cinnabar-300">
          请选择两名不同的武将
        </p>
      ) : null}

      {previewLoading ? (
        <p role="status" className="text-[12px] text-gold-200">
          正在计算互换预览…
        </p>
      ) : null}
      {previewError ? (
        <p role="alert" className="rounded-xl bg-cinnabar-500/15 px-3 py-2 text-[13px] text-cinnabar-300">
          {previewError}
        </p>
      ) : null}

      {preview ? (
        <>
          <div className="flex flex-col gap-2 sm:flex-row">
            <SideCompareCard tag="将 A" pair={preview.heroA} testIdPrefix="hero-switch-a" />
            <SideCompareCard tag="将 B" pair={preview.heroB} testIdPrefix="hero-switch-b" />
          </div>

          <div className="grid gap-2 rounded-xl bg-white/[0.035] px-3 py-2 text-[13px] sm:grid-cols-2">
            <div className="text-mist-200">
              装备/护符/符石：{preview.swapEquipment ? '同时互换' : '保持原样'}
            </div>
            <div className="text-mist-200">
              护符：{preview.swapEquipment ? '跟随互换' : '保持原样'}
            </div>
            <div className="text-mist-200">
              法宝：{preview.swapArtifact ? '跟随互换' : '保持原样'}
            </div>
            <div className="text-mist-300">
              培养互换同步无损转移等级、星级、聚魂、穿戴与站位，武将本身不变
            </div>
          </div>

          <section aria-label="阵位变化" className="rounded-xl border border-white/10 bg-ink-950/35 p-3">
            <h4 className="font-display text-[14px] font-semibold text-gold-100">阵位变化</h4>
            {preview.formationChanges.length === 0 ? (
              <p className="mt-2 text-[13px] text-mist-300">
                当前两名武将均不在阵型中，站位无变化
              </p>
            ) : (
              <ul className="mt-2 space-y-2 text-[13px]">
                {preview.formationChanges.map((change, index) => {
                  const aBefore = findHeroSlots(change.before, preview.heroA.before.heroId);
                  const aAfter = findHeroSlots(change.after, preview.heroA.before.heroId);
                  const bBefore = findHeroSlots(change.before, preview.heroB.before.heroId);
                  const bAfter = findHeroSlots(change.after, preview.heroB.before.heroId);
                  const aText = `${formatSlots(aBefore)} → ${formatSlots(aAfter)}`;
                  const bText = `${formatSlots(bBefore)} → ${formatSlots(bAfter)}`;
                  return (
                    <li key={`${change.kind}-${index}`} className="rounded-lg bg-white/[0.035] px-2.5 py-2">
                      <div className="font-semibold text-gold-100">
                        {formationTitle(change, index)}
                      </div>
                      <p className="mt-0.5 text-[12px] text-mist-300">
                        两名武将在该阵型中的站位已对调
                      </p>
                      <div className="mt-1 space-y-0.5 tabular-nums text-mist-100">
                        <div>{preview.heroA.before.name}：{aText}</div>
                        <div>{preview.heroB.before.name}：{bText}</div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      ) : null}

      <div className="flex items-center justify-between gap-3 pt-1">
        <span className="text-[12px] text-mist-300">
          {confirming ? '请再次点击按钮确认执行' : '互换前可核对等级、星级、聚魂、装备与站位变化'}
        </span>
        <SealButton
          type="button"
          data-testid="hero-switch-confirm"
          disabled={confirmDisabled}
          loading={busy}
          loadingLabel="互换中"
          onClick={onConfirm}
          className="shrink-0"
        >
          {confirming ? '再次点击确认执行' : '确认互换'}
        </SealButton>
      </div>
    </div>
  );
}

export interface HeroSwitchModalProps {
  open: boolean;
  onClose: () => void;
  initialHeroIdA?: string | null;
  initialHeroIdB?: string | null;
}

function HeroPickerColumn({
  title,
  selectedId,
  heroes,
  formationSlots,
  disabled = false,
  onSelect,
}: {
  title: string;
  selectedId: string | null;
  heroes: readonly HeroState[];
  formationSlots: readonly number[];
  disabled?: boolean;
  onSelect: (heroId: string) => void;
}) {
  const heroGender = useHeroGenderStore((state) => state.gender);
  const selected = heroes.find((hero) => hero.id === selectedId) ?? null;
  const avatarUrl = selected
    ? getHeroAvatarUrl(resolveHeroVisualId(selected.templateId, heroGender))
    : null;

  return (
    <section className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/[0.03] p-3">
      <div className="block text-[13px] font-semibold text-gold-100">
        <span>{title}</span>
        <SelectMenu
          className="mt-1.5"
          ariaLabel={`选择${title}`}
          value={selectedId ?? ''}
          disabled={disabled}
          onChange={onSelect}
          placeholder="请选择武将"
          options={heroes.map((hero) => ({
            value: hero.id,
            label: `${hero.name} · Lv.${hero.level} · ${hero.star}星`,
          }))}
        />
      </div>

      {selected ? (
        <div className="mt-2.5 flex items-center gap-3 rounded-lg bg-ink-950/40 p-2.5">
          <span className="flex h-[56px] w-[56px] shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-gold-300/12 text-[18px] font-bold text-gold-100">
            {avatarUrl ? (
              <img src={avatarUrl} alt="" className="h-full w-full object-cover object-top" />
            ) : (
              selected.name.slice(0, 1)
            )}
          </span>
          <div className="min-w-0 flex-1 text-[12px]">
            <div className="truncate text-[15px] font-semibold text-mist-100">{selected.name}</div>
            <div className="mt-0.5 text-mist-200">
              Lv.{selected.level} · <span className="text-gold-300">{selected.star}★</span>
            </div>
            <div className="mt-0.5 text-jade-300">
              单将战力 {formatNumber(computeHeroCombatPower(selected.stats))}
            </div>
            <div className="mt-0.5 text-mist-300">
              阵位：{formatSlots(formationSlots)}
            </div>
          </div>
        </div>
      ) : (
        <p className="mt-2.5 py-4 text-center text-[12px] text-mist-300">尚未选择武将</p>
      )}
    </section>
  );
}

export function HeroSwitchModal({
  open,
  onClose,
  initialHeroIdA = null,
  initialHeroIdB = null,
}: HeroSwitchModalProps) {
  const heroes = usePlayerStore((state) => state.snapshot?.heroes ?? EMPTY_HEROES);
  const formation = usePlayerStore((state) => state.snapshot?.formation ?? []);
  const switchableHeroes = useMemo(() => heroes.filter((hero) => !hero.isMainHero), [heroes]);

  const [heroIdA, setHeroIdA] = useState<string | null>(
    initialHeroIdA ?? switchableHeroes[0]?.id ?? null,
  );
  const [heroIdB, setHeroIdB] = useState<string | null>(
    initialHeroIdB ?? switchableHeroes[1]?.id ?? null,
  );
  const [swapEquipment, setSwapEquipment] = useState(true);
  const [swapArtifact, setSwapArtifact] = useState(true);
  const [preview, setPreview] = useState<HeroSwitchPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [executeError, setExecuteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const requestSeqRef = useRef(0);
  const wasOpenRef = useRef(false);

  // 弹窗每次打开时重置二次确认与上次错误/开关态，并按当前有效武将列表初始化默认选择；
  // 已打开状态下仅在原选中 ID 失效时自动回退，绝不静默把同人选择改成第三个无关武将。
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open) return;

    const validIds = new Set(switchableHeroes.map((hero) => hero.id));
    if (justOpened) {
      setConfirming(false);
      setExecuteError(null);
      setSwapEquipment(true);
      setSwapArtifact(true);
      const nextA =
        (initialHeroIdA && validIds.has(initialHeroIdA) ? initialHeroIdA : null) ??
        switchableHeroes[0]?.id ??
        null;
      const nextB =
        (initialHeroIdB && validIds.has(initialHeroIdB) && initialHeroIdB !== nextA
          ? initialHeroIdB
          : null) ??
        switchableHeroes.find((hero) => hero.id !== nextA)?.id ??
        null;
      setHeroIdA(nextA);
      setHeroIdB(nextB);
      return;
    }

    const resolvedA =
      heroIdA && validIds.has(heroIdA)
        ? heroIdA
        : (initialHeroIdA && validIds.has(initialHeroIdA) ? initialHeroIdA : null) ??
          switchableHeroes[0]?.id ??
          null;
    if (resolvedA !== heroIdA) {
      setHeroIdA(resolvedA);
    }

    const resolvedB =
      heroIdB && validIds.has(heroIdB)
        ? heroIdB
        : (initialHeroIdB && validIds.has(initialHeroIdB) && initialHeroIdB !== resolvedA
            ? initialHeroIdB
            : null) ??
          switchableHeroes.find((hero) => hero.id !== resolvedA)?.id ??
          null;
    if (resolvedB !== heroIdB) {
      setHeroIdB(resolvedB);
    }
  }, [open, switchableHeroes, initialHeroIdA, initialHeroIdB, heroIdA, heroIdB]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && !busy) {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  useEffect(() => {
    const seq = ++requestSeqRef.current;
    if (!open || !heroIdA || !heroIdB || heroIdA === heroIdB) {
      setPreview(null);
      setPreviewLoading(false);
      setPreviewError(null);
      return;
    }
    const controller = new AbortController();
    setPreviewLoading(true);
    setPreviewError(null);
    void heroSwitchApi
      .preview({ heroIdA, heroIdB, swapEquipment, swapArtifact }, controller.signal)
      .then((result) => {
        if (requestSeqRef.current !== seq) return;
        setPreview(result);
        setPreviewLoading(false);
      })
      .catch((error: unknown) => {
        if (requestSeqRef.current !== seq) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setPreview(null);
        setPreviewLoading(false);
        setPreviewError(error instanceof Error ? error.message : '预览加载失败，请稍后重试');
      });
    return () => controller.abort();
  }, [open, heroIdA, heroIdB, swapEquipment, swapArtifact]);

  if (!open) return null;

  const handleConfirm = () => {
    const inputState: HeroSwitchConfirmState = {
      heroIdA,
      heroIdB,
      preview,
      previewLoading,
      previewError,
      busy,
    };
    if (isHeroSwitchConfirmDisabled(inputState) || !heroIdA || !heroIdB) return;
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    setBusy(true);
    setExecuteError(null);
    void heroSwitchApi
      .execute({ heroIdA, heroIdB, swapEquipment, swapArtifact })
      .then((result) => {
        usePlayerStore.getState().applySnapshot(result.playerState);
        useUiStore.getState().pushToast({
          tone: 'success',
          title: '培养互换完成！',
          message: `总战力 ${result.combatPowerBefore} → ${result.combatPowerAfter}`,
        });
        onClose();
      })
      .catch((error: unknown) => {
        setExecuteError(error instanceof Error ? error.message : '互换失败，请稍后重试');
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const changeSelection = (side: 'A' | 'B', nextId: string) => {
    setConfirming(false);
    setExecuteError(null);
    if (side === 'A') setHeroIdA(nextId || null);
    else setHeroIdB(nextId || null);
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-ink-950/78 p-3 backdrop-blur-sm sm:p-6"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="武将互换与培养转换"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-gold-300/30 bg-[#0c172c] text-mist-100 shadow-2xl outline-none"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-gold-300/20 px-4 py-3">
          <div>
            <h2 className="gold-text font-display text-[20px] font-semibold">武将互换 · 培养无损转换</h2>
            <p className="mt-0.5 text-[12px] text-mist-300">
              等级、经验、星级、聚魂与阵位对调；主角不参与互换
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="关闭武将互换"
            className={`inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-gold-100 hover:bg-white/10 disabled:opacity-40 ${FOCUS_RING}`}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div className="thin-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
            <HeroPickerColumn
              title="将 A"
              selectedId={heroIdA}
              heroes={switchableHeroes}
              formationSlots={formation.filter((item) => item.heroId === heroIdA).map((item) => item.slot)}
              disabled={busy}
              onSelect={(id) => changeSelection('A', id)}
            />
            <button
              type="button"
              disabled={busy}
              aria-label="对调将 A 与将 B 选择"
              title="对调将 A 与将 B 选择"
              onClick={() => {
                setConfirming(false);
                setExecuteError(null);
                setHeroIdA(heroIdB);
                setHeroIdB(heroIdA);
              }}
              className={`self-center inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-gold-100 hover:bg-white/[0.12] disabled:opacity-40 ${FOCUS_RING}`}
            >
              <ArrowLeftRight size={18} aria-hidden="true" />
            </button>
            <HeroPickerColumn
              title="将 B"
              selectedId={heroIdB}
              heroes={switchableHeroes}
              formationSlots={formation.filter((item) => item.heroId === heroIdB).map((item) => item.slot)}
              disabled={busy}
              onSelect={(id) => changeSelection('B', id)}
            />
          </div>

          <div className="grid gap-2 rounded-xl bg-white/[0.03] px-3 py-2 sm:grid-cols-2">
            <ToggleSwitch
              checked={swapEquipment}
              disabled={busy}
              onCheckedChange={(checked) => {
                setConfirming(false);
                setExecuteError(null);
                setSwapEquipment(checked);
              }}
              label="同时互换装备/护符/符石"
              description={
                swapEquipment
                  ? '武器防具、护符（含宝石）与符石一并互换'
                  : '装备、护符与符石保持原样不动'
              }
            />
            <ToggleSwitch
              checked={swapArtifact}
              disabled={busy}
              onCheckedChange={(checked) => {
                setConfirming(false);
                setExecuteError(null);
                setSwapArtifact(checked);
              }}
              label="同时互换法宝"
              description={
                swapArtifact
                  ? '法宝跟随互换，法宝等级与铸炼随法宝自身'
                  : '法宝保留各自穿戴不动'
              }
            />
          </div>

          {executeError ? (
            <p role="alert" className="rounded-xl bg-cinnabar-500/15 px-3 py-2 text-[13px] text-cinnabar-300">
              {executeError}
            </p>
          ) : null}

          <HeroSwitchCompareView
            heroIdA={heroIdA}
            heroIdB={heroIdB}
            preview={preview}
            previewLoading={previewLoading}
            previewError={previewError}
            busy={busy}
            confirming={confirming}
            onConfirm={handleConfirm}
          />
        </div>
      </div>
    </div>
  );
}

export default HeroSwitchModal;
