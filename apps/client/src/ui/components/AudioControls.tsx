import { useSyncExternalStore } from 'react';
import { Music2, Swords, Volume1, Volume2, VolumeX } from 'lucide-react';
import { audioManager } from '../../audio/AudioManager';
import { percentToVolume, volumeToPercent } from '../../audio/audio-settings';
import { FOCUS_RING } from '../lib/styles';

/** 同步读取 AudioManager 的持久化设置快照，订阅增益变化。 */
export function useAudioSettings() {
  return useSyncExternalStore(
    audioManager.subscribe,
    audioManager.getSnapshot,
    audioManager.getServerSnapshot,
  );
}

/** 三通道音量设置：背景音乐 / 战斗音效 / 界面音效 + 全局静音，主公府邸音画页与兼容弹窗复用。 */
export function AudioControls({ compact = false }: { compact?: boolean }) {
  const snapshot = useAudioSettings();
  const bgmPercent = volumeToPercent(snapshot.bgmVolume);
  const battlePercent = volumeToPercent(snapshot.battleSfxVolume);
  const uiPercent = volumeToPercent(snapshot.uiSfxVolume);
  const muted = snapshot.muted;

  return (
    <section aria-label="声音设置" className={compact ? 'space-y-2.5' : 'space-y-3'}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[13px] font-semibold tracking-wide text-gold-200">
          {muted ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
          <span>三通道音频</span>
        </div>
        <button
          type="button"
          onClick={() => audioManager.toggleMuted()}
          aria-pressed={muted}
          aria-label={muted ? '取消静音' : '全部静音'}
          className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-[border-color,background-color,color] duration-150 ${FOCUS_RING} ${
            muted
              ? 'border-cinnabar-400/60 bg-cinnabar-500/15 text-cinnabar-300'
              : 'border-gold-300/25 bg-ink-950/35 text-mist-200 hover:border-gold-300/55'
          }`}
        >
          {muted ? '已静音' : '全局静音'}
        </button>
      </div>

      <label className="flex min-h-[44px] flex-col justify-center">
        <span className="flex items-center justify-between text-[12px] text-mist-200">
          <span className="inline-flex items-center gap-1.5">
            <Music2 size={14} aria-hidden="true" className="text-gold-300" />
            背景音乐
          </span>
          <span className="tabular-nums font-semibold text-gold-200/90">{bgmPercent}%</span>
        </span>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={bgmPercent}
          aria-label="背景音乐音量"
          onChange={(event) => audioManager.setBgmVolume(percentToVolume(event.target.valueAsNumber))}
          className="mt-1.5 h-11 w-full cursor-pointer accent-[#f3d48c] opacity-95"
        />
      </label>

      <label className="flex min-h-[44px] flex-col justify-center">
        <span className="flex items-center justify-between text-[12px] text-mist-200">
          <span className="inline-flex items-center gap-1.5">
            <Swords size={14} aria-hidden="true" className="text-cinnabar-400" />
            战斗音效
          </span>
          <span className="tabular-nums font-semibold text-gold-200/90">{battlePercent}%</span>
        </span>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={battlePercent}
          aria-label="战斗音效音量"
          onChange={(event) => audioManager.setBattleSfxVolume(percentToVolume(event.target.valueAsNumber))}
          onPointerUp={() => {
            if (!muted && snapshot.battleSfxVolume > 0) audioManager.playSfx('battle.hit');
          }}
          onKeyUp={() => {
            if (!muted && snapshot.battleSfxVolume > 0) audioManager.playSfx('battle.hit');
          }}
          className="mt-1.5 h-11 w-full cursor-pointer accent-[#f3d48c] opacity-95"
        />
      </label>

      <label className="flex min-h-[44px] flex-col justify-center">
        <span className="flex items-center justify-between text-[12px] text-mist-200">
          <span className="inline-flex items-center gap-1.5">
            <Volume1 size={14} aria-hidden="true" className="text-jade-300" />
            界面音效
          </span>
          <span className="tabular-nums font-semibold text-gold-200/90">{uiPercent}%</span>
        </span>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={uiPercent}
          aria-label="界面音效音量"
          onChange={(event) => audioManager.setUiSfxVolume(percentToVolume(event.target.valueAsNumber))}
          onPointerUp={() => {
            if (!muted && snapshot.uiSfxVolume > 0) audioManager.playSfx('ui.click');
          }}
          onKeyUp={() => {
            if (!muted && snapshot.uiSfxVolume > 0) audioManager.playSfx('ui.click');
          }}
          className="mt-1.5 h-11 w-full cursor-pointer accent-[#f3d48c] opacity-95"
        />
      </label>

      {muted ? (
        <p className="text-[12px] leading-snug text-mist-400">
          已全局静音，各通道滑杆位置已保留；取消静音后立即恢复。
        </p>
      ) : null}

      <div className="pt-1">
        <div className="mb-1.5 flex items-center justify-between text-[12px] text-mist-200">
          <span className="inline-flex items-center gap-1.5">
            <Music2 size={14} aria-hidden="true" className="text-gold-300" />
            配乐风格
          </span>
          <span className="text-[11px] text-mist-400">
            {snapshot.classicBgmTrack === 'capital'
              ? '主城怀旧'
              : snapshot.classicBgmTrack === 'campaign'
                ? '征战怀旧'
                : '现代配乐'}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="配乐风格切换">
          {(
            [
              { key: 'modern', label: '现代配乐', active: snapshot.classicBgmTrack === null },
              { key: 'capital', label: '主城怀旧', active: snapshot.classicBgmTrack === 'capital' },
              { key: 'campaign', label: '征战怀旧', active: snapshot.classicBgmTrack === 'campaign' },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={item.active}
              onClick={() => {
                if (item.key === 'modern') {
                  audioManager.resumeSceneBgm();
                } else {
                  audioManager.playClassicBgm(item.key);
                }
              }}
              className={`inline-flex min-h-[44px] items-center justify-center rounded-lg border px-2 text-[12px] font-semibold transition-[border-color,background-color,color] duration-150 ${FOCUS_RING} ${
                item.active
                  ? 'border-gold-300/70 bg-gold-500/20 text-gold-100'
                  : 'border-gold-300/20 bg-ink-950/35 text-mist-300 hover:border-gold-300/45'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
