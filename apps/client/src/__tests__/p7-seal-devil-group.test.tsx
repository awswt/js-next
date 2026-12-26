import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { SealDevilBossView } from '@js/shared';
import {
  SealDevilGroupPanel,
  buildSealBossOptions,
  buildSealWaveOptions,
} from '../ui/panels/p7/seal-devil-group-panel';
import { PveTowersPanel } from '../ui/panels/p7/PveTowersPanel';

const PANELS_DIR = path.resolve(__dirname, '../ui/panels/p7');
const NET_DIR = path.resolve(__dirname, '../net');

/** 最小可渲染首领夹具（仅覆盖组队面板实际读取的字段）。 */
function fixtureBosses(): SealDevilBossView[] {
  return [
    {
      id: 'seal_boss_1',
      name: '封魔 · 青州黄巾',
      title: '36 封魔 · 第一阶',
      bossHeroId: 'hero_cao_2',
      bossName: '张角',
      unlockLevel: 25,
      unlocked: true,
      waves: [
        { waveIndex: 1, difficulty: 'NORMAL', name: '第 1 波 · 普通', recommendedPower: 2000, staminaCost: 0, enemies: [], clearRewards: [] },
        { waveIndex: 2, difficulty: 'ELITE', name: '第 2 波 · 精英', recommendedPower: 2400, staminaCost: 0, enemies: [], clearRewards: [] },
        { waveIndex: 3, difficulty: 'BOSS', name: '第 3 波 · 英雄', recommendedPower: 2800, staminaCost: 0, enemies: [], clearRewards: [] },
      ],
    },
    {
      id: 'seal_boss_8',
      name: '封魔 · 魔王降临',
      title: '36 封魔 · 第八阶',
      bossHeroId: 'hero_lvbu_2',
      bossName: '董卓',
      unlockLevel: 36,
      unlocked: false,
      waves: [
        { waveIndex: 1, difficulty: 'NORMAL', name: '第 1 波 · 普通', recommendedPower: 30000, staminaCost: 0, enemies: [], clearRewards: [] },
        { waveIndex: 2, difficulty: 'ELITE', name: '第 2 波 · 精英', recommendedPower: 34000, staminaCost: 0, enemies: [], clearRewards: [] },
        { waveIndex: 3, difficulty: 'BOSS', name: '第 3 波 · 英雄', recommendedPower: 38000, staminaCost: 0, enemies: [], clearRewards: [] },
      ],
    },
  ] as unknown as SealDevilBossView[];
}

describe('R3-B 36 封魔 · 组队开房协作面板', () => {
  it('面板可 SSR 渲染：标题、创建房间、邀请码加入与房间列表区块齐备', () => {
    const html = renderToStaticMarkup(
      <SealDevilGroupPanel
        bosses={fixtureBosses()}
        onPlayerState={() => {}}
        onBattle={() => {}}
      />,
    );
    expect(html).toContain('data-testid="p7-seal-group-panel"');
    expect(html).toContain('36 封魔 · 组队讨伐');
    expect(html).toContain('创建封魔房间');
    expect(html).toContain('data-testid="p7-seal-group-create-btn"');
    expect(html).toContain('data-testid="p7-seal-group-create-boss"');
    expect(html).toContain('data-testid="p7-seal-group-create-wave"');
    expect(html).toContain('data-testid="p7-seal-group-create-public"');
    expect(html).toContain('data-testid="p7-seal-group-code-input"');
    expect(html).toContain('data-testid="p7-seal-group-join-code-btn"');
    expect(html).toContain('data-testid="p7-seal-group-list"');
    expect(html).toContain('data-testid="p7-seal-group-refresh"');
    // 首领选项渲染（未解锁的 Lv.36 首领保留为 disabled 选项，由服务端最终校验）
    const bossOptions = buildSealBossOptions(fixtureBosses());
    expect(bossOptions.map((opt) => opt.label)).toEqual([
      '封魔 · 青州黄巾 · 张角',
      '封魔 · 魔王降临 · 董卓',
    ]);
    const unlockedBoss = bossOptions[0];
    const lockedBoss = bossOptions[1];
    expect(unlockedBoss?.disabled).toBe(false);
    expect(lockedBoss?.disabled).toBe(true);
    expect(lockedBoss?.description).toBe('Lv.36 解锁');
    // 波次选项：1 普通 / 2 精英 / 3 英雄
    expect(buildSealWaveOptions().map((opt) => opt.label)).toEqual([
      '第 1 波 · 普通',
      '第 2 波 · 精英',
      '第 3 波 · 英雄',
    ]);
    // SSR 默认选中首个已解锁首领（SelectMenu 触发器显示当前标签）
    expect(html).toContain('封魔 · 青州黄巾 · 张角');
  });

  it('面板源码包含完整房间交互锚点（准备/开战/结算/领奖/邀请/设定目标/轮询）', () => {
    const source = fs.readFileSync(path.join(PANELS_DIR, 'seal-devil-group-panel.tsx'), 'utf8');
    for (const anchor of [
      'p7-seal-group-ready-btn',
      'p7-seal-group-fight-btn',
      'p7-seal-group-settle-btn',
      'p7-seal-group-claim-btn',
      'p7-seal-group-leave-btn',
      'p7-seal-group-invite-btn',
      'p7-seal-group-gen-btn',
      'p7-seal-group-detail',
      'p7-seal-group-list',
      'p7-seal-group-member-',
      'p7-seal-group-card-',
      'p7-seal-group-join-',
    ]) {
      expect(source, `缺少交互锚点 ${anchor}`).toContain(anchor);
    }
    expect(source).toContain('setInterval');
    expect(source).toContain('3000');
    expect(source).toContain('localStorage');
    expect(source).toContain('listSealDevilGroups');
    expect(source).toContain('createSealDevilGroup');
    expect(source).toContain('joinSealDevilGroup');
    expect(source).toContain('leaveSealDevilGroup');
    expect(source).toContain('setSealDevilGroupReady');
    expect(source).toContain('inviteSealDevilGroup');
    expect(source).toContain('setSealDevilGroupGen');
    expect(source).toContain('fightSealDevilGroup');
    expect(source).toContain('settleSealDevilGroup');
    expect(source).toContain('claimSealDevilGroup');
  });

  it('封魔面板接入组队模式切换并保留原单人速战路径', () => {
    const source = fs.readFileSync(path.join(PANELS_DIR, 'PveTowersPanel.tsx'), 'utf8');
    expect(source).toContain('SealDevilGroupPanel');
    expect(source).toContain('p7-seal-mode-team');
    expect(source).toContain('p7-seal-mode-solo');
    expect(source).toContain("useState<'team' | 'solo'>('team')");
    expect(source).toContain('handleSealGroupBattle');
    expect(source).toContain('refreshSealStateSilently');
    // 单人等价路径仍保留原单人封魔 UI 锚点（tab 里仍保留旧单人挑战与助威按钮）
    expect(source).toContain('p7-seal-inspire-btn');
    expect(source).toContain('handleSealTargetChallenge(boss, wave)');
    // 塔/试炼面板保持可渲染
    const html = renderToStaticMarkup(<PveTowersPanel />);
    expect(html).toContain('data-testid="p7-pve-towers-panel"');
  });

  it('新面板遵守显式过渡、12px 字号下限与无嵌套 P5 卡片红线', () => {
    const source = fs.readFileSync(path.join(PANELS_DIR, 'seal-devil-group-panel.tsx'), 'utf8');
    expect(source).not.toContain('transition-all');
    expect(source).not.toMatch(/text-\[(?:9|10)px\]/);
    expect(source).not.toMatch(/\btext-(?:xs|sm|base|lg|xl)\b/);
    expect(source).not.toContain('P5Card');
  });

  it('客户端 API 补齐 11 个封魔组队端点且统一使用 Zod schema 解析', () => {
    const source = fs.readFileSync(path.join(NET_DIR, 'p7-pve-towers-api.ts'), 'utf8');
    expect(source).toContain("const SEAL_GROUP_BASE = '/p7/pve-towers/seal-devil/groups'");
    for (const schema of [
      'P7SealDevilGroupListResponseSchema',
      'P7SealDevilGroupCreateRequest',
      'P7SealDevilGroupJoinRequest',
      'P7SealDevilGroupLeaveResponseSchema',
      'P7SealDevilGroupResponseSchema',
      'P7SealDevilGroupInviteResponseSchema',
      'P7SealDevilGroupSetGenRequest',
      'P7SealDevilGroupFightResponseSchema',
      'P7SealDevilGroupSettleResponseSchema',
      'P7SealDevilGroupClaimResponseSchema',
    ]) {
      expect(source, `API 缺少 ${schema}`).toContain(schema);
    }
    for (const action of ['leave', 'ready', 'invite', 'set-gen', 'fight', 'settle', 'claim']) {
      expect(source, `API 缺少动作 ${action}`).toContain(`'${action}'`);
    }
    expect(source).toContain('encodeURIComponent');
  });
});
