import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Code2,
  CreditCard,
  Gift,
  RefreshCw,
  Save,
  Settings2,
  Sparkles,
  ToggleRight,
} from 'lucide-react';
import type {
  EggPoolConfig,
  MallGoodsConfigList,
  OpsFeatureFlags,
  PrivilegeCardsConfig,
  RechargeTiersConfig,
} from '@js/shared';
import { adminFetch } from '../lib/api';
import { formatTime } from '../lib/format';
import type {
  AdminItemCatalogEntry,
  DiffChangeRow,
  OpsConfigKey,
  OpsConfigMap,
  OpsConfigRecord,
} from '../lib/types';
import { DiffConfirmModal } from '../components/DiffConfirmModal';
import { Badge, PageHeader } from '../components/UiBits';
import { EggPoolEditor } from './ops-editors/EggPoolEditor';
import { FeatureFlagsEditor } from './ops-editors/FeatureFlagsEditor';
import { MallGoodsEditor } from './ops-editors/MallGoodsEditor';
import { PrivilegeCardsEditor } from './ops-editors/PrivilegeCardsEditor';
import { RechargeTiersEditor } from './ops-editors/RechargeTiersEditor';

const CONFIG_TABS: Array<{ key: OpsConfigKey; label: string; icon: ReactNode }> = [
  { key: 'mall_goods', label: '礼包商城', icon: <Gift className="h-3.5 w-3.5" /> },
  { key: 'recharge_tiers', label: '充值档位', icon: <CreditCard className="h-3.5 w-3.5" /> },
  { key: 'privilege_cards', label: '周卡/月卡', icon: <Settings2 className="h-3.5 w-3.5" /> },
  { key: 'egg_pool', label: '砸金蛋奖池', icon: <Sparkles className="h-3.5 w-3.5" /> },
  { key: 'ops_feature_flags', label: '功能开关与维护', icon: <ToggleRight className="h-3.5 w-3.5" /> },
];

function summarizeConfigDiff(key: OpsConfigKey, before: unknown, after: unknown): DiffChangeRow[] {
  const rows: DiffChangeRow[] = [];
  if (key === 'mall_goods') {
    const bList = (before as MallGoodsConfigList).goods ?? [];
    const aList = (after as MallGoodsConfigList).goods ?? [];
    const bMap = new Map(bList.map((g) => [g.id, g]));
    for (const g of aList) {
      const old = bMap.get(g.id);
      if (!old) {
        rows.push({ label: `新增礼包 ${g.name}`, before: '—', after: `${g.price} ${g.priceCurrency}` });
      } else {
        if (old.price !== g.price || old.priceCurrency !== g.priceCurrency) {
          rows.push({
            label: `改价：${g.name}`,
            before: `${old.price} ${old.priceCurrency}`,
            after: `${g.price} ${g.priceCurrency}`,
            danger: true,
          });
        }
        if (old.enabled && !g.enabled) {
          rows.push({ label: `下架：${g.name}`, before: '已上架', after: '已下架', danger: true });
        }
      }
    }
    for (const old of bList) {
      if (!aList.some((x) => x.id === old.id)) {
        rows.push({ label: `移除礼包：${old.name}`, before: old.id, after: '删除', danger: true });
      }
    }
  } else if (key === 'recharge_tiers') {
    const bList = (before as RechargeTiersConfig).tiers ?? [];
    const aList = (after as RechargeTiersConfig).tiers ?? [];
    const bMap = new Map(bList.map((t) => [t.id, t]));
    for (const t of aList) {
      const old = bMap.get(t.id);
      if (!old) {
        rows.push({ label: `新增档位 ${t.label}`, before: '—', after: `¥${t.rmbYuan} / ${t.baseGold}金` });
      } else {
        if (old.rmbYuan !== t.rmbYuan || old.baseGold !== t.baseGold) {
          rows.push({
            label: `改价：${t.label}`,
            before: `¥${old.rmbYuan} / ${old.baseGold}金`,
            after: `¥${t.rmbYuan} / ${t.baseGold}金`,
            danger: true,
          });
        }
        if (old.enabled && !t.enabled) {
          rows.push({ label: `下架：${t.label}`, before: '启用', after: '下架', danger: true });
        }
      }
    }
  } else if (key === 'privilege_cards') {
    const bList = (before as PrivilegeCardsConfig).cards ?? [];
    const aList = (after as PrivilegeCardsConfig).cards ?? [];
    for (const c of aList) {
      const old = bList.find((x) => x.cardType === c.cardType);
      if (old && old.price !== c.price) {
        rows.push({
          label: `特权卡改价：${c.name}`,
          before: `${old.price} ${old.priceCurrency}`,
          after: `${c.price} ${c.priceCurrency}`,
          danger: true,
        });
      }
      if (old && old.enabled && !c.enabled) {
        rows.push({ label: `下架特权卡：${c.name}`, before: '启用', after: '下架', danger: true });
      }
    }
  } else if (key === 'egg_pool') {
    const b = before as EggPoolConfig;
    const a = after as EggPoolConfig;
    if (b.singleCostGold !== a.singleCostGold || b.tenCostGold !== a.tenCostGold) {
      rows.push({
        label: '抽卡定价',
        before: `单${b.singleCostGold} / 十${b.tenCostGold}`,
        after: `单${a.singleCostGold} / 十${a.tenCostGold}`,
        danger: true,
      });
    }
    if (b.pityLimit !== a.pityLimit) {
      rows.push({ label: '保底抽数', before: String(b.pityLimit), after: String(a.pityLimit) });
    }
    if (b.items.length !== a.items.length) {
      rows.push({ label: '奖池项数', before: String(b.items.length), after: String(a.items.length) });
    }
  } else if (key === 'ops_feature_flags') {
    const b = before as OpsFeatureFlags;
    const a = after as OpsFeatureFlags;
    (['playerMallEnabled', 'eggEventEnabled', 'fissionPromoEnabled', 'crownApplyEnabled'] as const).forEach(
      (k) => {
        if (b[k] !== a[k]) {
          rows.push({ label: k, before: String(b[k]), after: String(a[k]), danger: !a[k] });
        }
      },
    );
    if (b.maintenanceNotice !== a.maintenanceNotice) {
      rows.push({
        label: '维护公告',
        before: b.maintenanceNotice || '空',
        after: a.maintenanceNotice || '空',
      });
    }
  }
  return rows.length > 0 ? rows : [{ label: key, before: '旧版本', after: '已更新配置字段' }];
}

export function OpsConfigPage({
  items,
  notify,
}: {
  items: AdminItemCatalogEntry[];
  notify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, detail?: string) => void;
}) {
  const [activeKey, setActiveKey] = useState<OpsConfigKey>('mall_goods');
  const [record, setRecord] = useState<OpsConfigRecord<OpsConfigMap[OpsConfigKey]> | null>(null);
  const [loadedKey, setLoadedKey] = useState<OpsConfigKey | null>(null);
  const [draft, setDraft] = useState<OpsConfigMap[OpsConfigKey] | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // 折叠式原始 JSON 逃生舱
  const [jsonOpen, setJsonOpen] = useState(false);
  const [rawJson, setRawJson] = useState('');
  const [jsonErr, setJsonErr] = useState<string | null>(null);

  const load = useCallback(
    async (key: OpsConfigKey) => {
      setLoading(true);
      setJsonErr(null);
      try {
        const res = await adminFetch<OpsConfigRecord<OpsConfigMap[OpsConfigKey]>>(
          `/admin/ops-config/${key}`,
        );
        setRecord(res);
        setLoadedKey(key);
        setDraft(structuredClone(res.config));
        setRawJson(JSON.stringify(res.config, null, 2));
      } catch (err) {
        notify('error', `配置 ${key} 加载失败`, err instanceof Error ? err.message : undefined);
      } finally {
        setLoading(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    void load(activeKey);
  }, [activeKey, load]);

  useEffect(() => {
    if (draft && !jsonOpen) {
      setRawJson(JSON.stringify(draft, null, 2));
    }
  }, [draft, jsonOpen]);

  const keyMatched = loadedKey === activeKey && record !== null && draft !== null;

  const dirty = useMemo(() => {
    if (!keyMatched || !record || !draft) return false;
    return JSON.stringify(record.config) !== JSON.stringify(draft);
  }, [draft, keyMatched, record]);

  const diffRows = useMemo(() => {
    if (!keyMatched || !record || !draft) return [];
    return summarizeConfigDiff(activeKey, record.config, draft);
  }, [activeKey, draft, keyMatched, record]);

  const applyRawJson = () => {
    try {
      const parsed = JSON.parse(rawJson) as OpsConfigMap[OpsConfigKey];
      setDraft(parsed);
      setJsonErr(null);
      notify('info', '已从原始 JSON 应用到表单草稿', '请核对后点击保存以提交至服务端校验');
    } catch (err) {
      setJsonErr(err instanceof Error ? err.message : 'JSON 解析失败');
    }
  };

  const eggItems =
    keyMatched && activeKey === 'egg_pool' && Array.isArray((draft as Partial<EggPoolConfig>).items)
      ? (draft as EggPoolConfig).items
      : null;

  const eggInvalid =
    activeKey === 'egg_pool' &&
    keyMatched &&
    (!eggItems ||
      eggItems.length === 0 ||
      eggItems.reduce((s, i) => s + Math.max(0, i.weight || 0), 0) <= 0);

  const executeSave = async (note: string) => {
    if (!record || !draft) return;
    setSaving(true);
    try {
      const saved = await adminFetch<OpsConfigRecord<OpsConfigMap[OpsConfigKey]>>(
        `/admin/ops-config/${activeKey}`,
        {
          method: 'PUT',
          body: {
            expectedVersion: record.version,
            config: draft,
            note: note || undefined,
          },
        },
      );
      setRecord(saved);
      setDraft(structuredClone(saved.config));
      setRawJson(JSON.stringify(saved.config, null, 2));
      setConfirmOpen(false);
      notify('success', `配置 ${activeKey} 已热更新`, `版本升级至 v${saved.version}`);
    } catch (err) {
      notify('error', '保存热配置失败', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="运营热配置"
        subtitle={
          record
            ? `当前域：${activeKey} · 乐观锁版本 v${record.version}${record.isDefault ? '（默认快照）' : ''} · 更新人：${record.updatedBy === 'system_default' ? '系统默认' : record.updatedBy}${record.updatedAt ? ` · ${formatTime(record.updatedAt)}` : ''}`
            : '五大运营域热配置可视化编辑（含乐观锁并发冲突保护）'
        }
        actions={
          <>
            <button
              type="button"
              className="admin-btn-secondary ui-trans inline-flex items-center gap-1.5"
              onClick={() => {
                if (draft) setRawJson(JSON.stringify(draft, null, 2));
                setJsonOpen((v) => !v);
              }}
            >
              <Code2 className="h-4 w-4" />
              {jsonOpen ? '收起原始 JSON' : '原始 JSON 逃生舱'}
            </button>
            <button
              type="button"
              className="admin-btn-secondary ui-trans inline-flex items-center gap-1.5"
              disabled={loading}
              onClick={() => void load(activeKey)}
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </button>
            <button
              type="button"
              className="admin-btn-primary ui-trans inline-flex items-center gap-1.5"
              disabled={!dirty || saving || eggInvalid}
              onClick={() => setConfirmOpen(true)}
            >
              <Save className="h-4 w-4" />
              保存变更
            </button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--color-line)] pb-3">
        {CONFIG_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`ui-trans inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[14px] font-medium ${
              activeKey === t.key
                ? 'border-blue-500/50 bg-blue-500/20 text-blue-200'
                : 'border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'
            }`}
            onClick={() => {
              if (activeKey === t.key) return;
              setJsonOpen(false);
              setLoadedKey(null);
              setRecord(null);
              setDraft(null);
              setLoading(true);
              setActiveKey(t.key);
            }}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
        {record && (
          <Badge tone={dirty ? 'amber' : 'green'} className="ml-auto">
            {dirty ? '有未保存改动' : `v${record.version} 已同步`}
          </Badge>
        )}
      </div>

      {jsonOpen && (
        <section className="admin-card space-y-2 border-amber-500/35 bg-[#121822] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[12px] text-amber-200">
              原始 JSON 逃生舱（高级用法）：修改后点击“应用到表单草稿”，最终仍由服务端 Zod 与物品引用校验兜底。
            </div>
            <button
              type="button"
              className="admin-btn-secondary ui-trans !py-1 !text-[12px]"
              onClick={applyRawJson}
            >
              应用到表单草稿
            </button>
          </div>
          {jsonErr && <div className="text-[12px] text-red-300">{jsonErr}</div>}
          <textarea
            rows={12}
            spellCheck={false}
            className="admin-input w-full font-mono !text-[12px]"
            value={rawJson}
            onChange={(e) => setRawJson(e.target.value)}
          />
        </section>
      )}

      <section className="admin-card p-4">
        {loading || !keyMatched || !draft ? (
          <div className="py-12 text-center text-[12px] text-[var(--color-fg-subtle)]">
            正在加载 {activeKey} 配置…
          </div>
        ) : activeKey === 'mall_goods' ? (
          <MallGoodsEditor
            value={draft as MallGoodsConfigList}
            onChange={(next) => setDraft(next)}
            items={items}
          />
        ) : activeKey === 'recharge_tiers' ? (
          <RechargeTiersEditor
            value={draft as RechargeTiersConfig}
            onChange={(next) => setDraft(next)}
          />
        ) : activeKey === 'privilege_cards' ? (
          <PrivilegeCardsEditor
            value={draft as PrivilegeCardsConfig}
            onChange={(next) => setDraft(next)}
            items={items}
          />
        ) : activeKey === 'egg_pool' ? (
          <EggPoolEditor
            value={draft as EggPoolConfig}
            onChange={(next) => setDraft(next)}
            items={items}
          />
        ) : (
          <FeatureFlagsEditor
            value={draft as OpsFeatureFlags}
            onChange={(next) => setDraft(next)}
          />
        )}
      </section>

      <DiffConfirmModal
        open={confirmOpen}
        title={`确认保存运营热配置：${activeKey}`}
        description={`提交将携带 expectedVersion=${record?.version ?? 0}；若其他人已率先保存，后端将返回 CONFLICT 阻止静默覆盖。`}
        changes={diffRows}
        danger={diffRows.some((r) => r.danger)}
        confirmLabel="确认写入并热生效"
        noteLabel="变更说明（写入审计日志，可选）"
        notePlaceholder="例如：周末活动调价 / 临时关闭维护开关"
        busy={saving}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={(note) => void executeSave(note)}
      />
    </div>
  );
}
