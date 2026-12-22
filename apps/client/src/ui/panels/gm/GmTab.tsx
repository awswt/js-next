import { useState, type ComponentType } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  DatabaseBackup,
  LoaderCircle,
  Lock,
  RefreshCw,
  Sparkles,
  Wand2,
  Zap,
} from 'lucide-react';
import { GM_RESOURCES, type GmResource } from '@js/shared';
import { usePhase6Store } from '../../../stores/phase6-store';
import { usePlayerStore } from '../../../stores/player-store';
import { FOCUS_RING } from '../../lib/styles';
import { P5Button, P5Card, P5Loading } from '../../phase5/kit';
import { GmAccountCards } from './GmAccountCards';
import { StatusNotice } from './StatusNotice';
import { INPUT_CLASS, QUICK_AMOUNTS, RESOURCE_META, formatCount } from './gm-utils';

export function GmTab() {
  const gmStatus = usePhase6Store((state) => state.gmStatus);
  const gmEnabled = usePhase6Store((state) => state.gmEnabled);
  const gmStatusError = usePhase6Store((state) => state.gmStatusError);
  const busy = usePhase6Store((state) => state.busy);
  const lastGmMessage = usePhase6Store((state) => state.lastGmMessage);
  const refreshGmStatus = usePhase6Store((state) => state.refreshGmStatus);
  const grantResource = usePhase6Store((state) => state.grantResource);
  const setLevel = usePhase6Store((state) => state.setLevel);
  const refillStamina = usePhase6Store((state) => state.refillStamina);
  const player = usePlayerStore((state) => state.snapshot?.player ?? null);

  const [resource, setResource] = useState<GmResource>('gold');
  const [amount, setAmount] = useState('1000');
  const [levelText, setLevelText] = useState('');

  const amountNumber = amount.length > 0 && /^\d+$/.test(amount) ? Number(amount) : NaN;
  const amountValid = Number.isSafeInteger(amountNumber) && amountNumber >= 1 && amountNumber <= 1_000_000_000;
  const levelNumber = levelText.length > 0 && /^\d+$/.test(levelText) ? Number(levelText) : NaN;
  const levelValid = Number.isSafeInteger(levelNumber) && levelNumber >= 1 && levelNumber <= 999;
  const anyBusy = busy !== null;

  if (gmStatus === 'loading' || gmStatus === 'idle') {
    return <P5Loading label="正在向权威服务端确认 GM 开关状态…" />;
  }

  if (gmStatus === 'error') {
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-3 py-8">
        <StatusNotice tone="error">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>无法读取 GM 状态：{gmStatusError ?? '网络异常'}。请确认已登录且灵脉连接正常。</span>
        </StatusNotice>
        <div>
          <P5Button tone="normal" onClick={() => void refreshGmStatus()}>
            <RefreshCw size={13} aria-hidden="true" />
            重新检测
          </P5Button>
        </div>
      </div>
    );
  }

  if (gmEnabled !== true) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-4 py-6">
        <P5Card className="border-amber-300/25 bg-amber-400/5">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-amber-300/35 bg-ink-950/60 text-amber-200">
              <Lock size={20} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-semibold text-amber-100">GM 调试台未开启</h3>
              <p className="mt-1 text-xs leading-relaxed text-mist-300">
                权威服务端当前未启用 GM 调试（ENABLE_GM 不为 true）。此时发放资源、修改等级与补满体力都会被服务端以 403 拒绝，前端不会绕过校验或本地伪造结果。
              </p>
            </div>
          </div>
        </P5Card>
        <div className="flex flex-wrap items-center gap-2">
          <P5Button tone="normal" onClick={() => void refreshGmStatus()}>
            <RefreshCw size={13} aria-hidden="true" />
            重新检测开关
          </P5Button>
          <span className="text-[11px] text-mist-400">
            如需使用调试台，请在服务端启动环境中设置 ENABLE_GM=true 后重启，再回到此处刷新。
          </span>
        </div>
        <StatusNotice tone="info">
          <DatabaseBackup size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>存档导出与导入不受 GM 开关影响，可切换到「存档导出 / 导入」页签正常使用。</span>
        </StatusNotice>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="gm-console-enabled">
      <GmAccountCards player={player} />

      <P5Card>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-gold-100">
            <Coins size={16} aria-hidden="true" />
            资源发放
          </div>
          <span className="text-[11px] text-mist-400">先选资源，再点快捷额度或自定义发放</span>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {GM_RESOURCES.map((key) => {
            const meta = RESOURCE_META[key];
            const Icon: ComponentType<{ size?: number; className?: string }> = meta.icon;
            const active = resource === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setResource(key)}
                aria-pressed={active}
                data-testid={`gm-resource-${key}`}
                className={`rounded-2xl border bg-gradient-to-br p-3 text-left transition-[border-color,opacity,box-shadow] duration-150 ${FOCUS_RING} ${meta.tone} ${active ? 'border-gold-300/80 shadow-[0_0_26px_rgba(255,214,130,0.16)] ring-1 ring-gold-300/45' : 'border-white/10 opacity-80 hover:opacity-100'}`}
              >
                <div className="flex items-center justify-between">
                  <Icon size={19} aria-hidden="true" />
                  <span className="text-[10px] text-mist-400">{meta.label}</span>
                </div>
                <div className="mt-2 text-sm font-bold text-mist-50">{meta.label}</div>
                <div className="mt-0.5 text-[10px] leading-snug text-mist-300">{meta.hint}</div>
              </button>
            );
          })}
        </div>

        <div className="mt-3 rounded-2xl border border-gold-300/15 bg-ink-950/40 p-3">
          <div className="text-xs font-semibold text-gold-100">为「{RESOURCE_META[resource].label}」发放</div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {QUICK_AMOUNTS.map((quick) => (
              <button
                key={quick}
                type="button"
                disabled={anyBusy}
                onClick={() => void grantResource(resource, quick)}
                data-testid={`gm-quick-${quick}`}
                className={`min-h-[44px] rounded-full border border-gold-300/30 bg-gold-400/10 px-3 py-1.5 text-xs font-semibold text-gold-100 transition-colors duration-150 hover:border-gold-300/70 hover:bg-gold-400/20 disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING}`}
              >
                +{formatCount(quick)}
              </button>
            ))}
          </div>
          <form
            className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center"
            onSubmit={(event) => {
              event.preventDefault();
              if (!amountValid || anyBusy) return;
              void grantResource(resource, amountNumber);
            }}
          >
            <label htmlFor="gm-amount-input" className="text-xs text-mist-300">
              自定义数量
            </label>
            <input
              id="gm-amount-input"
              data-testid="gm-amount-input"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={amount}
              maxLength={10}
              placeholder="1 ~ 1000000000"
              onChange={(event) => setAmount(event.target.value.replace(/\D/g, ''))}
              aria-invalid={amount.length > 0 && !amountValid}
              className={`${INPUT_CLASS} sm:max-w-[220px]`}
            />
            <button
              type="submit"
              disabled={!amountValid || anyBusy}
              data-testid="gm-grant-submit"
              className={`gold-cta inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold text-[#3a2608] transition-[transform,filter] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING}`}
            >
              {busy === 'grant' ? (
                <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles size={14} aria-hidden="true" />
              )}
              发放资源
            </button>
            {!amountValid && amount.length > 0 ? (
              <span className="text-[11px] text-rose-300">请输入 1 ~ 1000000000 的正整数</span>
            ) : null}
          </form>
        </div>
      </P5Card>

      <div className="grid gap-3 lg:grid-cols-2">
        <P5Card>
          <div className="flex items-center gap-2 text-sm font-semibold text-gold-100">
            <Wand2 size={16} aria-hidden="true" />
            设定角色等级
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-mist-400">
            服务端会将角色等级设为指定值并校准对应经验；若等级超出范围或 GM 关闭会整单拒绝。
          </p>
          <form
            className="mt-3 flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!levelValid || anyBusy) return;
              void setLevel(levelNumber).then((ok) => {
                if (ok) setLevelText('');
              });
            }}
          >
            <label htmlFor="gm-level-input" className="sr-only">
              目标等级
            </label>
            <input
              id="gm-level-input"
              data-testid="gm-level-input"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={levelText}
              maxLength={3}
              placeholder="目标等级 1 ~ 999"
              onChange={(event) => setLevelText(event.target.value.replace(/\D/g, ''))}
              aria-invalid={levelText.length > 0 && !levelValid}
              className={`${INPUT_CLASS} max-w-[180px]`}
            />
            <P5Button
              tone="normal"
              busy={busy === 'level'}
              disabled={!levelValid || (anyBusy && busy !== 'level')}
              onClick={() => {
                if (levelValid && !anyBusy) {
                  void setLevel(levelNumber).then((ok) => {
                    if (ok) setLevelText('');
                  });
                }
              }}
            >
              设定等级
            </P5Button>
            {levelText.length > 0 && !levelValid ? (
              <span className="text-[11px] text-rose-300">范围 1 ~ 999 的整数</span>
            ) : null}
          </form>
        </P5Card>

        <P5Card>
          <div className="flex items-center gap-2 text-sm font-semibold text-gold-100">
            <Zap size={16} aria-hidden="true" />
            补满体力
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-mist-400">
            将当前体力恢复到上限（{player ? formatCount(player.maxStamina) : '—'}），并重置下一次恢复时间点。
          </p>
          <div className="mt-3">
            <P5Button
              tone="gold"
              busy={busy === 'stamina'}
              disabled={anyBusy && busy !== 'stamina'}
              onClick={() => {
                if (!anyBusy) void refillStamina();
              }}
            >
              <Zap size={14} aria-hidden="true" />
              补满体力
            </P5Button>
          </div>
        </P5Card>
      </div>

      {lastGmMessage ? (
        <StatusNotice tone="ok">
          <CheckCircle2 size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span data-testid="gm-last-message">最近一次指令结果：{lastGmMessage}</span>
        </StatusNotice>
      ) : null}

      <div className="flex items-center justify-between gap-2 text-[11px] text-mist-500">
        <span>调试台仅在服务端开启 ENABLE_GM 时可用；关闭后所有指令立即失效。</span>
        <P5Button tone="ghost" onClick={() => void refreshGmStatus()}>
          刷新状态
        </P5Button>
      </div>
    </div>
  );
}
