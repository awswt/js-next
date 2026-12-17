import { useSyncExternalStore } from 'react';
import { Music2, Volume1, Volume2, VolumeX } from 'lucide-react';
import { audioManager } from '../../audio/AudioManager';
import { percentToVolume, volumeToPercent } from '../../audio/audio-settings';
import { FOCUS_RING } from '../lib/styles';

/** 同步读取 AudioManager 的持久化设置快照，订阅增益变化。 */
export function useAudioSettings() {
  return useSyncExternalStore(audioManager.subscribe, audioManager.getSnapshot, audioManager.getServerSnapshot);
}

/** 音量设置：BGM / 音效双滑杆 + 全局静音，HUD 与设置弹窗复用。 */
export function AudioControls({ compact = false }: { compact?: boolean }) {
  const snapshot = useAudioSettings();
  const bgmPercent = volumeToPercent(snapshot.bgmVolume);
  const sfxPercent = volumeToPercent(snapshot.sfxVolume);
  const muted = snapshot.muted;

  return (
    <section aria-label="声音设置" className={compact ? 'space-y-2' : 'space-y-3'}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-gold-200">
          {muted ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
          <span>声音</span>
        </div>
        <button
          type="button"
          onClick={() => audioManager.toggleMuted()}
          aria-pressed={muted}
          aria-label={muted ? '取消静音' : '全部静音'}
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${FOCUS_RING} ${
            muted
              ? 'border-cinnabar-400/60 bg-cinnabar-500/15 text-cinnabar-300'
              : 'border-gold-300/25 bg-ink-950/35 text-mist-200 hover:border-gold-300/55'
          }`}
        >
          {muted ? '已静音' : '静音'}
        </button>
      </div>

      <label className="block">
        <span className="flex items-center justify-between text-[11px] text-mist-200">
          <span className="inline-flex items-center gap-1"><Music2 size={12} aria-hidden="true" />背景音乐</span>
          <span className="tabular-nums text-gold-200/90">{bgmPercent}%</span>
        </span>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={bgmPercent}
          aria-label="背景音乐音量"
          onChange={(event) => audioManager.setBgmVolume(percentToVolume(event.target.valueAsNumber))}
          className="mt-1 h-1.5 w-full cursor-pointer accent-[#f3d48c] opacity-95"
        />
      </label>

      <label className="block">
        <span className="flex items-center justify-between text-[11px] text-mist-200">
          <span className="inline-flex items-center gap-1"><Volume1 size={12} aria-hidden="true" />界面与战斗音效</span>
          <span className="tabular-nums text-gold-200/90">{sfxPercent}%</span>
        </span>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={sfxPercent}
          aria-label="音效音量"
          onChange={(event) => audioManager.setSfxVolume(percentToVolume(event.target.valueAsNumber))}
          className="mt-1 h-1.5 w-full cursor-pointer accent-[#f3d48c] opacity-95"
        />
      </label>

      {muted ? (
        <p className="text-[10px] leading-snug text-mist-400">已静音，滑杆位置会保留；取消静音后恢复播放。</p>
      ) : null}
    </section>
  );
}
