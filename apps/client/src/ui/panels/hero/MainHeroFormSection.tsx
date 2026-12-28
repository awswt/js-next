import { useCallback, useEffect, useMemo, useState } from 'react';
import { Lock, RefreshCw, Sparkles, Star, Swords } from 'lucide-react';
import {
  DEFAULT_MAIN_HERO_ACTIVE_SKILL_ID,
  DEFAULT_MAIN_HERO_FORM_ID,
  MAIN_HERO_FORM_DEFS,
  MAIN_HERO_SKILL_DEFS,
  evaluateMainHeroProgressionUnlocks,
  isMainHeroFormBattleReady,
  isMainHeroSkillBattleReady,
  isMainHeroSkillCompatible,
  type MainHeroFormView,
  type MainHeroFormsResponse,
  type MainHeroTalentsResponse,
} from '@js/shared';
import { getProtagonistFormPortraitUrl } from '../../../assets/hero-visuals';
import { ApiClientError, mainHeroApi } from '../../../net/http';
import { useHeroGenderStore } from '../../../stores/hero-gender-store';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { FOCUS_RING } from '../../lib/styles';

const RANGE_LABELS: Record<string, string> = {
  SINGLE_FRONT: '前排单体',
  SINGLE_BACK: '后排单体',
  RANK: '横排',
  LANE: '纵列',
  ALL: '全体',
  HEAL_ALLY: '治疗',
  BUFF_ALLY: '增益',
  SELF: '自身',
};

const DAMAGE_LABELS: Record<string, string> = {
  PHYSICAL: '物伤',
  MAGICAL: '法伤',
  HEAL: '治疗',
  NONE: '辅助',
};

function formatUnlockLabel(unlock: MainHeroFormView['unlock']): string {
  if (unlock.kind === 'star-tech') {
    return unlock.requirePractice > 0
      ? `星灵科技 Lv.${unlock.level} · 修为 ${unlock.requirePractice}`
      : `星灵科技 Lv.${unlock.level}`;
  }
  return '创角 / GM 发放';
}

function buildFallbackState(
  playerLevel: number,
  currentFormId?: string,
  currentActiveSkillId?: string,
): MainHeroFormsResponse {
  const evaluation = evaluateMainHeroProgressionUnlocks();
  const ownedForms = new Set<string>(evaluation.unlockedForms.map((u) => u.formId));
  const ownedSkills = new Set<string>(evaluation.unlockedSkills.map((u) => u.skillId));
  const formId = currentFormId && ownedForms.has(currentFormId) ? currentFormId : DEFAULT_MAIN_HERO_FORM_ID;
  const activeSkillId =
    currentActiveSkillId && ownedSkills.has(currentActiveSkillId) && isMainHeroSkillCompatible(currentActiveSkillId, formId)
      ? currentActiveSkillId
      : DEFAULT_MAIN_HERO_ACTIVE_SKILL_ID;

  return {
    currentFormId: formId,
    currentActiveSkillId: activeSkillId,
    progression: {
      playerLevel,
    },
    forms: MAIN_HERO_FORM_DEFS.map((def) => {
      const normalSkill = MAIN_HERO_SKILL_DEFS.find((s) => s.id === def.normalSkillId);
      const unlock =
        def.unlock.kind === 'initial'
          ? { kind: 'initial' as const }
          : {
              kind: 'star-tech' as const,
              level: def.unlock.level,
              requirePractice: def.unlock.requirePractice,
            };
      return {
        id: def.id,
        name: def.name,
        category: def.category,
        heroClass: def.heroClass,
        summary: def.summary,
        normalSkillId: def.normalSkillId,
        normalSkillName: normalSkill?.name ?? def.normalSkillId,
        defaultGiftSkillId: def.defaultGiftSkillId,
        starDomainId: def.starDomainId,
        owned: ownedForms.has(def.id),
        unlock,
        compatibleSkillIds: MAIN_HERO_SKILL_DEFS.filter(
          (s) => s.kind === 'active' && isMainHeroSkillCompatible(s.id, def.id) && ownedSkills.has(s.id),
        ).map((s) => s.id),
      };
    }),
    skills: MAIN_HERO_SKILL_DEFS.filter((s) => s.kind === 'active').map((skill) => ({
      id: skill.id,
      name: skill.name,
      limitedArmyDomain: skill.limitedArmyDomain,
      description: skill.description,
      range: skill.battleSkill.range,
      damageType: skill.battleSkill.damageType,
      multiplier: skill.battleSkill.multiplier,
      owned: ownedSkills.has(skill.id),
    })),
  };
}

export function MainHeroFormSection() {
  const player = usePlayerStore((state) => state.snapshot?.player ?? null);
  const heroGender = useHeroGenderStore((state) => state.gender);
  const protagonistVisualId = heroGender === 'FEMALE' ? 'hero_main_female' : 'hero_main';
  const refreshState = usePlayerStore((state) => state.fetchState);
  const pushToast = useUiStore((state) => state.pushToast);

  const [data, setData] = useState<MainHeroFormsResponse>(() =>
    buildFallbackState(
      player?.level ?? 1,
      player?.mainHeroFormId,
      player?.mainHeroActiveSkillId,
    ),
  );
  const [verified, setVerified] = useState(false);
  const [loading, setLoading] = useState(false);
  const [switchingKey, setSwitchingKey] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [subTab, setSubTab] = useState<'forms' | 'talents'>('forms');
  const [talents, setTalents] = useState<MainHeroTalentsResponse | null>(null);
  const [talentsLoading, setTalentsLoading] = useState(false);
  const [selectedTalentFormId, setSelectedTalentFormId] = useState<string>(DEFAULT_MAIN_HERO_FORM_ID);
  const [upgradingFormId, setUpgradingFormId] = useState<string | null>(null);
  const [upgradingStarTech, setUpgradingStarTech] = useState(false);

  const loadForms = useCallback(async () => {
    setLoading(true);
    setVerified(false);
    setErrorText(null);
    try {
      const next = await mainHeroApi.getForms(true);
      setData(next);
      setVerified(true);
    } catch (error) {
      const msg = error instanceof ApiClientError ? error.message : '流派数据读取失败';
      setErrorText(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTalents = useCallback(async () => {
    setTalentsLoading(true);
    setErrorText(null);
    try {
      const next = await mainHeroApi.getTalents(true);
      setTalents(next);
    } catch (error) {
      const msg = error instanceof ApiClientError ? error.message : '四形态天赋读取失败';
      setErrorText(msg);
    } finally {
      setTalentsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadForms();
  }, [loadForms]);

  useEffect(() => {
    if (subTab === 'talents' && !talents && !talentsLoading) {
      void loadTalents();
    }
  }, [subTab, talents, talentsLoading, loadTalents]);

  const handleUpgradeTalent = useCallback(
    async (formId: string) => {
      if (upgradingFormId) return;
      setUpgradingFormId(formId);
      setErrorText(null);
      try {
        const res = await mainHeroApi.upgradeTalent(formId, true);
        setTalents((prev) =>
          prev
            ? {
                currencies: res.currencies,
                pages: prev.pages.map((p) => (p.formId === res.formId ? res.page : p)),
                totalBonuses: res.totalBonuses,
              }
            : prev,
        );
        setData((prev) => ({
          ...prev,
          progression: {
            ...prev.progression,
            practice: res.currencies.practice,
          },
        }));
        pushToast({
          tone: 'success',
          title: `${res.page.name} 天赋升星成功`,
          message: `当前 ${res.tier} 阶 ${res.starInTier} 星（${res.stars}/${res.page.maxStars}）`,
        });
        void refreshState({ silent: true });
      } catch (error) {
        const msg = error instanceof ApiClientError ? error.message : '升星失败，请稍后重试';
        setErrorText(msg);
        pushToast({ tone: 'error', title: '无法升星', message: msg });
      } finally {
        setUpgradingFormId(null);
      }
    },
    [pushToast, refreshState, upgradingFormId],
  );

  const handleUpgradeStarTech = useCallback(async () => {
    if (upgradingStarTech) return;
    setUpgradingStarTech(true);
    setErrorText(null);
    try {
      const res = await mainHeroApi.upgradeStarTech(true);
      const unlockedNote =
        res.newlyUnlockedFormIds.length > 0
          ? ` · 解锁形态 ${res.newlyUnlockedFormIds.join('/')}`
          : '';
      pushToast({
        tone: 'success',
        title: `星灵节点「${res.nodeName}」已点亮`,
        message: `星灵科技 Lv.${res.level} · 消耗修为 ${res.cost}${unlockedNote}`,
      });
      await loadForms();
      if (talents) void loadTalents();
      void refreshState({ silent: true });
    } catch (error) {
      const msg = error instanceof ApiClientError ? error.message : '参悟失败，请稍后重试';
      setErrorText(msg);
      pushToast({ tone: 'error', title: '无法参悟星灵', message: msg });
    } finally {
      setUpgradingStarTech(false);
    }
  }, [loadForms, loadTalents, pushToast, refreshState, talents, upgradingStarTech]);

  const activeTalentPage = useMemo(() => {
    if (!talents) return null;
    return talents.pages.find((p) => p.formId === selectedTalentFormId) ?? talents.pages[0] ?? null;
  }, [talents, selectedTalentFormId]);

  const currentForm = useMemo(
    () => data.forms.find((f) => f.id === data.currentFormId) ?? data.forms[0] ?? null,
    [data],
  );
  const currentActiveSkill = useMemo(
    () => data.skills.find((s) => s.id === data.currentActiveSkillId) ?? null,
    [data],
  );
  const currentSkillReady = Boolean(currentActiveSkill && isMainHeroSkillBattleReady(currentActiveSkill.id));
  const heroForms = useMemo(() => data.forms.filter((f) => f.category === 'hero-form'), [data]);
  const starterForms = useMemo(() => data.forms.filter((f) => f.category === 'starter'), [data]);
  const formDomainSkills = useMemo(() => {
    if (!currentForm) return [];
    return data.skills.filter((s) => isMainHeroSkillCompatible(s.id, currentForm.id));
  }, [data.skills, currentForm]);

  const handleSwitch = useCallback(
    async (payload: { formId?: string; activeSkillId?: string }, key: string) => {
      if (!verified || loading || switchingKey) return;
      setSwitchingKey(key);
      setErrorText(null);
      try {
        const res = await mainHeroApi.switchForm(payload, true);
        setData((prev) => ({
          ...prev,
          currentFormId: res.formId,
          currentActiveSkillId: res.activeSkillId,
        }));
        if (res.changed) {
          pushToast({
            tone: 'success',
            title: '已切换主角配置',
            message: `${res.normalSkillName} · ${res.activeSkillName}（免费无冷却）`,
          });
          if (talents) void loadTalents();
        }
        void refreshState({ silent: true });
      } catch (error) {
        const msg = error instanceof ApiClientError ? error.message : '切换失败，请稍后重试';
        setErrorText(msg);
        pushToast({ tone: 'error', title: '无法切换', message: msg });
      } finally {
        setSwitchingKey(null);
      }
    },
    [loadTalents, loading, pushToast, refreshState, switchingKey, talents, verified],
  );

  return (
    <div data-testid="main-hero-form-section" className="space-y-3 pb-2">
      {/* 流派与战技 / 四形态天赋 切换 */}
      <div role="tablist" aria-label="主角养成页签" className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          role="tab"
          data-testid="main-hero-subtab-forms"
          aria-selected={subTab === 'forms'}
          onClick={() => {
            setErrorText(null);
            setSubTab('forms');
          }}
          className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-[13px] font-semibold ring-1 transition-colors ${
            subTab === 'forms'
              ? 'bg-gold-300/20 text-gold-100 ring-gold-300/70'
              : 'bg-white/[0.04] text-mist-300 ring-white/10 hover:bg-white/[0.08]'
          } ${FOCUS_RING}`}
        >
          <Swords size={14} aria-hidden="true" />
          流派与战技
        </button>
        <button
          type="button"
          role="tab"
          data-testid="main-hero-subtab-talents"
          aria-selected={subTab === 'talents'}
          onClick={() => {
            setErrorText(null);
            setSubTab('talents');
          }}
          className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-[13px] font-semibold ring-1 transition-colors ${
            subTab === 'talents'
              ? 'bg-gold-300/20 text-gold-100 ring-gold-300/70'
              : 'bg-white/[0.04] text-mist-300 ring-white/10 hover:bg-white/[0.08]'
          } ${FOCUS_RING}`}
        >
          <Star size={14} aria-hidden="true" />
          四形态天赋
        </button>
      </div>

      {subTab === 'talents' ? (
        <div data-testid="main-hero-talents-panel" className="space-y-3">
          {/* 修为与神魂余额 */}
          <div className="flex items-center justify-between gap-2 rounded-xl bg-ink-950/60 px-2.5 py-2 ring-1 ring-gold-300/25">
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <span
                data-testid="main-hero-practice-balance"
                className="rounded-lg border border-gold-300/30 bg-ink-900/70 px-2 py-1 font-semibold text-gold-100"
              >
                修为：{talents?.currencies.practice ?? 0}
              </span>
              <span
                data-testid="main-hero-divine-soul-balance"
                className="rounded-lg border border-jade-300/30 bg-ink-900/70 px-2 py-1 font-semibold text-jade-200"
              >
                神魂：{talents?.currencies.divineSoul ?? 0}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void loadTalents()}
              disabled={talentsLoading || upgradingFormId !== null}
              aria-label="刷新天赋数据"
              className={`inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-mist-200 hover:bg-white/[0.12] ${FOCUS_RING}`}
            >
              <RefreshCw size={15} className={talentsLoading ? 'animate-spin' : ''} aria-hidden="true" />
            </button>
          </div>

          {errorText ? (
            <div
              role="alert"
              className="rounded-lg bg-cinnabar-500/18 px-2.5 py-2 text-[12px] text-cinnabar-200 ring-1 ring-cinnabar-400/35"
            >
              {errorText}
            </div>
          ) : null}

          {/* 四形态独立天赋页选择 */}
          <div className="grid grid-cols-2 gap-1.5">
            {(talents?.pages ?? []).map((page) => {
              const selected = activeTalentPage?.formId === page.formId;
              return (
                <button
                  key={page.formId}
                  type="button"
                  data-testid={`main-hero-talent-tab-${page.formId}`}
                  aria-pressed={selected}
                  onClick={() => setSelectedTalentFormId(page.formId)}
                  className={`flex min-h-[48px] flex-col items-start justify-center rounded-xl px-2.5 py-1.5 text-left ring-1 transition-colors ${
                    selected
                      ? 'bg-gold-300/20 text-gold-100 ring-gold-300/70'
                      : 'bg-white/[0.04] text-mist-200 ring-white/10 hover:bg-white/[0.08]'
                  } ${FOCUS_RING}`}
                >
                  <span className="flex w-full items-center justify-between gap-1 text-[13px] font-semibold">
                    <span className="truncate">{page.name}</span>
                    {!page.owned ? <Lock size={12} className="shrink-0 text-mist-400" aria-hidden="true" /> : null}
                  </span>
                  <span className="mt-0.5 text-[11px] text-mist-300">
                    {page.tier}阶{page.starInTier}星 · {page.stars}/{page.maxStars}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 当前选中形态天赋详情与升星按钮 */}
          {activeTalentPage ? (
            <div className="space-y-2.5 rounded-xl bg-ink-950/60 p-3 ring-1 ring-gold-300/25">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[14px] font-semibold text-gold-100">{activeTalentPage.name} 天赋</div>
                <span
                  data-testid="main-hero-talent-stars"
                  className="rounded-full bg-gold-300/15 px-2.5 py-0.5 text-[12px] font-semibold text-gold-200"
                >
                  {activeTalentPage.tier} 阶 {activeTalentPage.starInTier} 星
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-ink-900/90">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-gold-400 to-gold-200 transition-[width] duration-300"
                  style={{
                    width: `${Math.min(100, Math.round((activeTalentPage.stars / activeTalentPage.maxStars) * 100))}%`,
                  }}
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[12px] text-mist-200">
                <div>生命 +{(activeTalentPage.bonuses.hpPct * 100).toFixed(1)}%</div>
                <div>攻击 +{(activeTalentPage.bonuses.atkPct * 100).toFixed(1)}%</div>
                <div>防御 +{(activeTalentPage.bonuses.defPct * 100).toFixed(1)}%</div>
                <div>
                  速度 +{activeTalentPage.bonuses.spdFlat} · 暴击 +{(activeTalentPage.bonuses.critRateBonus * 100).toFixed(1)}%
                </div>
              </div>
              {((activeTalentPage.bonuses.hpFlat ?? 0) > 0 ||
                (activeTalentPage.bonuses.atkFlat ?? 0) > 0 ||
                (activeTalentPage.bonuses.defFlat ?? 0) > 0) ? (
                <div className="text-[12px] text-mist-200">
                  生命 +{activeTalentPage.bonuses.hpFlat ?? 0} · 攻击 +{activeTalentPage.bonuses.atkFlat ?? 0} · 防御 +
                  {activeTalentPage.bonuses.defFlat ?? 0}
                </div>
              ) : null}
              {((activeTalentPage.bonuses.dmgBonus ?? 0) > 0 ||
                (activeTalentPage.bonuses.dmgReduction ?? 0) > 0 ||
                (activeTalentPage.bonuses.critDamageBonus ?? 0) > 0) ? (
                <div className="text-[12px] text-mist-200">
                  伤害 +{((activeTalentPage.bonuses.dmgBonus ?? 0) * 100).toFixed(1)}% · 减伤 +
                  {((activeTalentPage.bonuses.dmgReduction ?? 0) * 100).toFixed(1)}% · 暴伤 +
                  {((activeTalentPage.bonuses.critDamageBonus ?? 0) * 100).toFixed(1)}%
                </div>
              ) : null}
              {activeTalentPage.nextCost ? (
                <div className="text-[12px] text-mist-300">
                  下一星消耗：修为 {activeTalentPage.nextCost.practice}
                  {activeTalentPage.nextCost.divineSoul > 0
                    ? ` · 神魂 ${activeTalentPage.nextCost.divineSoul}`
                    : ''}
                  {activeTalentPage.nextReqLevel != null
                    ? ` · 需主公 Lv.${activeTalentPage.nextReqLevel}`
                    : ''}
                </div>
              ) : (
                <div className="text-[12px] text-jade-300">该形态天赋已达满星（190/190）</div>
              )}
              <button
                type="button"
                data-testid="main-hero-talent-upgrade-btn"
                disabled={
                  !activeTalentPage.owned ||
                  !activeTalentPage.nextCost ||
                  upgradingFormId !== null ||
                  (activeTalentPage.nextReqLevel != null &&
                    (player?.level ?? data.progression.playerLevel ?? 1) < activeTalentPage.nextReqLevel) ||
                  (talents?.currencies.practice ?? 0) < (activeTalentPage.nextCost?.practice ?? 0) ||
                  (talents?.currencies.divineSoul ?? 0) < (activeTalentPage.nextCost?.divineSoul ?? 0)
                }
                onClick={() => void handleUpgradeTalent(activeTalentPage.formId)}
                className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-gold-300/50 bg-gold-300/20 px-3 text-[13px] font-semibold text-gold-100 transition-colors hover:bg-gold-300/30 disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING}`}
              >
                <Star size={15} aria-hidden="true" />
                {!activeTalentPage.owned
                  ? '尚未解锁该形态'
                  : !activeTalentPage.nextCost
                    ? '已满星'
                    : activeTalentPage.nextReqLevel != null &&
                        (player?.level ?? data.progression.playerLevel ?? 1) < activeTalentPage.nextReqLevel
                      ? `需主公 Lv.${activeTalentPage.nextReqLevel}`
                      : upgradingFormId === activeTalentPage.formId
                        ? '升星中...'
                        : '升星突破'}
              </button>
            </div>
          ) : null}

          {talents ? (
            <div className="space-y-1 rounded-xl bg-white/[0.04] px-3 py-2 text-[12px] text-mist-300 ring-1 ring-white/10">
              <div>
                当前生效总加成（当前形态 + 四形态共鸣）：生命 +{(talents.totalBonuses.hpPct * 100).toFixed(1)}% · 攻击 +
                {(talents.totalBonuses.atkPct * 100).toFixed(1)}% · 防御 +
                {(talents.totalBonuses.defPct * 100).toFixed(1)}% · 速度 +{talents.totalBonuses.spdFlat} · 暴击 +
                {(talents.totalBonuses.critRateBonus * 100).toFixed(1)}%
              </div>
              {((talents.totalBonuses.hpFlat ?? 0) > 0 ||
                (talents.totalBonuses.atkFlat ?? 0) > 0 ||
                (talents.totalBonuses.defFlat ?? 0) > 0) ? (
                <div>
                  生命 +{talents.totalBonuses.hpFlat ?? 0} · 攻击 +{talents.totalBonuses.atkFlat ?? 0} · 防御 +
                  {talents.totalBonuses.defFlat ?? 0}
                </div>
              ) : null}
              {((talents.totalBonuses.dmgBonus ?? 0) > 0 ||
                (talents.totalBonuses.dmgReduction ?? 0) > 0 ||
                (talents.totalBonuses.critDamageBonus ?? 0) > 0) ? (
                <div>
                  伤害 +{((talents.totalBonuses.dmgBonus ?? 0) * 100).toFixed(1)}% · 减伤 +
                  {((talents.totalBonuses.dmgReduction ?? 0) * 100).toFixed(1)}% · 暴伤 +
                  {((talents.totalBonuses.critDamageBonus ?? 0) * 100).toFixed(1)}%
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
      <>
      {/* 当前装备流派、养成进度与唯一主动战技 */}
      <div className="rounded-xl bg-ink-950/60 px-2.5 py-2 ring-1 ring-gold-300/25">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div data-testid="main-hero-progression" className="text-[12px] text-mist-300">
              主公 Lv.{data.progression.playerLevel} · {verified ? '配置已同步' : '本地预览（未同步，只读）'}
            </div>
            <div
              data-testid="main-hero-current-form"
              className="truncate font-display text-[15px] font-semibold text-gold-100"
            >
              {currentForm?.name ?? '乱世英雄'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadForms()}
            disabled={loading || switchingKey !== null}
            aria-label="刷新流派配置"
            className={`inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-mist-200 hover:bg-white/[0.12] ${FOCUS_RING}`}
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
          </button>
        </div>

        <div className="mt-1.5 flex flex-col gap-1 text-[12px]">
          <div className="flex items-center justify-between gap-2 text-mist-200">
            <span className="inline-flex items-center gap-1 text-mist-300">
              <Swords size={12} aria-hidden="true" />
              普攻
            </span>
            <span className="truncate font-semibold text-mist-100">
              {currentForm?.normalSkillName ?? '乱世普攻'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-mist-200">
            <span className="inline-flex items-center gap-1 text-gold-200/90">
              <Sparkles size={12} aria-hidden="true" />
              唯一战技
            </span>
            <span
              data-testid="main-hero-current-skill"
              className="truncate font-semibold text-gold-100"
            >
              {currentActiveSkill?.name ?? '横扫千军'}
            </span>
          </div>
          {!currentSkillReady ? (
            <div data-testid="main-hero-current-skill-pending" className="text-[12px] text-amber-200/90">
              {data.currentFormId === '1001' && currentActiveSkill?.id === '2189'
                ? '当前绝技暂未开放完整结算；默认形态继续沿用旧版兼容绝技。'
                : '当前战技暂未开放战斗结算，不会注入战斗。'}
            </div>
          ) : null}
        </div>
      </div>

      {/* 星灵科技：消耗修为逐节点参悟（原版 CSStarTechUpgrade 扣费口径） */}
      <div className="rounded-xl bg-ink-950/60 px-2.5 py-2 ring-1 ring-gold-300/25">
        <div className="flex items-center justify-between gap-2 text-[12px]">
          <span className="font-semibold text-gold-100">星灵科技</span>
          <span data-testid="main-hero-star-tech-level" className="text-mist-200">
            {verified
              ? `Lv.${data.progression.starTechLevel ?? 0} · 已参悟 ${data.progression.starTechValue ?? 0}/196`
              : '本地预览'}
          </span>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <span className="min-w-0 flex-1 truncate text-[12px] text-mist-300">
            {verified && data.progression.starTechNextName
              ? `下一节点：${data.progression.starTechNextName} · 消耗修为 ${data.progression.starTechNextRequirePractice ?? 0}`
              : verified
                ? '星灵节点已全部点亮'
                : '等待同步星灵科技进度'}
          </span>
          <button
            type="button"
            data-testid="main-hero-star-tech-btn"
            disabled={
              !verified ||
              loading ||
              switchingKey !== null ||
              upgradingStarTech ||
              !data.progression.starTechNextName ||
              (data.progression.practice ?? 0) < (data.progression.starTechNextRequirePractice ?? 0)
            }
            onClick={() => void handleUpgradeStarTech()}
            className={`inline-flex min-h-[36px] shrink-0 items-center justify-center rounded-lg border border-gold-300/50 bg-gold-300/15 px-2.5 text-[12px] font-semibold text-gold-100 transition-colors hover:bg-gold-300/25 disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING}`}
          >
            {upgradingStarTech ? '参悟中...' : '参悟星灵'}
          </button>
        </div>
      </div>

      {errorText ? (
        <div
          role="alert"
          className="rounded-lg bg-cinnabar-500/18 px-2.5 py-2 text-[12px] text-cinnabar-200 ring-1 ring-cinnabar-400/35"
        >
          {errorText}
        </div>
      ) : null}

      {/* 四大英雄形态 */}
      <div>
            <div className="mb-1.5 flex items-center justify-between text-[12px] text-mist-300">
          <span>英雄形态</span>
          <span>星灵科技 Lv.70 / 84 / 98 解锁</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {heroForms.map((form) => {
            // 未取得服务端权威响应前，本地默认值不得被标成“当前使用”。
            const active = verified && data.currentFormId === form.id;
            const locked = !form.owned;
            const normalReady = isMainHeroFormBattleReady(form.id);
            const noReadySkill = !locked && (!normalReady || form.compatibleSkillIds.length === 0);
            const portraitUrl = getProtagonistFormPortraitUrl(protagonistVisualId, form.id);
            return (
              <button
                key={form.id}
                type="button"
                data-testid={`main-hero-form-${form.id}`}
                disabled={!verified || loading || locked || noReadySkill || switchingKey !== null}
                aria-pressed={active}
                onClick={() => void handleSwitch({ formId: form.id }, `form:${form.id}`)}
                className={`flex min-h-[58px] items-center gap-2 rounded-xl px-2 py-1.5 text-left ring-1 ${
                  active
                    ? 'bg-gold-300/20 text-gold-100 ring-gold-300/70'
                    : locked
                      ? 'cursor-not-allowed bg-ink-950/45 text-mist-400 ring-white/10 opacity-75'
                      : 'bg-white/[0.05] text-mist-100 ring-white/12 hover:bg-white/[0.10]'
                } ${FOCUS_RING}`}
              >
                {portraitUrl ? (
                  <img
                    src={portraitUrl}
                    alt={form.name}
                    className="h-11 w-11 shrink-0 rounded-lg bg-ink-950/70 object-cover object-top ring-1 ring-white/15"
                  />
                ) : null}
                <span className="flex min-w-0 flex-1 flex-col justify-center">
                <span className="flex w-full items-center justify-between gap-1 text-[13px] font-semibold">
                  <span className="truncate">{form.name}</span>
                  {locked ? <Lock size={12} className="shrink-0 text-mist-400" aria-hidden="true" /> : null}
                </span>
                <span className="mt-0.5 truncate text-[12px] text-mist-300">
                  {locked
                    ? formatUnlockLabel(form.unlock)
                    : active
                      ? currentSkillReady
                        ? '当前使用'
                        : '当前战技暂未开放'
                      : !normalReady
                        ? '普攻暂未开放'
                        : noReadySkill
                        ? '暂无可用战技'
                        : form.normalSkillName}
                </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 六大流派：原版创角池，GM 调试可体验 */}
      <div>
        <div className="mb-1.5 flex items-center justify-between text-[12px] text-mist-300">
          <span>六大流派</span>
          <span>原版创角池（GM 调试可体验）</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {starterForms.map((form) => {
            const active = verified && data.currentFormId === form.id;
            const locked = !form.owned;
            const normalReady = isMainHeroFormBattleReady(form.id);
            const noReadySkill = !locked && (!normalReady || form.compatibleSkillIds.length === 0);
            return (
              <button
                key={form.id}
                type="button"
                data-testid={`main-hero-form-${form.id}`}
                disabled={!verified || loading || locked || noReadySkill || switchingKey !== null}
                aria-pressed={active}
                onClick={() => void handleSwitch({ formId: form.id }, `form:${form.id}`)}
                className={`flex min-h-[48px] flex-col items-start justify-center rounded-xl px-2.5 py-1.5 text-left ring-1 ${
                  active
                    ? 'bg-jade-400/20 text-jade-100 ring-jade-300/70'
                    : locked
                      ? 'cursor-not-allowed bg-ink-950/45 text-mist-400 ring-white/10 opacity-75'
                      : 'bg-white/[0.05] text-mist-100 ring-white/12 hover:bg-white/[0.10]'
                } ${FOCUS_RING}`}
              >
                <span className="flex w-full items-center justify-between gap-1 text-[13px] font-semibold">
                  <span className="truncate">{form.name}</span>
                  {locked ? <Lock size={12} className="shrink-0 text-mist-400" aria-hidden="true" /> : null}
                </span>
                <span className="mt-0.5 truncate text-[12px] text-mist-300">
                  {locked
                    ? formatUnlockLabel(form.unlock)
                    : active
                      ? currentSkillReady
                        ? '当前使用'
                        : '当前战技暂未开放'
                      : !normalReady
                        ? '普攻暂未开放'
                        : noReadySkill
                        ? '暂无可用战技'
                        : form.normalSkillName}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 当前形态兼容战技：通用技能可跨形态，星域战技按形态绑定，唯一主动槽 */}
      <div>
        <div className="mb-1.5 flex items-center justify-between text-[12px] text-mist-300">
          <span>{verified ? (currentForm?.name ?? '当前流派') : '默认预览'}可用战技（单选）</span>
          <span>
            {formDomainSkills.filter((s) => s.owned).length} / {formDomainSkills.length}
          </span>
        </div>
        <div className="space-y-1.5">
          {formDomainSkills.map((skill) => {
            const active = verified && data.currentActiveSkillId === skill.id;
            const locked = !skill.owned;
            return (
              <button
                key={skill.id}
                type="button"
                data-testid={`main-hero-skill-${skill.id}`}
                disabled={!verified || loading || locked || switchingKey !== null}
                aria-pressed={active}
                onClick={() => void handleSwitch({ activeSkillId: skill.id }, `skill:${skill.id}`)}
                className={`flex min-h-[48px] w-full flex-col items-start rounded-xl px-2.5 py-2 text-left ring-1 ${
                  active
                    ? 'bg-gold-300/20 text-gold-100 ring-gold-300/70'
                    : locked
                      ? 'cursor-not-allowed bg-ink-950/45 text-mist-400 ring-white/10 opacity-75'
                      : 'bg-white/[0.04] text-mist-100 ring-white/10 hover:bg-white/[0.10]'
                } ${FOCUS_RING}`}
              >
                <span className="flex w-full items-center justify-between gap-2 text-[13px] font-semibold">
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="truncate">{skill.name}</span>
                    {locked ? <Lock size={12} className="shrink-0 text-mist-400" aria-hidden="true" /> : null}
                  </span>
                  <span className="shrink-0 text-[12px] text-gold-200/90">
                    {locked && skill.limitedArmyDomain > 0
                      ? '星灵科技未达成'
                      : `${RANGE_LABELS[skill.range] ?? skill.range} · ${DAMAGE_LABELS[skill.damageType] ?? skill.damageType}`}
                  </span>
                </span>
                <span className="mt-0.5 line-clamp-1 text-[12px] text-mist-300">
                  {skill.description}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      </>
      )}
    </div>
  );
}
