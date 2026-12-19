import { useState } from 'react';
import { fn } from 'storybook/test';
import preview from '../../.storybook/preview';
import {
  AffixChips,
  HeroAvatar,
  P5Button,
  P5Card,
  P5Chip,
  P5Empty,
  P5Loading,
  P5Shell,
} from '../ui/phase5/kit';

const TABS = [
  { key: 'heroes', label: '武将', badge: 12 },
  { key: 'skills', label: '技能' },
  { key: 'equipment', label: '灵囊', badge: 3 },
] as const;

function ShellDemo() {
  const [activeTab, setActiveTab] = useState<string>('heroes');
  return (
    <div className="flex h-screen min-h-[560px] w-full items-center justify-center p-4">
      <div className="h-[560px] w-full max-w-[760px] overflow-hidden rounded-2xl border border-gold-300/35 bg-[#0b1424] shadow-2xl">
        <P5Shell
          title="武将图鉴"
          subtitle="云海群英 · 共 395 位可收录"
          tabs={TABS}
          activeTab={activeTab}
          onTab={setActiveTab}
          onClose={() => undefined}
          headerRight={<P5Button tone="gold">一键培养</P5Button>}
        >
          {activeTab === 'heroes' ? (
            <div className="space-y-3">
              <P5Card>
                <div className="flex items-center gap-3">
                  <HeroAvatar templateId="hero_guanyu" star={12} size="lg" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-base font-black text-gold-100">关羽</span>
                      <P5Chip tone="ok">已上阵</P5Chip>
                      <P5Chip tone="warn">核心输出</P5Chip>
                    </div>
                    <AffixChips
                      affixes={[
                        { stat: 'ATK', value: 18 },
                        { stat: 'CRIT_RATE', value: 12 },
                        { stat: 'DAMAGE_BONUS', value: 9 },
                      ]}
                    />
                  </div>
                </div>
              </P5Card>
              <P5Card>
                <div className="flex items-center gap-3">
                  <HeroAvatar templateId="hero_zhugeliang" star={6} size="md" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-base font-black text-gold-100">诸葛亮</span>
                      <P5Chip tone="muted">待培养</P5Chip>
                    </div>
                    <AffixChips
                      affixes={[
                        { stat: 'HEAL_BONUS', value: 15 },
                        { stat: 'ALL_HP_PCT', value: 8 },
                      ]}
                    />
                  </div>
                </div>
              </P5Card>
            </div>
          ) : null}
          {activeTab === 'skills' ? <P5Empty>该武将尚未觉醒专属技能，升星至 6 星后解锁。</P5Empty> : null}
          {activeTab === 'equipment' ? (
            <div className="space-y-3">
              <P5Card>
                <p className="text-sm font-bold text-gold-100">青龙偃月刀</p>
                <AffixChips affixes={[{ stat: 'ATK', value: 320 }, { stat: 'CRIT_DAMAGE', value: 24 }]} />
              </P5Card>
              <P5Empty>灵囊中还有 2 件装备等待鉴定。</P5Empty>
            </div>
          ) : null}
        </P5Shell>
      </div>
    </div>
  );
}

const meta = preview.meta({
  title: '基础组件/Phase5 组件套件',
  component: P5Button,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Phase 5 新国潮面板通用套件（`ui/phase5/kit.tsx`）：`P5Button` / `P5Chip` / `P5Card` / `P5Shell` / `HeroAvatar` / `AffixChips` / `P5Loading` / `P5Empty`。以下故事分别展示按钮矩阵、标签与词条、立绘头像、外壳与卡片、加载与空态。',
      },
    },
  },
  args: {
    children: '确认升星',
    tone: 'gold',
    disabled: false,
    busy: false,
    onClick: fn(),
  },
  argTypes: {
    children: { control: 'text', description: '按钮文案' },
    tone: { control: 'inline-radio', options: ['normal', 'gold', 'danger', 'ghost'], description: '视觉语气' },
    disabled: { control: 'boolean', description: '禁用' },
    busy: { control: 'boolean', description: '请求进行中（显示加载态并禁用）' },
    onClick: { description: '点击回调' },
  },
  render: (args) => (
    <div className="flex h-screen min-h-[340px] w-full items-center justify-center p-6">
      <div className="space-y-5 rounded-2xl border border-gold-300/25 bg-[#0f1a30]/94 p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <P5Button {...args} />
          <span className="text-xs text-mist-500">← 由右侧 Controls 实时驱动</span>
        </div>
        <div className="h-px bg-gradient-to-r from-transparent via-gold-300/35 to-transparent" />
        <div className="flex flex-wrap items-center gap-2">
          <P5Button tone="normal">普通操作</P5Button>
          <P5Button tone="gold">鎏金主操作</P5Button>
          <P5Button tone="danger">危险操作</P5Button>
          <P5Button tone="ghost">幽灵按钮</P5Button>
          <P5Button disabled>已禁用</P5Button>
          <P5Button busy>提交中…</P5Button>
        </div>
      </div>
    </div>
  ),
});

export const Buttons = meta.story({ name: '按钮：四种语气与状态矩阵' });

export const ButtonBusy = meta.story({
  name: '按钮：请求中（busy）',
  args: { children: '正在突破境界…', busy: true },
});

export const ButtonDanger = meta.story({
  name: '按钮：危险操作（danger）',
  args: { children: '解散阵容', tone: 'danger' },
});

export const ChipsAndAffixes = meta.story({
  name: '标签与词条',
  render: () => (
    <div className="flex h-screen min-h-[340px] w-full items-center justify-center p-6">
      <div className="w-full max-w-[560px] space-y-5 rounded-2xl border border-gold-300/25 bg-[#0f1a30]/94 p-6 shadow-2xl">
        <div>
          <p className="mb-2 text-[11px] font-semibold tracking-wider text-gold-200/85">P5Chip · 四种语气</p>
          <div className="flex flex-wrap items-center gap-2">
            <P5Chip>普通</P5Chip>
            <P5Chip tone="warn">警告 / 待办</P5Chip>
            <P5Chip tone="ok">完成 / 已上阵</P5Chip>
            <P5Chip tone="muted">弱化 / 未解锁</P5Chip>
          </div>
        </div>
        <div>
          <p className="mb-2 text-[11px] font-semibold tracking-wider text-gold-200/85">AffixChips · 装备词条</p>
          <AffixChips
            affixes={[
              { stat: 'HP', value: 860 },
              { stat: 'ATK', value: 120 },
              { stat: 'DEF', value: 64 },
              { stat: 'CRIT_RATE', value: 8.5 },
              { stat: 'DODGE_RATE', value: 4 },
              { stat: 'DAMAGE_REDUCTION', value: 6 },
              { stat: 'UNKNOWN_STAT', value: 1 },
            ]}
          />
        </div>
        <div>
          <p className="mb-2 text-[11px] font-semibold tracking-wider text-gold-200/85">AffixChips · 空词条</p>
          <AffixChips affixes={[]} />
        </div>
      </div>
    </div>
  ),
});

export const Avatars = meta.story({
  name: 'HeroAvatar · 尺寸与星级觉醒',
  render: () => (
    <div className="flex h-screen min-h-[420px] w-full items-center justify-center p-6">
      <div className="w-full max-w-[760px] space-y-6 rounded-2xl border border-gold-300/25 bg-[#0f1a30]/94 p-6 shadow-2xl">
        <div>
          <p className="mb-3 text-[11px] font-semibold tracking-wider text-gold-200/85">尺寸：sm / md / lg</p>
          <div className="flex flex-wrap items-end gap-5">
            {[
              { id: 'hero_main', name: '云策', size: 'sm' as const, star: 1 },
              { id: 'hero_main', name: '云策', size: 'md' as const, star: 6 },
              { id: 'hero_main', name: '云策', size: 'lg' as const, star: 12 },
            ].map((item) => (
              <div key={`${item.size}-${item.star}`} className="flex flex-col items-center gap-1.5">
                <HeroAvatar templateId={item.id} star={item.star} size={item.size} />
                <span className="text-[11px] text-mist-300">
                  {item.name} · {item.size} · {item.star} 星
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="h-px bg-gradient-to-r from-transparent via-gold-300/35 to-transparent" />
        <div>
          <p className="mb-3 text-[11px] font-semibold tracking-wider text-gold-200/85">不同阵营武将（立绘 / 头像 / 兜底）</p>
          <div className="flex flex-wrap items-end gap-4">
            {[
              { id: 'hero_guanyu', name: '关羽 · 蜀', star: 12 },
              { id: 'hero_caocao', name: '曹操 · 魏', star: 10 },
              { id: 'hero_zhouyu', name: '周瑜 · 吴', star: 8 },
              { id: 'hero_lvbu', name: '吕布 · 群', star: 15 },
              { id: 'hero_diaochan', name: '貂蝉 · 群', star: 6 },
              { id: 'hero_not_exist', name: '未收录武将（兜底）', star: 1 },
            ].map((item) => (
              <div key={item.id} className="flex w-[96px] flex-col items-center gap-1.5 text-center">
                <HeroAvatar templateId={item.id} star={item.star} size="md" />
                <span className="text-[11px] leading-tight text-mist-300">{item.name}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  ),
});

export const ShellAndCards = meta.story({
  name: 'P5Shell + P5Card · 可切换标签页',
  render: () => <ShellDemo />,
});

export const FeedbackStates = meta.story({
  name: 'P5Loading 与 P5Empty',
  render: () => (
    <div className="flex h-screen min-h-[380px] w-full items-center justify-center p-6">
      <div className="grid w-full max-w-[760px] gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-gold-300/25 bg-[#0f1a30]/94 p-6 shadow-2xl">
          <p className="mb-4 text-[11px] font-semibold tracking-wider text-gold-200/85">P5Loading</p>
          <P5Loading label="读取灵脉数据…" />
        </div>
        <div className="rounded-2xl border border-gold-300/25 bg-[#0f1a30]/94 p-6 shadow-2xl">
          <p className="mb-4 text-[11px] font-semibold tracking-wider text-gold-200/85">P5Empty</p>
          <P5Empty>暂未收录任何武将，快去「招募」结缘群英吧。</P5Empty>
        </div>
      </div>
    </div>
  ),
});
