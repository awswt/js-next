import preview from '../../.storybook/preview';
import { HeroStagePanel } from '../ui/panels/HeroStagePanel';
import { midGamePlayerState } from './fixtures/player';
import { seedPlayer, seedUi } from './helpers/seed';

const meta = preview.meta({
  title: '主城 HUD/Batch 2 武将殿合一',
  component: HeroStagePanel,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Batch 2B 沉浸武将殿：顶部头像胶片带、左侧无框文字页签、中央 3D/2D/Live2D 舞台、右侧数值列与唯一主按钮；全量图鉴和四维筛选收进左侧 FloatingDrawer。',
      },
    },
  },
  args: {
    initialTemplateId: 'hero_gen_1208',
    initialMode: 'portrait2d' as const,
    initialCollectionOpen: false,
  },
  render: (args) => (
    <div className="h-[100dvh] w-full overflow-hidden">
      <HeroStagePanel {...args} />
    </div>
  ),
});

export const Stage = meta.story({
  name: '全屏武将舞台',
  beforeEach: () => {
    seedPlayer(midGamePlayerState);
    seedUi();
  },
});

export const CollectionDrawer = meta.story({
  name: '全量图鉴与筛选抽屉',
  args: { initialCollectionOpen: true },
  beforeEach: () => {
    seedPlayer(midGamePlayerState);
    seedUi();
  },
});

export const PhoneLandscape = meta.story({
  name: '手机横屏 844×390',
  globals: { viewport: { value: 'gamePhoneLandscape', isRotated: false } },
  beforeEach: () => {
    seedPlayer(midGamePlayerState);
    seedUi();
  },
});
