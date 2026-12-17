/**
 * 音频设置纯函数（可单测）：音量 0..1、静音、持久化解析与还原。
 * 旧数据损坏或越界时按字段回退，绝不抛异常阻断首屏。
 */
import { readStorageItem, writeStorageItem } from '../net/endpoints';

export const AUDIO_STORAGE_KEY = 'jiangshen.audio.v1';

export interface AudioSettings {
  /** 背景音乐音量 0..1 */
  bgmVolume: number;
  /** 界面/战斗音效音量 0..1 */
  sfxVolume: number;
  /** 全局静音（静音时保留用户各滑杆位置） */
  muted: boolean;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = Object.freeze({
  bgmVolume: 0.55,
  sfxVolume: 0.75,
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
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ...DEFAULT_AUDIO_SETTINGS };
    const record = value as Record<string, unknown>;
    return {
      bgmVolume: clampVolume(record.bgmVolume, DEFAULT_AUDIO_SETTINGS.bgmVolume),
      sfxVolume: clampVolume(record.sfxVolume, DEFAULT_AUDIO_SETTINGS.sfxVolume),
      muted: typeof record.muted === 'boolean' ? record.muted : DEFAULT_AUDIO_SETTINGS.muted,
    };
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}

export function serializeAudioSettings(settings: AudioSettings): string {
  return JSON.stringify({ bgmVolume: settings.bgmVolume, sfxVolume: settings.sfxVolume, muted: settings.muted });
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
  return parseAudioSettings(readStorageItem(AUDIO_STORAGE_KEY));
}

export function persistAudioSettings(settings: AudioSettings): void {
  writeStorageItem(AUDIO_STORAGE_KEY, serializeAudioSettings(settings));
}
