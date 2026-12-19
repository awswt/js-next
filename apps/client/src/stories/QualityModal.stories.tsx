import preview from '../../.storybook/preview';
import { QualityModal } from '../ui/panels/QualityModal';
import { seedUi } from './helpers/seed';
import { ModalFrame } from './helpers/StoryFrames';

const meta = preview.meta({
  title: '弹窗与面板/音画设置 QualityModal',
  component: QualityModal,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '完整音画设置弹窗内容：`ModalHeader` + `AudioControls` + 三档 `QualityOptionList` + 「完成」按钮。直接读写 `ui-store`：选择档位会调用 `setQuality`、弹出「画质已切换」提示并关闭弹窗；故事可真实点击档位与滑杆。',
      },
    },
  },
  beforeEach: () => seedUi({ quality: 'ultra', wsStatus: 'connected' }),
  render: () => (
    <ModalFrame>
      <QualityModal />
    </ModalFrame>
  ),
});

export const Ultra = meta.story({ name: '当前：极致' });

export const Balanced = meta.story({
  name: '当前：流畅',
  beforeEach: () => seedUi({ quality: 'balanced', wsStatus: 'connected' }),
});

export const Saver = meta.story({
  name: '当前：省电',
  beforeEach: () => seedUi({ quality: 'saver', wsStatus: 'connected' }),
});
