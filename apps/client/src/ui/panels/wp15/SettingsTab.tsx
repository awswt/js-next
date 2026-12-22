import { useEffect, useState } from 'react';
import { Image, RefreshCw, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import {
  DUEL_PERMISSIONS,
  DUEL_PERMISSION_DESCRIPTIONS,
  DUEL_PERMISSION_LABELS,
  type DuelPermission,
  type DuelPermissionResponse,
  type IconsResponse,
} from '@js/shared';
import { wp15SocialApi } from '../../../net/wp15-social-api';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { errorMessage, Wp15Card, Wp15StatusPill } from './Wp15Shared';

const FALLBACK_ICONS = [
  { id: '2000', icon: 2000, name: '英雄', desc: '默认女性英雄头像', owned: true, active: false },
  { id: '2002', icon: 2002, name: '英雄', desc: '默认男性英雄头像', owned: true, active: true },
];

const ICON_BADGE: Record<string, string> = {
  '2000': '女',
  '2002': '男',
};

export function SettingsTab() {
  const [permission, setPermission] = useState<DuelPermissionResponse | null>(null);
  const [icons, setIcons] = useState<IconsResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    try {
      const [perm, iconData] = await Promise.all([
        wp15SocialApi.duelPermission(),
        wp15SocialApi.icons(),
      ]);
      setPermission(perm);
      setIcons(iconData);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const choosePermission = async (next: DuelPermission) => {
    if (busy || permission?.permission === next) return;
    setBusy(`perm:${next}`);
    try {
      const response = await wp15SocialApi.setDuelPermission(next);
      setPermission(response);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: `切磋权限已切换为「${DUEL_PERMISSION_LABELS[next]}」`,
      });
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(null);
    }
  };

  const chooseIcon = async (iconId: string) => {
    if (busy || icons?.currentIconId === iconId) return;
    setBusy(`icon:${iconId}`);
    try {
      const response = await wp15SocialApi.setIcon(iconId);
      setIcons(response);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: '头像已切换',
        message: `当前头像 #${response.currentIconId}`,
      });
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(null);
    }
  };

  const currentPermission = permission?.permission ?? 'EVERYONE';
  const iconList = icons?.icons ?? FALLBACK_ICONS;

  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto p-3" data-testid="wp15-settings-tab">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        <Wp15Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SlidersHorizontal size={18} className="text-gold-200" aria-hidden="true" />
              <div>
                <h3 className="font-display text-[17px] font-semibold text-gold-100">切磋权限设置 · OptionUI</h3>
                <p className="mt-0.5 text-[12px] text-mist-300">
                  服务端持久化 `simple_duel_permission`；屏蔽名单优先于权限。
                </p>
              </div>
            </div>
            <SealButton
              variant="ghost"
              onClick={() => void refresh()}
              disabled={busy !== null}
              className="px-3"
            >
              <RefreshCw size={15} aria-hidden="true" />
              刷新
            </SealButton>
          </div>

          {error ? (
            <p
              role="alert"
              className="mt-2 rounded-xl border border-cinnabar-400/35 bg-cinnabar-500/12 px-3 py-2 text-[12px] text-cinnabar-100"
            >
              {error}
            </p>
          ) : null}

          <div className="mt-3 grid grid-cols-1 gap-2" role="radiogroup" aria-label="切磋权限选项">
            {DUEL_PERMISSIONS.map((value) => {
              const active = currentPermission === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-testid={`wp15-permission-${value}`}
                  onClick={() => void choosePermission(value)}
                  disabled={busy !== null}
                  className={`flex min-h-[64px] items-center gap-3 rounded-xl border px-3 py-2 text-left transition-[border-color,background-color] duration-150 disabled:opacity-60 ${
                    active
                      ? 'border-gold-300/70 bg-gold-300/16'
                      : 'border-white/10 bg-white/[0.03] hover:border-gold-300/35'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${
                      active
                        ? 'border-gold-200 bg-gold-300/20 text-gold-100'
                        : 'border-mist-500/40 text-mist-400'
                    }`}
                  >
                    {active ? '✓' : '○'}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-semibold text-mist-100">
                      {DUEL_PERMISSION_LABELS[value]}
                    </span>
                    <span className="mt-0.5 block text-[12px] leading-snug text-mist-300">
                      {DUEL_PERMISSION_DESCRIPTIONS[value]}
                    </span>
                  </span>
                  {active ? <Wp15StatusPill tone="good">当前</Wp15StatusPill> : null}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[12px] text-mist-400">
            当前服务端档案更新时间：{permission ? new Date(permission.updatedAt).toLocaleString('zh-CN') : '读取中…'}
          </p>
        </Wp15Card>

        <Wp15Card>
          <div className="flex items-center gap-2">
            <Image size={18} className="text-gold-200" aria-hidden="true" />
            <div>
              <h3 className="font-display text-[17px] font-semibold text-gold-100">头像切换 · IconUI</h3>
              <p className="mt-0.5 text-[12px] text-mist-300">
                模板来自 `icon_templates`；服务端执行模板存在与拥有校验。
              </p>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {iconList.map((icon) => {
              const active = (icons?.currentIconId ?? '2002') === icon.id;
              return (
                <button
                  key={icon.id}
                  type="button"
                  data-testid={`wp15-icon-${icon.id}`}
                  onClick={() => void chooseIcon(icon.id)}
                  disabled={busy !== null || !icon.owned}
                  aria-pressed={active}
                  className={`relative flex min-h-[112px] flex-col items-center justify-center gap-2 rounded-2xl border px-3 py-3 text-center transition-[border-color,background-color,opacity] duration-150 disabled:opacity-55 ${
                    active
                      ? 'border-gold-300/75 bg-gold-300/16'
                      : 'border-white/10 bg-white/[0.03] hover:border-gold-300/35'
                  }`}
                >
                  <span className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-full border border-gold-300/45 bg-[radial-gradient(circle_at_35%_25%,rgba(242,213,143,0.34),rgba(10,18,36,0.9))] font-display text-[18px] font-semibold text-gold-100">
                    <img
                      src={`/assets/ui/icons/icon_${icon.icon}.webp`}
                      alt={`${icon.name}头像 ${ICON_BADGE[icon.id] ?? ''}`.trim()}
                      loading="lazy"
                      className="h-12 w-12 object-contain"
                      data-testid={`wp15-icon-art-${icon.id}`}
                    />
                  </span>
                  <span className="text-[14px] font-semibold text-mist-100">{icon.name}</span>
                  <span className="text-[12px] leading-snug text-mist-300">{icon.desc}</span>
                  <span className="absolute right-2 top-2">
                    <Wp15StatusPill tone={active ? 'good' : icon.owned ? 'neutral' : 'bad'}>
                      {active ? '使用中' : icon.owned ? '已拥有' : '未拥有'}
                    </Wp15StatusPill>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-gold-300/18 bg-ink-900/45 px-3 py-2 text-[12px] leading-snug text-mist-300">
            <ShieldCheck size={16} className="mt-0.5 shrink-0 text-jade-300" aria-hidden="true" />
            <span>
              当前头像：<b className="text-gold-100">#{icons?.currentIconId ?? '2002'}</b>。
              仅可切换到已拥有模板；伪造不存在的 iconId 会被服务端拒绝。
            </span>
          </div>
        </Wp15Card>
      </div>
    </div>
  );
}
