import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  AUDIO_STORAGE_KEY,
  DEFAULT_AUDIO_SETTINGS,
  clampVolume,
  parseAudioSettings,
  percentToVolume,
  serializeAudioSettings,
  volumeToPercent,
} from '../audio/audio-settings';
import { audioManager } from '../audio/AudioManager';
import { BGM_CATALOG, SFX_CATALOG, soundForFrame, soundForToast } from '../audio/cues';
import type { DirectorFrame } from '../scenes/battle/battle-director';

function frameOf(actionType: string, events: Array<Record<string, unknown>>): DirectorFrame {
  return {
    cursor: 1,
    actionIndex: 0,
    round: 1,
    action: { actionType, events },
    flat: null,
    caption: null,
    vitals: {},
    isUltimate: actionType === 'ULTIMATE_SKILL',
    isTerminal: false,
  } as unknown as DirectorFrame;
}

describe('audio-settings 纯函数', () => {
  it('越界/非法数据按字段回退且不抛异常', () => {
    expect(parseAudioSettings(null)).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(parseAudioSettings('{坏 json')).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(parseAudioSettings('[1,2,3]')).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(parseAudioSettings('{"bgmVolume":2.5,"sfxVolume":-1,"muted":"yes"}')).toEqual({
      bgmVolume: 1,
      sfxVolume: 0,
      muted: false,
    });
    expect(clampVolume(NaN, 0.4)).toBe(0.4);
    expect(clampVolume('0.3', 0.4)).toBe(0.4);
    expect(parseAudioSettings(serializeAudioSettings({ bgmVolume: 0.2, sfxVolume: 0.8, muted: true }))).toEqual({
      bgmVolume: 0.2,
      sfxVolume: 0.8,
      muted: true,
    });
  });

  it('百分比与增益互转保持边界', () => {
    expect(percentToVolume(0)).toBe(0);
    expect(percentToVolume(55)).toBeCloseTo(0.55);
    expect(percentToVolume(150)).toBe(1);
    expect(percentToVolume(NaN)).toBe(0);
    expect(volumeToPercent(0.755)).toBe(76);
    expect(volumeToPercent(2)).toBe(100);
  });
});

describe('cues 目录与事件映射', () => {
  it('所有目录条目指向 public/assets 下真实存在的文件', () => {
    const assetRoot = resolve(process.cwd(), 'public', 'assets');
    for (const relative of [...Object.values(BGM_CATALOG), ...Object.values(SFX_CATALOG)]) {
      expect(existsSync(resolve(assetRoot, relative)), relative).toBe(true);
    }
  });

  it('按权威帧事件优先级选择音效', () => {
    expect(soundForFrame(null)).toBeNull();
    expect(soundForFrame({ action: null } as unknown as DirectorFrame)).toBeNull();
    expect(soundForFrame(frameOf('NORMAL_ATTACK', []))).toBeNull();
    expect(soundForFrame(frameOf('ULTIMATE_SKILL', [{ kind: 'DAMAGE', critical: true }]))).toBe('battle.ultimate');
    expect(soundForFrame(frameOf('STUN_SKIP', []))).toBe('battle.heal');
    expect(soundForFrame(frameOf('NORMAL_ATTACK', [{ kind: 'DAMAGE', critical: false }, { kind: 'DODGE' }]))).toBe('battle.dodge');
    expect(soundForFrame(frameOf('NORMAL_ATTACK', [{ kind: 'DAMAGE', critical: true }]))).toBe('battle.crit');
    expect(soundForFrame(frameOf('NORMAL_ATTACK', [{ kind: 'DAMAGE', critical: false }]))).toBe('battle.hit');
    expect(soundForFrame(frameOf('NORMAL_ATTACK', [{ kind: 'HOT' }]))).toBe('battle.heal');
    expect(soundForFrame(frameOf('NORMAL_ATTACK', [{ kind: 'BUFF_APPLIED' }]))).toBe('battle.buff');
    expect(soundForToast('error')).toBe('ui.error');
    expect(soundForToast('reward')).toBe('ui.success');
    expect(soundForToast('success')).toBe('ui.success');
    expect(soundForToast('info')).toBe('ui.notify');
  });
});

describe('AudioManager 增益设置与持久化', () => {
  const memory = new Map<string, string>();
  const originalWindow = (globalThis as { window?: unknown }).window;

  beforeAll(() => {
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => memory.get(key) ?? null,
        setItem: (key: string, value: string) => void memory.set(key, value),
        removeItem: (key: string) => void memory.delete(key),
      },
    };
  });

  afterAll(() => {
    audioManager.dispose();
    (globalThis as { window?: unknown }).window = originalWindow;
  });

  it('调节音量实时更新快照并写入本地存储，静音不覆盖滑杆值', () => {
    audioManager.setBgmVolume(0.3);
    audioManager.setSfxVolume(2);
    expect(audioManager.getSnapshot()).toMatchObject({ bgmVolume: 0.3, sfxVolume: 1, muted: false });
    expect(JSON.parse(memory.get(AUDIO_STORAGE_KEY) ?? '{}')).toMatchObject({ bgmVolume: 0.3, sfxVolume: 1, muted: false });

    audioManager.setBgmVolume(Number.NaN);
    expect(audioManager.getSnapshot().bgmVolume).toBe(0.3);

    audioManager.toggleMuted();
    expect(audioManager.getSnapshot()).toMatchObject({ muted: true, bgmVolume: 0.3, sfxVolume: 1 });
    audioManager.toggleMuted();
    expect(audioManager.getSnapshot().muted).toBe(false);

    let notifications = 0;
    const unsubscribe = audioManager.subscribe(() => { notifications += 1; });
    audioManager.setSfxVolume(0.5);
    unsubscribe();
    expect(notifications).toBe(1);
    expect(audioManager.getSnapshot().sfxVolume).toBe(0.5);
  });
});
