import type { OpsFeatureFlags } from '@js/shared';

export function FeatureFlagsEditor({
  value,
  onChange,
}: {
  value: OpsFeatureFlags;
  onChange: (next: OpsFeatureFlags) => void;
}) {
  const switches: Array<{ key: keyof OpsFeatureFlags; title: string; desc: string }> = [
    { key: 'playerMallEnabled', title: '玩家商城入口', desc: '关闭后前端隐藏/拦截商城购买入口' },
    { key: 'eggEventEnabled', title: '砸金蛋活动', desc: '控制砸金蛋单抽/十连接口开放状态' },
    { key: 'fissionPromoEnabled', title: '裂变邀请活动', desc: '默认关闭，按运营排期开启' },
    { key: 'crownApplyEnabled', title: '自助冠名申请', desc: '控制玩家端提交冠名申请入口' },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {switches.map((sw) => {
          const checked = Boolean(value[sw.key]);
          return (
            <label
              key={sw.key}
              className="flex cursor-pointer items-start justify-between gap-3 rounded-md border border-[var(--color-line)] bg-[var(--color-canvas)]/45 p-3.5"
            >
              <div>
                <div className="text-[14px] font-medium text-[var(--color-fg)]">{sw.title}</div>
                <div className="mt-0.5 text-[12px] text-[var(--color-fg-subtle)]">{sw.desc}</div>
              </div>
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-blue-500"
                checked={checked}
                onChange={(e) => onChange({ ...value, [sw.key]: e.target.checked })}
              />
            </label>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-3 rounded-md border border-[var(--color-line)] bg-[var(--color-canvas)]/45 p-4 md:grid-cols-3">
        <label className="space-y-1 md:col-span-2">
          <span className="text-[12px] text-[var(--color-fg-muted)]">维护提示公告（留空表示无维护提示）</span>
          <input
            type="text"
            className="admin-input w-full"
            maxLength={200}
            value={value.maintenanceNotice}
            onChange={(e) => onChange({ ...value, maintenanceNotice: e.target.value })}
            placeholder="例如：将于今晚 23:55 进行例行热更，请提前下线"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[12px] text-[var(--color-fg-muted)]">维护窗口文案</span>
          <input
            type="text"
            className="admin-input w-full font-mono"
            maxLength={64}
            value={value.maintenanceWindowHint}
            onChange={(e) => onChange({ ...value, maintenanceWindowHint: e.target.value })}
            placeholder="23:55–00:10"
          />
        </label>
      </div>
    </div>
  );
}
