import preview from '../../.storybook/preview';
import { BottomNavBar } from '../ui/hud/BottomNavBar';
import { seedUi } from './helpers/seed';
import { SkyStage } from './helpers/StoryFrames';

const meta = preview.meta({
  title: '主城 HUD/底部导航 BottomNavBar',
  component: BottomNavBar,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '主城底部五格导航：仙城 / 武将 / 征战（鎏金主按钮）/ 灵囊 / 玩法。当前激活项由 `ui-store.modalStack` 推导，选中态带鎏金菱形指示与 `aria-current="page"`。点击会调用 `openModal()` 或 `pushToast()`（故事中不渲染 ModalHost，因此只更新 store）。',
      },
    },
  },
  render: (args) => (
    <SkyStage>
      <div className="absolute inset-0 z-20 flex items-end justify-center p-1.5 sm:p-2.5">
        <BottomNavBar {...args} />
      </div>
    </SkyStage>
  ),
});

export const CapitalActive = meta.story({
  name: '仙城（默认选中）',
  beforeEach: () => seedUi({ modalStack: [] }),
});

export const HeroesActive = meta.story({
  name: '武将面板打开',
  beforeEach: () => seedUi({ modalStack: [{ id: 'story-hero-stage', type: 'hero-stage' }] }),
});

export const CampaignActive = meta.story({
  name: '征战面板打开',
  beforeEach: () => seedUi({ modalStack: [{ id: 'story-campaign', type: 'campaign' }] }),
});

export const EquipmentActive = meta.story({
  name: '灵囊面板打开',
  beforeEach: () => seedUi({ modalStack: [{ id: 'story-equipment', type: 'equipment' }] }),
});

export const MoreActive = meta.story({
  name: '玩法面板打开',
  beforeEach: () => seedUi({ modalStack: [{ id: 'story-more', type: 'more' }] }),
});

export const PhoneLandscape = meta.story({
  name: '手机横屏 844×390',
  globals: { viewport: { value: 'gamePhoneLandscape', isRotated: false } },
  beforeEach: () => seedUi({ modalStack: [] }),
});
