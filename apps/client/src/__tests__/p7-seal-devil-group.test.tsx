import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { SealDevilBossView } from '@js/shared';
import {
  SealDevilGroupPanel,
  buildSealBossOptions,
  buildSealWaveOptions,
  collectSealFightAdvisories,
  parseSealWaveIndex,
  sealGroupResultText,
} from '../ui/panels/p7/seal-devil-group-panel';
import { PveTowersPanel } from '../ui/panels/p7/PveTowersPanel';
import { apiRequest } from '../net/http';
import { p7PveTowersApi } from '../net/p7-pve-towers-api';

vi.mock('../net/http', () => ({
  apiRequest: vi.fn(async (path: string, options: unknown) => ({ path, options })),
}));

const PANELS_DIR = path.resolve(__dirname, '../ui/panels/p7');
const NET_DIR = path.resolve(__dirname, '../net');

/** 最小可渲染首领夹具（字段对齐 SealDevilBossView；wave 含原版 startLevel 与 sourceCampaignId）。 */
function fixtureBosses(): SealDevilBossView[] {
  return [
    {
      id: 'seal_boss_1',
      stageOrder: 1,
      name: '封魔 · 青州黄巾',
      title: '36 封魔 · 第一阶',
      bossHeroId: 'hero_cao_2',
      bossName: '张角',
      unlockLevel: 25,
      unlocked: true,
      description: '第一象封魔首领',
      waves: [
        { waveIndex: 1, difficulty: 'NORMAL', name: '第 1 波 · 普通', recommendedPower: 2000, staminaCost: 0, startLevel: 10, enemies: [], clearRewards: [] },
        { waveIndex: 2, difficulty: 'ELITE', name: '第 2 波 · 精英', recommendedPower: 2400, staminaCost: 0, startLevel: 10, enemies: [], clearRewards: [] },
        { waveIndex: 3, difficulty: 'BOSS', name: '第 3 波 · 英雄', recommendedPower: 2800, staminaCost: 0, startLevel: 12, enemies: [], clearRewards: [] },
      ],
    },
    {
      id: 'seal_boss_8',
      stageOrder: 8,
      name: '封魔 · 魔王降临',
      title: '36 封魔 · 第八阶',
      bossHeroId: 'hero_gen_86_2',
      bossName: '董卓',
      unlockLevel: 36,
      unlocked: false,
      description: '第八象封魔首领',
      waves: [
        { waveIndex: 1, difficulty: 'NORMAL', name: '第 1 波 · 普通', recommendedPower: 30000, staminaCost: 0, startLevel: 85, enemies: [], clearRewards: [] },
        { waveIndex: 2, difficulty: 'ELITE', name: '第 2 波 · 精英', recommendedPower: 34000, staminaCost: 0, startLevel: 85, enemies: [], clearRewards: [] },
        { waveIndex: 3, difficulty: 'BOSS', name: '第 3 波 · 英雄', recommendedPower: 38000, staminaCost: 0, startLevel: 86, enemies: [], clearRewards: [] },
      ],
    },
  ] as unknown as SealDevilBossView[];
}

describe('R3-B 36 封魔 · 组队协作面板（原版协议语义）', () => {
  it('面板可 SSR 渲染：标题、创建队伍（首领 + 阶段）、加入输入、大厅消息与等待队伍列表齐备', () => {
    const html = renderToStaticMarkup(
      <SealDevilGroupPanel bosses={fixtureBosses()} onPlayerState={() => {}} onBattle={() => {}} />,
    );
    expect(html).toContain('data-testid="p7-seal-group-panel"');
    expect(html).toContain('36 封魔 · 组队讨伐');
    expect(html).toContain('创建封魔讨伐队伍');
    expect(html).toContain('data-testid="p7-seal-group-create-btn"');
    expect(html).toContain('data-testid="p7-seal-group-create-boss"');
    expect(html).toContain('data-testid="p7-seal-group-create-wave"');
    expect(html).toContain('data-testid="p7-seal-group-join-input"');
    expect(html).toContain('data-testid="p7-seal-group-join-input-btn"');
    expect(html).toContain('data-testid="p7-seal-group-messages"');
    expect(html).toContain('data-testid="p7-seal-group-list"');
    expect(html).toContain('data-testid="p7-seal-group-refresh"');
    expect(html).toContain('等待开战的队伍（0）');
    // 首领选项：未解锁首领 disabled，由服务端最终校验
    const bossOptions = buildSealBossOptions(fixtureBosses());
    expect(bossOptions.map((opt) => opt.label)).toEqual([
      '封魔 · 青州黄巾 · 张角',
      '封魔 · 魔王降临 · 董卓',
    ]);
    expect(bossOptions[0]?.disabled).toBe(false);
    expect(bossOptions[1]?.disabled).toBe(true);
    expect(bossOptions[1]?.description).toBe('Lv.36 解锁');
    // 阶段选项来自所选首领的 waves（含起始等级与推荐战力）
    const waveOptions = buildSealWaveOptions(fixtureBosses()[0]);
    expect(waveOptions.map((opt) => opt.label)).toEqual([
      '第 1 步 · 第 1 波 · 普通',
      '第 2 步 · 第 2 波 · 精英',
      '第 3 步 · 第 3 波 · 英雄',
    ]);
    expect(waveOptions[0]?.description).toContain('Lv.10+');
    expect(parseSealWaveIndex('2')).toBe(2);
    expect(parseSealWaveIndex('9')).toBe(1);
  });

  it('原版 cs_fight 提示逻辑：非队长未准备 / 不足 4 人只提示不拒绝，队长自身未准备不计入', () => {
    const mk = (over: Partial<{ playerId: string; isLeader: boolean; isReady: boolean }> = {}) =>
      ({ playerId: over.playerId ?? 'p', isLeader: over.isLeader ?? false, isReady: over.isReady ?? false }) as never;
    // 单人且队长未准备：原版 `!value.is_ready && value.id != idleader` 排除队长 → 只提示不足 4 人
    expect(
      collectSealFightAdvisories({ members: [mk({ isLeader: true, isReady: false })], memberCount: 1, maxMembers: 4 }),
    ).toEqual({ notAllReady: false, lessThanFour: true });
    // 2 人其中 1 名队员未准备
    expect(
      collectSealFightAdvisories({
        members: [mk({ playerId: 'a', isLeader: true, isReady: false }), mk({ playerId: 'b', isReady: false })],
        memberCount: 2,
        maxMembers: 4,
      }),
    ).toEqual({ notAllReady: true, lessThanFour: true });
    // 4 人且非队长全员准备（队长自身未准备也不提示）
    expect(
      collectSealFightAdvisories({
        members: [
          mk({ playerId: 'a', isLeader: true, isReady: false }),
          mk({ playerId: 'b', isReady: true }),
          mk({ playerId: 'c', isReady: true }),
          mk({ playerId: 'd', isReady: true }),
        ],
        memberCount: 4,
        maxMembers: 4,
      }),
    ).toEqual({ notAllReady: false, lessThanFour: false });
    // 4 人且有一名队员未准备 → 提示未准备、不提示人数
    expect(
      collectSealFightAdvisories({
        members: [
          mk({ playerId: 'a', isLeader: true, isReady: true }),
          mk({ playerId: 'b', isReady: true }),
          mk({ playerId: 'c', isReady: true }),
          mk({ playerId: 'd', isReady: false }),
        ],
        memberCount: 4,
        maxMembers: 4,
      }),
    ).toEqual({ notAllReady: true, lessThanFour: false });
    // 结束态文案由胜负决定
    expect(sealGroupResultText({ status: 'waiting', isWin: null })).toBe('等待开战');
    expect(sealGroupResultText({ status: 'ended', isWin: true })).toBe('讨伐胜利');
    expect(sealGroupResultText({ status: 'ended', isWin: false })).toBe('讨伐失败');
  });

  it('面板源码包含原版语义交互锚点（准备/踢人/布阵/邀请/队长开战/战报/领奖/轮询）且无旧自造排行残留', () => {
    const source = fs.readFileSync(path.join(PANELS_DIR, 'seal-devil-group-panel.tsx'), 'utf8');
    for (const anchor of [
      'p7-seal-group-ready-btn',
      'p7-seal-group-fight-btn',
      'p7-seal-group-claim-btn',
      'p7-seal-group-leave-btn',
      'p7-seal-group-invite-nearby-btn',
      'p7-seal-group-invite-global-btn',
      'p7-seal-group-kick-',
      'p7-seal-group-gen1-pos-',
      'p7-seal-group-gen2-pick',
      'p7-seal-group-gen2-mount-btn',
      'p7-seal-group-gen2-pos-',
      'p7-seal-group-detail',
      'p7-seal-group-result',
      'p7-seal-group-reports',
      'p7-seal-group-list',
      'p7-seal-group-messages',
      'p7-seal-group-member-',
      'p7-seal-group-card-',
      'p7-seal-group-join-',
      'p7-seal-group-join-input',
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
    expect(source).toContain('kickSealDevilGroupMember');
    expect(source).toContain('setSealDevilGroupReady');
    expect(source).toContain('inviteSealDevilGroup');
    expect(source).toContain('setSealDevilGroupGen');
    expect(source).toContain('fightSealDevilGroup');
    expect(source).toContain('claimSealDevilGroupReward');
    // 原版语义关键点
    expect(source).toContain('仅队长可发起');
    expect(source).toContain('有队员尚未准备，仍要开始讨伐吗');
    expect(source).toContain('队伍人数不足 4 人');
    expect(source).toContain("handleSetGen('0', pos)");
    expect(source).toContain('onBattle');
    // 旧自造排行/结算语义已被移除
    expect(source).not.toContain('settleSealDevilGroup');
    expect(source).not.toContain('rankRewards');
    expect(source).not.toContain('bossClearBonus');
    expect(source).not.toContain('damageTotal');
    expect(source).not.toContain('isHost');
  });

  it('封魔面板接入组队/单人双模式，保留原单人速战路径与塔/试炼', () => {
    const source = fs.readFileSync(path.join(PANELS_DIR, 'PveTowersPanel.tsx'), 'utf8');
    expect(source).toContain('SealDevilGroupPanel');
    expect(source).toContain('p7-seal-mode-team');
    expect(source).toContain('p7-seal-mode-solo');
    expect(source).toContain("useState<'team' | 'solo'>('team')");
    expect(source).toContain('handleSealGroupBattle');
    expect(source).toContain('refreshSealStateSilently');
    expect(source).toContain('p7-seal-inspire-btn');
    expect(source).toContain('handleSealTargetChallenge(boss, wave)');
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

  it('客户端 API 的组队方法映射到原版语义端点与请求体', async () => {
    const source = fs.readFileSync(path.join(NET_DIR, 'p7-pve-towers-api.ts'), 'utf8');
    expect(source).toContain("const SEAL_GROUP_BASE = '/p7/pve-towers/seal-devil/groups'");
    for (const schema of [
      'P7SealDevilGroupListResponseSchema',
      'P7SealDevilGroupCreateRequest',
      'P7SealDevilGroupJoinRequest',
      'P7SealDevilGroupLeaveResponseSchema',
      'P7SealDevilGroupResponseSchema',
      'P7SealDevilGroupKickResponseSchema',
      'P7SealDevilGroupInviteResponseSchema',
      'P7SealDevilGroupSetGenRequest',
      'P7SealDevilGroupFightResponseSchema',
      'P7SealDevilGroupRewardResponseSchema',
    ]) {
      expect(source, `API 缺少 ${schema}`).toContain(schema);
    }
    for (const action of ['leave', 'kick', 'ready', 'invite', 'set-gen', 'fight', 'reward']) {
      expect(source, `API 缺少动作 ${action}`).toContain(`'${action}'`);
    }
    expect(source).toContain('encodeURIComponent');
    expect(source).not.toContain('settleSealDevilGroup');
    expect(source).not.toContain('P7SealDevilGroupSettleResponseSchema');
    expect(source).not.toContain('invitePlayerId');

    const mocked = vi.mocked(apiRequest);
    mocked.mockClear();
    const calls: Array<{ path: string; options: { method?: string; body?: unknown } }> = [];
    mocked.mockImplementation(async (path: string, options: unknown) => {
      calls.push({ path, options: (options ?? {}) as { method?: string; body?: unknown } });
      return {} as never;
    });
    await p7PveTowersApi.listSealDevilGroups();
    await p7PveTowersApi.createSealDevilGroup({ bossId: 'seal_boss_1', waveIndex: 2 });
    await p7PveTowersApi.getSealDevilGroup('sdg_abc');
    await p7PveTowersApi.joinSealDevilGroup({ leaderId: 'player_1' });
    await p7PveTowersApi.joinSealDevilGroup({ groupId: 'sdg_abc' });
    await p7PveTowersApi.setSealDevilGroupReady('sdg_abc', true);
    await p7PveTowersApi.kickSealDevilGroupMember('sdg_abc', 'player_2');
    await p7PveTowersApi.inviteSealDevilGroup('sdg_abc', false);
    await p7PveTowersApi.inviteSealDevilGroup('sdg_abc', true);
    await p7PveTowersApi.setSealDevilGroupGen('sdg_abc', { genId: '0', pos: 2 });
    await p7PveTowersApi.setSealDevilGroupGen('sdg_abc', { genId: 'hero_gen_67_1', pos: 1 });
    await p7PveTowersApi.fightSealDevilGroup('sdg_abc');
    await p7PveTowersApi.claimSealDevilGroupReward('sdg_abc');
    await p7PveTowersApi.leaveSealDevilGroup('sdg_abc');

    const brief = calls.map((c) => `${c.options.method ?? 'GET'} ${c.path} ${JSON.stringify(c.options.body ?? null)}`);
    expect(brief).toEqual([
      'GET /p7/pve-towers/seal-devil/groups null',
      'POST /p7/pve-towers/seal-devil/groups {"bossId":"seal_boss_1","waveIndex":2}',
      'GET /p7/pve-towers/seal-devil/groups/sdg_abc null',
      'POST /p7/pve-towers/seal-devil/groups/join {"leaderId":"player_1"}',
      'POST /p7/pve-towers/seal-devil/groups/join {"groupId":"sdg_abc"}',
      'POST /p7/pve-towers/seal-devil/groups/sdg_abc/ready {"ready":true}',
      'POST /p7/pve-towers/seal-devil/groups/sdg_abc/kick {"playerId":"player_2"}',
      'POST /p7/pve-towers/seal-devil/groups/sdg_abc/invite {"globalInvite":false}',
      'POST /p7/pve-towers/seal-devil/groups/sdg_abc/invite {"globalInvite":true}',
      'POST /p7/pve-towers/seal-devil/groups/sdg_abc/set-gen {"genId":"0","pos":2}',
      'POST /p7/pve-towers/seal-devil/groups/sdg_abc/set-gen {"genId":"hero_gen_67_1","pos":1}',
      'POST /p7/pve-towers/seal-devil/groups/sdg_abc/fight {}',
      'POST /p7/pve-towers/seal-devil/groups/sdg_abc/reward {}',
      'POST /p7/pve-towers/seal-devil/groups/sdg_abc/leave {}',
    ]);
  });
});
