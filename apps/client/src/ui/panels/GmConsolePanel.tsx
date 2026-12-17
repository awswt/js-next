import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  DatabaseBackup,
  Download,
  FileJson,
  Gem,
  Heart,
  LoaderCircle,
  Lock,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Upload,
  Wand2,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import {
  GM_RESOURCES,
  type BackupRow,
  type GmResource,
  type PlayerBackup,
} from '@js/shared';
import { useAuthStore } from '../../stores/auth-store';
import { usePhase6Store } from '../../stores/phase6-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import {
  MAX_BACKUP_FILE_BYTES,
  backupFileName,
  formatBackupTime,
  validateBackupText,
} from '../../lib/backup-file';
import { FOCUS_RING } from '../lib/styles';
import { P5Button, P5Card, P5Chip, P5Loading, P5Shell } from '../phase5/kit';

type Phase6Tab = 'gm' | 'backup';

const RESOURCE_META: Record<GmResource, { label: string; hint: string; icon: LucideIcon; tone: string }> = {
  copper: { label: '铜钱', hint: '城建与养成通用货币', icon: Coins, tone: 'from-amber-400/20 to-yellow-600/5 text-amber-200' },
  gold: { label: '元宝', hint: '招贤与稀有养成', icon: Gem, tone: 'from-rose-400/20 to-fuchsia-600/5 text-rose-200' },
  spirit: { label: '灵气', hint: '科技研习与突破', icon: Sparkles, tone: 'from-sky-400/20 to-indigo-600/5 text-sky-200' },
  stamina: { label: '体力', hint: '征战与扫荡消耗', icon: Zap, tone: 'from-emerald-400/20 to-teal-600/5 text-emerald-200' },
  friendship: { label: '友情点', hint: '好友互助与社交', icon: Heart, tone: 'from-pink-400/20 to-rose-600/5 text-pink-200' },
};

const QUICK_AMOUNTS = [100, 1_000, 10_000, 100_000] as const;

const INPUT_CLASS = `w-full rounded-xl border border-gold-300/25 bg-ink-950/70 px-3 py-2 text-sm text-mist-50 outline-none transition placeholder:text-mist-500 focus:border-gold-300/70 ${FOCUS_RING}`;

function formatCount(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('zh-CN') : '—';
}

function rowText(row: BackupRow | undefined, key: string): string {
  const value = row?.[key];
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return formatCount(value);
  return '—';
}

function backupSummaryLine(backup: PlayerBackup): string {
  const t = backup.tables;
  return `建筑 ${t.buildings.length} · 武将 ${t.heroes.length} · 装备 ${t.equipment.length} · 背包 ${t.inventory.length} · 战役 ${t.campaign.length} · 护符 ${t.amulets.length}`;
}

function triggerJsonDownload(backup: PlayerBackup, fileName: string): void {
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_500);
}

function StatusNotice({ tone, children }: { tone: 'error' | 'warn' | 'ok' | 'info'; children: ReactNode }) {
  const styles: Record<typeof tone, string> = {
    error: 'border-rose-400/40 bg-rose-500/12 text-rose-100',
    warn: 'border-amber-300/40 bg-amber-400/10 text-amber-100',
    ok: 'border-emerald-300/40 bg-emerald-500/12 text-emerald-100',
    info: 'border-sky-300/30 bg-sky-500/10 text-sky-100',
  };
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2 rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed ${styles[tone]}`}>
      {children}
    </div>
  );
}

function GmTab() {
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

  if (gmStatus === 'loading' || gmStatus === 'idle') return <P5Loading label="正在向权威服务端确认 GM 开关状态…" />;

  if (gmStatus === 'error') {
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-3 py-8">
        <StatusNotice tone="error">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>无法读取 GM 状态：{gmStatusError ?? '网络异常'}。请确认已登录且灵脉连接正常。</span>
        </StatusNotice>
        <div><P5Button tone="normal" onClick={() => void refreshGmStatus()}><RefreshCw size={13} aria-hidden="true" />重新检测</P5Button></div>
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
            <RefreshCw size={13} aria-hidden="true" />重新检测开关
          </P5Button>
          <span className="text-[11px] text-mist-400">如需使用调试台，请在服务端启动环境中设置 ENABLE_GM=true 后重启，再回到此处刷新。</span>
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
      <div className="grid gap-3 lg:grid-cols-[1.15fr_1fr]">
        <P5Card className="border-gold-300/25">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-gold-100"><Wand2 size={16} aria-hidden="true" />当前账号快照</div>
            <P5Chip tone="ok">GM 已开启</P5Chip>
          </div>
          {player ? (
            <>
              <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-display text-xl font-bold text-mist-50">{player.name}</span>
                <span className="rounded-full border border-gold-300/35 bg-gold-400/10 px-2 py-0.5 text-[11px] font-semibold text-gold-200">Lv.{player.level}</span>
                <span className="text-[11px] text-mist-400">经验 {formatCount(player.exp)} · 最大体力 {formatCount(player.maxStamina)}</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                {GM_RESOURCES.map((key) => {
                  const meta = RESOURCE_META[key];
                  const Icon = meta.icon;
                  return (
                    <div key={key} className="rounded-xl border border-white/10 bg-ink-950/45 px-2.5 py-2">
                      <div className="flex items-center gap-1 text-[10px] text-mist-400"><Icon size={12} aria-hidden="true" />{meta.label}</div>
                      <div className="mt-1 truncate font-mono text-sm font-semibold text-mist-50" title={String(player[key])}>{formatCount(player[key])}</div>
                    </div>
                  );
                })}
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-mist-500">以上为玩家快照投影；每次 GM 指令成功后用服务端返回的最新 playerState 覆盖本页数值。</p>
            </>
          ) : (
            <p className="mt-3 text-xs text-mist-400">尚未读取到玩家快照，请稍候或先在主城完成加载。</p>
          )}
        </P5Card>

        <P5Card>
          <div className="flex items-center gap-2 text-sm font-semibold text-gold-100"><ShieldAlert size={16} aria-hidden="true" />调试范围说明</div>
          <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-mist-300">
            <li>· 只作用于当前登录账号，不能指定其他玩家。</li>
            <li>· 发放数量为 1 ~ 1,000,000,000 的正整数，单次只发放一种资源。</li>
            <li>· 角色等级范围 1 ~ 999；设定等级由服务端同步校准经验值。</li>
            <li>· 资源上限、数值校验与写库均由服务端事务完成，所有失败都不会改动进度。</li>
          </ul>
        </P5Card>
      </div>

      <P5Card>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-gold-100"><Coins size={16} aria-hidden="true" />资源发放</div>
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
                className={`rounded-2xl border bg-gradient-to-br p-3 text-left transition ${FOCUS_RING} ${meta.tone} ${active ? 'border-gold-300/80 shadow-[0_0_26px_rgba(255,214,130,0.16)] ring-1 ring-gold-300/45' : 'border-white/10 opacity-80 hover:opacity-100'}`}
              >
                <div className="flex items-center justify-between"><Icon size={19} aria-hidden="true" /><span className="text-[10px] text-mist-400">{meta.label}</span></div>
                <div className="mt-2 text-sm font-bold text-mist-50">{meta.label}</div>
                <div className="mt-0.5 text-[10px] leading-snug text-mist-300">{meta.hint}</div>
              </button>
            );
          })}
        </div>

        <div className="mt-3 rounded-2xl border border-gold-300/15 bg-ink-950/40 p-3">
          <div className="text-xs font-semibold text-gold-100">
            为「{RESOURCE_META[resource].label}」发放
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {QUICK_AMOUNTS.map((quick) => (
              <button
                key={quick}
                type="button"
                disabled={anyBusy}
                onClick={() => void grantResource(resource, quick)}
                data-testid={`gm-quick-${quick}`}
                className={`rounded-full border border-gold-300/30 bg-gold-400/10 px-3 py-1.5 text-xs font-semibold text-gold-100 transition hover:border-gold-300/70 hover:bg-gold-400/20 disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING}`}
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
            <label htmlFor="gm-amount-input" className="text-xs text-mist-300">自定义数量</label>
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
              className={`gold-cta inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold text-[#3a2608] transition active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING}`}
            >
              {busy === 'grant' ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
              发放资源
            </button>
            {!amountValid && amount.length > 0 ? <span className="text-[11px] text-rose-300">请输入 1 ~ 1000000000 的正整数</span> : null}
          </form>
        </div>
      </P5Card>

      <div className="grid gap-3 lg:grid-cols-2">
        <P5Card>
          <div className="flex items-center gap-2 text-sm font-semibold text-gold-100"><Wand2 size={16} aria-hidden="true" />设定角色等级</div>
          <p className="mt-1 text-[11px] leading-relaxed text-mist-400">服务端会将角色等级设为指定值并校准对应经验；若等级超出范围或 GM 关闭会整单拒绝。</p>
          <form
            className="mt-3 flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!levelValid || anyBusy) return;
              void setLevel(levelNumber).then((ok) => { if (ok) setLevelText(''); });
            }}
          >
            <label htmlFor="gm-level-input" className="sr-only">目标等级</label>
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
            <P5Button tone="normal" busy={busy === 'level'} disabled={!levelValid || (anyBusy && busy !== 'level')} onClick={() => { if (levelValid && !anyBusy) void setLevel(levelNumber).then((ok) => { if (ok) setLevelText(''); }); }}>
              设定等级
            </P5Button>
            {levelText.length > 0 && !levelValid ? <span className="text-[11px] text-rose-300">范围 1 ~ 999 的整数</span> : null}
          </form>
        </P5Card>

        <P5Card>
          <div className="flex items-center gap-2 text-sm font-semibold text-gold-100"><Zap size={16} aria-hidden="true" />补满体力</div>
          <p className="mt-1 text-[11px] leading-relaxed text-mist-400">将当前体力恢复到上限（{player ? formatCount(player.maxStamina) : '—'}），并重置下一次恢复时间点。</p>
          <div className="mt-3">
            <P5Button tone="gold" busy={busy === 'stamina'} disabled={anyBusy && busy !== 'stamina'} onClick={() => { if (!anyBusy) void refillStamina(); }}>
              <Zap size={14} aria-hidden="true" />补满体力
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
        <P5Button tone="ghost" onClick={() => void refreshGmStatus()}>刷新状态</P5Button>
      </div>
    </div>
  );
}

function BackupTab() {
  const busy = usePhase6Store((state) => state.busy);
  const lastExport = usePhase6Store((state) => state.lastExport);
  const lastImport = usePhase6Store((state) => state.lastImport);
  const exportBackup = usePhase6Store((state) => state.exportBackup);
  const importBackup = usePhase6Store((state) => state.importBackup);
  const authPlayerId = useAuthStore((state) => state.playerId);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [picked, setPicked] = useState<{ fileName: string; backup: PlayerBackup } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    // 切换登录账号时丢弃上一位用户挑选的存档，避免误导入。
    setPicked(null);
    setImportError(null);
    setConfirmed(false);
  }, [authPlayerId]);

  const reject = (message: string): void => {
    setPicked(null);
    setConfirmed(false);
    setImportError(message);
    useUiStore.getState().pushToast({ tone: 'error', title: '存档不可用', message });
  };

  const onFileChange = async (file: File | null | undefined): Promise<void> => {
    setImportError(null);
    setPicked(null);
    setConfirmed(false);
    if (!file) return;
    if (file.size > MAX_BACKUP_FILE_BYTES) {
      reject(`文件「${file.name}」超过 4 MB 上限，已拒绝读取。`);
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      reject(`无法读取文件「${file.name}」，请确认文件未被占用后重试。`);
      return;
    }
    const result = validateBackupText(text);
    if (!result.ok) {
      reject(`文件「${file.name}」校验未通过：${result.error}`);
      return;
    }
    if (!authPlayerId || result.backup.playerId !== authPlayerId) {
      reject(`文件「${file.name}」属于玩家 ${result.backup.playerId}，与当前登录账号不一致，已拒绝导入。只能恢复本账号导出的存档。`);
      return;
    }
    setPicked({ fileName: file.name, backup: result.backup });
  };

  const handleExport = async (): Promise<void> => {
    const backup = await exportBackup();
    if (!backup) return;
    const fileName = usePhase6Store.getState().lastExport?.fileName ?? backupFileName(backup.playerId, Date.now());
    try {
      triggerJsonDownload(backup, fileName);
    } catch {
      useUiStore.getState().pushToast({
        tone: 'error',
        title: '浏览器未完成下载',
        message: '已生成存档数据，但当前环境不支持自动保存文件；请更换现代浏览器后重试。',
      });
    }
  };

  const handleImport = async (): Promise<void> => {
    if (!picked || !confirmed || busy) return;
    const ok = await importBackup(picked.backup);
    if (ok) {
      setPicked(null);
      setConfirmed(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const exportBusy = busy === 'export';
  const importBusy = busy === 'import';
  const preview = picked?.backup ?? null;
  const previewPlayer = preview?.tables.players[0];

  return (
    <div className="space-y-4" data-testid="backup-panel">
      <div className="grid gap-3 lg:grid-cols-2">
        <P5Card className="border-gold-300/25">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-gold-100"><Download size={16} aria-hidden="true" />导出 JSON 存档</div>
            <P5Chip tone="normal">只读 · 不改进度</P5Chip>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-mist-300">
            从权威服务端导出当前账号的养成数据快照，生成格式化 JSON 文件并下载到本机。导出的存档不包含登录令牌、密码散列、聊天、排行榜公共记录或战斗回放。
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <P5Button tone="gold" busy={exportBusy} disabled={busy !== null && busy !== 'export'} onClick={() => void handleExport()}>
              <FileJson size={14} aria-hidden="true" />{exportBusy ? '正在导出…' : '导出 JSON 存档'}
            </P5Button>
            <span className="text-[11px] text-mist-500">导出的文件请妥善保管，不要分享给他人。</span>
          </div>
          {lastExport ? (
            <div className="mt-3 rounded-xl border border-emerald-300/25 bg-emerald-500/8 px-3 py-2 text-[11px] leading-relaxed text-emerald-100" data-testid="backup-last-export">
              <div className="flex items-center gap-1.5 font-semibold"><CheckCircle2 size={13} aria-hidden="true" />最近一次导出</div>
              <div className="mt-1 break-all font-mono text-emerald-50/90">{lastExport.fileName}</div>
              <div className="mt-0.5 text-emerald-100/75">服务端导出时间：{formatBackupTime(lastExport.exportedAt)} · 武将 {lastExport.heroCount} · 背包 {lastExport.inventoryCount}</div>
            </div>
          ) : null}
        </P5Card>

        <P5Card className="border-rose-300/20">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-gold-100"><Upload size={16} aria-hidden="true" />导入 JSON 存档</div>
            <P5Chip tone="warn">会覆盖当前进度</P5Chip>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-mist-300">
            选择本账号导出的存档文件，先做共享 Zod 契约校验与账号归属核对，再由服务端在事务中替换当前玩家的养成数据。格式不正确、不属于本账号或导入失败的存档都不会改动现有进度。
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              ref={inputRef}
              id="backup-file-input"
              data-testid="backup-file-input"
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                void onFileChange(file);
              }}
            />
            <button
              type="button"
              disabled={importBusy || busy !== null}
              onClick={() => inputRef.current?.click()}
              className={`inline-flex items-center justify-center gap-1.5 rounded-full border border-sky-300/40 bg-sky-500/20 px-3.5 py-1.5 text-xs font-semibold text-sky-50 transition hover:bg-sky-500/30 disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING}`}
            >
              <Upload size={14} aria-hidden="true" />选择存档文件
            </button>
            <span className="text-[11px] text-mist-500">仅接受 .json，最大 4 MB</span>
          </div>
          {importError ? (
            <div className="mt-3" data-testid="backup-import-error">
              <StatusNotice tone="error"><AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" /><span>{importError}</span></StatusNotice>
            </div>
          ) : null}
        </P5Card>
      </div>

      {preview && picked ? (
        <div data-testid="backup-preview">
        <P5Card className="border-gold-300/35">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-gold-100"><FileJson size={16} aria-hidden="true" />存档预览</div>
            <P5Chip tone="ok">格式校验通过 · 归属本账号</P5Chip>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-white/10 bg-ink-950/45 px-3 py-2"><div className="text-[10px] text-mist-400">文件名</div><div className="mt-1 break-all font-mono text-[11px] font-semibold text-mist-50">{picked.fileName}</div></div>
            <div className="rounded-xl border border-white/10 bg-ink-950/45 px-3 py-2"><div className="text-[10px] text-mist-400">导出时间</div><div className="mt-1 text-xs font-semibold text-mist-50">{formatBackupTime(preview.exportedAt)}</div></div>
            <div className="rounded-xl border border-white/10 bg-ink-950/45 px-3 py-2"><div className="text-[10px] text-mist-400">存档角色</div><div className="mt-1 truncate text-xs font-semibold text-mist-50">{rowText(previewPlayer, 'name')} · Lv.{rowText(previewPlayer, 'level')}</div></div>
            <div className="rounded-xl border border-white/10 bg-ink-950/45 px-3 py-2"><div className="text-[10px] text-mist-400">存档货币</div><div className="mt-1 truncate text-xs font-semibold text-mist-50">铜钱 {rowText(previewPlayer, 'copper')} · 元宝 {rowText(previewPlayer, 'gold')}</div></div>
          </div>
          <div className="mt-2 rounded-xl border border-white/10 bg-ink-950/35 px-3 py-2 text-[11px] leading-relaxed text-mist-300">
            <div className="break-all text-mist-400">玩家 ID：<span className="font-mono text-mist-200">{preview.playerId}</span> · 文件：<span className="font-mono text-mist-200">{picked.fileName}</span></div>
            <div className="mt-1 text-mist-200">{backupSummaryLine(preview)}</div>
          </div>
          <div className="mt-3 rounded-2xl border border-rose-400/35 bg-rose-500/10 p-3">
            <div className="flex items-start gap-2 text-xs text-rose-100">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <div className="font-semibold">导入将覆盖当前玩家的全部养成数据</div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-rose-100/80">包括等级、资源、建筑、武将、装备、布阵、战役进度、活动与福利状态等；此操作不可撤销，建议先导出当前存档留底。</div>
              </div>
            </div>
            <label htmlFor="backup-confirm-checkbox" className="mt-2.5 flex cursor-pointer items-start gap-2 text-xs text-rose-50">
              <input
                id="backup-confirm-checkbox"
                data-testid="backup-confirm-checkbox"
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                className="mt-0.5 h-4 w-4 cursor-pointer accent-rose-400"
              />
              <span>我已知晓风险，确认用这份存档覆盖当前账号（{authPlayerId}）的养成进度</span>
            </label>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!confirmed || busy !== null}
                onClick={() => void handleImport()}
                data-testid="backup-import-submit"
                className={`inline-flex items-center justify-center gap-1.5 rounded-full border border-rose-300/50 bg-rose-500/25 px-4 py-2 text-xs font-bold text-rose-50 transition hover:bg-rose-500/40 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING}`}
              >
                {importBusy ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <DatabaseBackup size={14} aria-hidden="true" />}
                {importBusy ? '正在导入…' : '确认覆盖导入'}
              </button>
              <P5Button tone="ghost" disabled={busy !== null} onClick={() => { setPicked(null); setConfirmed(false); setImportError(null); if (inputRef.current) inputRef.current.value = ''; }}>
                取消选择
              </P5Button>
              {!confirmed ? <span className="text-[11px] text-mist-400">请先勾选上方确认项</span> : null}
            </div>
          </div>
        </P5Card>
        </div>
      ) : null}

      {lastImport ? (
        <div data-testid="backup-last-import">
          <StatusNotice tone="ok">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              存档已恢复，服务端导入完成于 {formatBackupTime(lastImport.importedAt)}。当前快照：Lv.{lastImport.playerState.player.level} · 铜钱 {formatCount(lastImport.playerState.player.copper)} · 元宝 {formatCount(lastImport.playerState.player.gold)}；写入表数量 玩家 {lastImport.counts.players} / 建筑 {lastImport.counts.buildings} / 武将 {lastImport.counts.heroes} / 装备 {lastImport.counts.equipment} / 背包 {lastImport.counts.inventory}。
            </span>
          </StatusNotice>
        </div>
      ) : null}

      <div className="rounded-2xl border border-white/10 bg-ink-950/50 px-4 py-2.5 text-[11px] leading-relaxed text-mist-300">
        存档契约由前后端共享（schemaVersion 1），服务端还会校验玩家归属、关键字段与数值范围；任何校验失败都会整单回滚，不会出现「导入一半」的残留数据。
      </div>
    </div>
  );
}

export function GmConsolePanel() {
  const [tab, setTab] = useState<Phase6Tab>('gm');
  const onClose = useUiStore.getState().closeModal;
  const refreshGmStatus = usePhase6Store((state) => state.refreshGmStatus);
  const gmStatus = usePhase6Store((state) => state.gmStatus);
  const gmEnabled = usePhase6Store((state) => state.gmEnabled);

  useEffect(() => {
    void refreshGmStatus();
  }, [refreshGmStatus]);

  const headerRight =
    gmStatus === 'loading' || gmStatus === 'idle' ? (
      <P5Chip tone="muted">GM 检测中…</P5Chip>
    ) : gmStatus === 'error' ? (
      <P5Chip tone="warn">GM 状态未知</P5Chip>
    ) : gmEnabled ? (
      <P5Chip tone="ok">GM 已开启</P5Chip>
    ) : (
      <P5Chip tone="muted">GM 未开启</P5Chip>
    );

  return (
    <div data-testid="phase6-panel" className="h-full w-full">
      <P5Shell
        title="天机阁 · 调试与存档"
        subtitle="GM 指令与存档归档均由权威服务端校验、执行，并返回最新玩家进度"
        tabs={[
          { key: 'gm', label: 'GM 调试台' },
          { key: 'backup', label: '存档导出 / 导入' },
        ]}
        activeTab={tab}
        onTab={(key) => setTab(key as Phase6Tab)}
        onClose={onClose}
        headerRight={headerRight}
      >
        {tab === 'gm' ? <GmTab /> : <BackupTab />}
      </P5Shell>
    </div>
  );
}
