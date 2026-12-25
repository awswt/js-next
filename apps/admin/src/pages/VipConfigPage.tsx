import { useMemo, useState } from 'react';
import { Calculator, Info, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { adminFetch } from '../lib/api';
import { formatNumber, formatTime } from '../lib/format';
import type {
  VipBenefitConfig,
  VipConfigData,
  VipPreviewResult,
} from '../lib/types';
import { DiffConfirmModal } from '../components/DiffConfirmModal';
import { Badge, PageHeader } from '../components/UiBits';

function VipCurveChart({ thresholds }: { thresholds: number[] }) {
  const width = 960;
  const height = 220;
  const padL = 62;
  const padR = 24;
  const padT = 18;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const maxVal = Math.max(100, ...thresholds);
  const maxIdx = Math.max(1, thresholds.length - 1);

  const points = thresholds.map((val, idx) => {
    const x = padL + (idx / maxIdx) * innerW;
    const y = padT + innerH - (val / maxVal) * innerH;
    return { x, y, val, idx };
  });

  const linePath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1]!.x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${padL} ${(padT + innerH).toFixed(1)} Z`;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => ({
    y: padT + innerH * (1 - r),
    val: Math.round(maxVal * r),
  }));

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[210px] w-full min-w-[420px]"
        role="img"
        aria-label="VIP 成长阈值曲线"
      >
        <defs>
          <linearGradient id="vipAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {yTicks.map((t) => (
          <g key={t.val}>
            <line
              x1={padL}
              y1={t.y}
              x2={width - padR}
              y2={t.y}
              stroke="rgba(148,163,184,0.14)"
              strokeDasharray="3 3"
            />
            <text
              x={padL - 8}
              y={t.y + 4}
              textAnchor="end"
              fill="#6e819a"
              fontSize="11"
              className="tabular-nums"
            >
              {formatNumber(t.val)}
            </text>
          </g>
        ))}
        <path d={areaPath} fill="url(#vipAreaGrad)" />
        <path d={linePath} fill="none" stroke="#60a5fa" strokeWidth="2.5" strokeLinejoin="round" />
        {points.map((pt) => (
          <g key={pt.idx}>
            <circle cx={pt.x} cy={pt.y} r="3.5" fill="#93c5fd" stroke="#0f141c" strokeWidth="1.5" />
            {(thresholds.length <= 13 || pt.idx % 2 === 0 || pt.idx === maxIdx) && (
              <text
                x={pt.x}
                y={height - 10}
                textAnchor="middle"
                fill="#9fb0c7"
                fontSize="11"
                className="tabular-nums"
              >
                V{pt.idx}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

export function VipConfigPage({
  initialConfig,
  onConfigSaved,
  notify,
}: {
  initialConfig: VipConfigData;
  onConfigSaved: (next: VipConfigData) => void;
  notify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, detail?: string) => void;
}) {
  const [draft, setDraft] = useState<VipConfigData>(() => structuredClone(initialConfig));
  const [preview, setPreview] = useState<VipPreviewResult | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmSave, setConfirmSave] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const validationError = useMemo(() => {
    if (draft.thresholds.length < 2 || draft.thresholds.length > 21) {
      return 'VIP 阈值数组长度必须为 2–21（对应 VIP 0–20）';
    }
    if (draft.thresholds[0] !== 0) {
      return 'VIP 0 的阈值必须为 0';
    }
    for (let i = 1; i < draft.thresholds.length; i += 1) {
      const prev = draft.thresholds[i - 1] ?? 0;
      const cur = draft.thresholds[i] ?? 0;
      if (!Number.isInteger(cur) || cur <= prev) {
        return `VIP ${i} 阈值（${cur}）必须严格大于 VIP ${i - 1}（${prev}）`;
      }
    }
    return null;
  }, [draft.thresholds]);

  const dirty = useMemo(() => {
    return (
      JSON.stringify(draft.thresholds) !== JSON.stringify(initialConfig.thresholds) ||
      JSON.stringify(draft.benefits) !== JSON.stringify(initialConfig.benefits)
    );
  }, [draft, initialConfig]);

  const updateThreshold = (idx: number, raw: string) => {
    const val = Math.max(0, Math.floor(Number(raw) || 0));
    setDraft((prev) => {
      const next = [...prev.thresholds];
      next[idx] = val;
      return { ...prev, thresholds: next };
    });
    setPreview(null);
  };

  const addLevel = () => {
    if (draft.thresholds.length >= 21) return;
    setDraft((prev) => {
      const last = prev.thresholds[prev.thresholds.length - 1] ?? 0;
      const prevStep =
        prev.thresholds.length >= 2
          ? last - (prev.thresholds[prev.thresholds.length - 2] ?? 0)
          : 100;
      return { ...prev, thresholds: [...prev.thresholds, last + Math.max(100, prevStep)] };
    });
    setPreview(null);
  };

  const removeLastLevel = () => {
    if (draft.thresholds.length <= 2) return;
    setDraft((prev) => ({
      ...prev,
      thresholds: prev.thresholds.slice(0, -1),
    }));
    setPreview(null);
  };

  const updateBenefit = (idx: number, patch: Partial<VipBenefitConfig>) => {
    setDraft((prev) => {
      const next = [...prev.benefits];
      const cur = next[idx];
      if (!cur) return prev;
      next[idx] = { ...cur, ...patch };
      return { ...prev, benefits: next };
    });
  };

  const addBenefit = () => {
    setDraft((prev) => ({
      ...prev,
      benefits: [
        ...prev.benefits,
        {
          id: `benefit_${Date.now().toString(36)}`,
          title: '新增权益条目',
          desc: '请填写权益说明',
          requiredLevel: 1,
          previewOnly: true,
        },
      ],
    }));
  };

  const runPreview = async () => {
    if (validationError) {
      notify('warning', '阈值校验未通过', validationError);
      return;
    }
    setPreviewing(true);
    try {
      const res = await adminFetch<VipPreviewResult>('/admin/vip-config/preview', {
        method: 'POST',
        body: {
          thresholds: draft.thresholds,
          benefits: draft.benefits,
        },
      });
      setPreview(res);
    } catch (err) {
      notify('error', '试算失败', err instanceof Error ? err.message : undefined);
    } finally {
      setPreviewing(false);
    }
  };

  const executeSave = async () => {
    setSaving(true);
    try {
      const res = await adminFetch<{ vipConfig: VipConfigData }>('/admin/vip-config', {
        method: 'PUT',
        body: {
          thresholds: draft.thresholds,
          benefits: draft.benefits,
        },
      });
      setDraft(structuredClone(res.vipConfig));
      onConfigSaved(res.vipConfig);
      setConfirmSave(false);
      notify('success', 'VIP 配置已保存并热生效', '已同步重算全服玩家 VIP 等级');
    } catch (err) {
      notify('error', '保存 VIP 配置失败', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const executeReset = async () => {
    setSaving(true);
    try {
      const res = await adminFetch<{ vipConfig: VipConfigData }>('/admin/vip-config/reset', {
        method: 'POST',
        body: {},
      });
      setDraft(structuredClone(res.vipConfig));
      onConfigSaved(res.vipConfig);
      setPreview(null);
      setConfirmReset(false);
      notify('success', '已恢复默认 VIP 配置', '已同步重算全服玩家 VIP 等级');
    } catch (err) {
      notify('error', '恢复默认失败', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const diffRows = useMemo(() => {
    const rows = [];
    const maxLen = Math.max(initialConfig.thresholds.length, draft.thresholds.length);
    for (let i = 0; i < maxLen; i += 1) {
      const b = initialConfig.thresholds[i];
      const a = draft.thresholds[i];
      if (b !== a) {
        rows.push({
          label: `VIP ${i} 阈值`,
          before: b === undefined ? '未设置' : formatNumber(b),
          after: a === undefined ? '移除' : formatNumber(a),
          danger: a === undefined || (b !== undefined && a > b),
        });
      }
    }
    if (JSON.stringify(initialConfig.benefits) !== JSON.stringify(draft.benefits)) {
      rows.push({
        label: '权益清单条数',
        before: `${initialConfig.benefits.length} 条`,
        after: `${draft.benefits.length} 条`,
      });
    }
    return rows.slice(0, 12);
  }, [draft, initialConfig]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="VIP 等级与权益配置"
        subtitle={`当前配置支持 VIP 0–${draft.thresholds.length - 1} · 上次更新：${formatTime(initialConfig.updatedAt)}`}
        actions={
          <>
            <button
              type="button"
              className="admin-btn-secondary ui-trans inline-flex items-center gap-1.5"
              onClick={() => void runPreview()}
              disabled={previewing || Boolean(validationError)}
            >
              <Calculator className="h-4 w-4" />
              {previewing ? '试算中…' : '试算影响人数'}
            </button>
            <button
              type="button"
              className="admin-btn-danger ui-trans inline-flex items-center gap-1.5"
              onClick={() => setConfirmReset(true)}
              disabled={saving}
            >
              <RotateCcw className="h-4 w-4" />
              恢复默认
            </button>
            <button
              type="button"
              className="admin-btn-primary ui-trans inline-flex items-center gap-1.5"
              disabled={!dirty || Boolean(validationError) || saving}
              onClick={() => setConfirmSave(true)}
            >
              <Save className="h-4 w-4" />
              保存并重算全服
            </button>
          </>
        }
      />

      {preview && (
        <div className="admin-card flex flex-wrap items-center justify-between gap-3 border-blue-500/40 bg-blue-500/10 px-4 py-3 text-[14px]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-medium text-blue-200">阈值变更影响试算：</span>
            <span className="tabular-nums text-[var(--color-fg)]">
              全服玩家 <strong>{formatNumber(preview.totalPlayers)}</strong>
            </span>
            <Badge tone="green">
              {preview.upgradeCount > 0 ? `升级 +${formatNumber(preview.upgradeCount)}` : '升级 0'}
            </Badge>
            <Badge tone={preview.downgradeCount > 0 ? 'red' : 'neutral'}>
              {preview.downgradeCount > 0 ? `降级 -${formatNumber(preview.downgradeCount)}` : '降级 0'}
            </Badge>
            <Badge tone="neutral">不变 {formatNumber(preview.unchangedCount)}</Badge>
          </div>
          <button
            type="button"
            className="admin-btn-secondary ui-trans !px-2.5 !py-1 !text-[12px]"
            onClick={() => setPreview(null)}
          >
            关闭试算
          </button>
        </div>
      )}

      {validationError && (
        <div className="rounded-md border border-red-500/40 bg-red-500/12 px-4 py-2 text-[12px] text-red-200">
          {validationError}
        </div>
      )}

      <div className="rounded-md border border-[var(--color-line)] bg-[var(--color-surface)]/60 px-3.5 py-2 text-[12px] text-[var(--color-fg-muted)]">
        <Info className="mr-1.5 inline h-3.5 w-3.5 text-blue-300" />
        生效说明：保存后将立即热生效并重算全服玩家 VIP 等级；修改阈值前建议先点击右上角「试算影响人数」确认升降级波及范围。
      </div>

      <section className="admin-card p-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-[var(--color-fg)]">成长阈值曲线（实时预览）</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="admin-btn-secondary ui-trans inline-flex items-center gap-1 !px-2.5 !py-1 !text-[12px]"
              disabled={draft.thresholds.length >= 21}
              onClick={addLevel}
            >
              <Plus className="h-3.5 w-3.5" />
              新增等级
            </button>
            <button
              type="button"
              className="admin-btn-secondary ui-trans !px-2.5 !py-1 !text-[12px]"
              disabled={draft.thresholds.length <= 2}
              onClick={removeLastLevel}
            >
              移除末级
            </button>
          </div>
        </div>
        <VipCurveChart thresholds={draft.thresholds} />

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {draft.thresholds.map((val, idx) => {
            const prev = idx > 0 ? (draft.thresholds[idx - 1] ?? 0) : 0;
            const delta = idx > 0 ? val - prev : 0;
            return (
              <div
                key={idx}
                className="rounded-md border border-[var(--color-line)] bg-[var(--color-canvas)]/55 p-2.5"
              >
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-semibold text-blue-300">VIP {idx}</span>
                  {idx > 0 && (
                    <span className="tabular-nums text-[var(--color-fg-subtle)]">
                      +{formatNumber(delta)}
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  min={0}
                  max={10000000}
                  disabled={idx === 0}
                  className="admin-input mt-1.5 w-full !py-1 font-mono tabular-nums"
                  value={val}
                  onChange={(e) => updateThreshold(idx, e.target.value)}
                />
              </div>
            );
          })}
        </div>
      </section>

      <section className="admin-card p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-[14px] font-semibold text-[var(--color-fg)]">
              权益条目编辑（{draft.benefits.length} / 50）
            </h2>
            <p className="text-[12px] text-[var(--color-fg-subtle)]">
              尚未实装的加成建议勾选「仅预告」以保持诚实展示
            </p>
          </div>
          <button
            type="button"
            className="admin-btn-secondary ui-trans inline-flex items-center gap-1 !text-[12px]"
            disabled={draft.benefits.length >= 50}
            onClick={addBenefit}
          >
            <Plus className="h-3.5 w-3.5" />
            添加权益
          </button>
        </div>

        <div className="mb-2 hidden grid-cols-12 gap-2 px-3 text-[12px] font-medium text-[var(--color-fg-subtle)] lg:grid">
          <div className="col-span-2">权益标识</div>
          <div className="col-span-2">权益标题</div>
          <div className="col-span-4">权益说明</div>
          <div className="col-span-2">解锁等级</div>
          <div className="col-span-2 text-right">展示控制</div>
        </div>

        <div className="space-y-2.5">
          {draft.benefits.map((b, idx) => (
            <div
              key={`${b.id}-${idx}`}
              className="grid grid-cols-1 gap-2 rounded-md border border-[var(--color-line)] bg-[var(--color-canvas)]/45 p-3 lg:grid-cols-12"
            >
              <input
                type="text"
                className="admin-input font-mono !text-[12px] lg:col-span-2"
                value={b.id}
                onChange={(e) => updateBenefit(idx, { id: e.target.value })}
                placeholder="权益 ID"
              />
              <input
                type="text"
                className="admin-input lg:col-span-2"
                value={b.title}
                onChange={(e) => updateBenefit(idx, { title: e.target.value })}
                placeholder="权益标题"
              />
              <input
                type="text"
                className="admin-input lg:col-span-4"
                value={b.desc}
                onChange={(e) => updateBenefit(idx, { desc: e.target.value })}
                placeholder="权益描述"
              />
              <label className="flex items-center gap-1.5 text-[12px] text-[var(--color-fg-muted)] lg:col-span-2">
                <span className="shrink-0">解锁 V</span>
                <input
                  type="number"
                  min={0}
                  max={20}
                  className="admin-input w-full !py-1 tabular-nums"
                  value={b.requiredLevel}
                  onChange={(e) =>
                    updateBenefit(idx, {
                      requiredLevel: Math.min(20, Math.max(0, Math.floor(Number(e.target.value) || 0))),
                    })
                  }
                />
              </label>
              <div className="flex items-center justify-end gap-2 lg:col-span-2">
                <label className="inline-flex cursor-pointer items-center gap-1 text-[12px] text-[var(--color-fg-muted)]">
                  <input
                    type="checkbox"
                    checked={b.previewOnly}
                    onChange={(e) => updateBenefit(idx, { previewOnly: e.target.checked })}
                  />
                  仅预告
                </label>
                <button
                  type="button"
                  aria-label="删除权益"
                  className="ui-trans rounded p-1.5 text-[var(--color-fg-subtle)] hover:bg-red-500/15 hover:text-red-300"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      benefits: prev.benefits.filter((_, i) => i !== idx),
                    }))
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <DiffConfirmModal
        open={confirmSave}
        title="确认保存 VIP 配置并重算全服等级"
        description="保存后将立即热生效，并在单事务内按最新阈值重算全服玩家 VIP 等级。"
        changes={
          diffRows.length > 0
            ? diffRows
            : [{ label: 'VIP 配置', before: '旧版本', after: '新版本' }]
        }
        danger={Boolean(preview && preview.downgradeCount > 0)}
        confirmLabel="确认保存并重算"
        busy={saving}
        onCancel={() => setConfirmSave(false)}
        onConfirm={() => void executeSave()}
      />

      <DiffConfirmModal
        open={confirmReset}
        title="确认恢复默认 VIP 配置"
        description="将把阈值与权益全部恢复至 @js/shared 默认值，并重算全服玩家 VIP 等级。"
        changes={[
          {
            label: '阈值等级数',
            before: `VIP 0–${draft.thresholds.length - 1}`,
            after: '恢复 @js/shared 默认值',
            danger: true,
          },
          {
            label: '权益条数',
            before: `${draft.benefits.length} 条`,
            after: '恢复默认权益定义',
            danger: true,
          },
        ]}
        danger
        requireText="RESET"
        confirmLabel="确认恢复默认"
        busy={saving}
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => void executeReset()}
      />
    </div>
  );
}
