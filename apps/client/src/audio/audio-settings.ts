/**
 * 音频设置纯函数（可单测）：三通道音量 0..1（背景音乐 / 战斗音效 / 界面音效）、静音、持久化解析与 v1→v2 无损迁移。
 * 旧数据损坏或越界时按字段回退，绝不抛异常阻断首屏。
 */
import { readStorageItem, writeStorageItem } from '../net/endpoints';

export const AUDIO_STORAGE_KEY = 'jiangshen.audio.v2';
export const LEGACY_AUDIO_STORAGE_KEY = 'jiangshen.audio.v1';

export interface AudioSettings {
  /** 背景音乐 + 过场 stinger 音量 0..1 */
  bgmVolume: number;
  /** 战斗音效音量 0..1 */
  battleSfxVolume: number;
  /** 界面音效音量 0..1 */
  uiSfxVolume: number;
  /** 全局静音（静音时保留用户各滑杆位置） */
  muted: boolean;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = Object.freeze({
  bgmVolume: 0.55,
  battleSfxVolume: 0.75,
  uiSfxVolume: 0.75,
  muted: false,
});

export function clampVolume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

export function parseAudioSettings(raw: string | null | undefined): AudioSettings {
  if (!raw) return { ...DEFAULT_AUDIO_SETTINGS };
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return { ...DEFAULT_AUDIO_SETTINGS };
    }
    const record = value as Record<string, unknown>;
    const legacySfx =
      record.sfxVolume !== undefined
        ? clampVolume(record.sfxVolume, DEFAULT_AUDIO_SETTINGS.battleSfxVolume)
        : undefined;
    return {
      bgmVolume: clampVolume(record.bgmVolume, DEFAULT_AUDIO_SETTINGS.bgmVolume),
      battleSfxVolume: clampVolume(
        record.battleSfxVolume,
        legacySfx ?? DEFAULT_AUDIO_SETTINGS.battleSfxVolume,
      ),
      uiSfxVolume: clampVolume(
        record.uiSfxVolume,
        legacySfx ?? DEFAULT_AUDIO_SETTINGS.uiSfxVolume,
      ),
      muted: typeof record.muted === 'boolean' ? record.muted : DEFAULT_AUDIO_SETTINGS.muted,
    };
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}

export function serializeAudioSettings(settings: AudioSettings): string {
  return JSON.stringify({
    bgmVolume: settings.bgmVolume,
    battleSfxVolume: settings.battleSfxVolume,
    uiSfxVolume: settings.uiSfxVolume,
    muted: settings.muted,
  });
}

/** 把滑杆的 0..100 整数百分比转为 0..1 增益。 */
export function percentToVolume(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  return clampVolume(percent / 100, 0);
}

export function volumeToPercent(volume: number): number {
  return Math.round(clampVolume(volume, 0) * 100);
}

export function loadAudioSettings(): AudioSettings {
  const v2Raw = readStorageItem(AUDIO_STORAGE_KEY);
  if (v2Raw !== null) {
    return parseAudioSettings(v2Raw);
  }
  const v1Raw = readStorageItem(LEGACY_AUDIO_STORAGE_KEY);
  if (v1Raw !== null) {
    const migrated = parseAudioSettings(v1Raw);
    persistAudioSettings(migrated);
    return migrated;
  }
  return { ...DEFAULT_AUDIO_SETTINGS };
}

export function persistAudioSettings(settings: AudioSettings): void {
  writeStorageItem(AUDIO_STORAGE_KEY, serializeAudioSettings(settings));
}
