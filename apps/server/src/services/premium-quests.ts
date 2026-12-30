/**
 * P-01~P-04 · 高级招募任务线统一服务（明月 line='mingyue' / 赵云 line='zhaoyun'）。
 *
 * 原版真源：
 * - premium_general_quests：idgeneral_template=22 → quest_startid=1, quest_maxstep=3；
 *   idgeneral_template=69 → quest_startid=4, quest_maxstep=5；
 * - premium_quests（旧表，9 行）/ premium_quest_new（运行时键，物理文件 premium_quest_news.json，id 4..9）；
 * - PremiumUI.cs:3562 赵云新表按 quest69 + startid 取行；:3601 回包按 quest69 - 1 + startid；:3577 端口 1833；
 * - premium_purple_gens：{num1,type9,amount10}/{num2,type10,amount100}/{num3,type30,amount1000}。
 *
 * 进度只落两张既有统一表：
 * - 步数：wp9.quests（questId=22 / 69 的 progress）
 * - 幂等领取：wp9.claims（kind='premium_line_step' key=`${line}:${rowId}`；紫将 kind='premium_purple_award' key=String(num)）
 * 紫将里程碑进度：wp7.currencies 账号字段 purple_gen_award（0..3）。
 */
import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import {
  PremiumQuestActionResponseSchema,
  PremiumQuestLineIdSchema,
  resolveTreasureCost,
  resolveTreasureReward,
  type PremiumPurpleMilestoneState,
  type PremiumPurpleMilestoneTier,
  type PremiumQuestActionResponse,
  type PremiumQuestAwardKind,
  type PremiumQuestLineId,
  type PremiumQuestLineState,
  type PremiumQuestStateResponse,
  type PremiumQuestStep,
  type Reward,
  type Wp9HeroSystemsTablesData,
} from '@js/shared';
import { TableLoadError, type LoadedTables } from '../config/table-loader.js';
import type { DatabaseHandle, DbExecutor } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import {
  analyzePremiumReward,
  applyQuestRewardGrant,
  consumeTotalSoul,
  deductPremiumGrants,
  grantPremiumGeneralAward,
} from './hero-systems.js';
import { grantWp10ArtifactInstance } from './wp10-instance-grants.js';
import { loadWp9Tables } from './wp9-modifier-loader.js';

export interface PremiumQuestsCtx {
  readonly db: DatabaseHandle;
  readonly tables: LoadedTables;
  readonly now: () => number;
  /** 可选：传入后按 vip 成长值计算生效等级（与 wp7-shops / divinity-mine 同口径）。 */
  readonly vipConfig?: { calcLevelFromGrowth(growth: number): number };
}

export const PREMIUM_CLAIM_KIND_LINE = 'premium_line_step';
export const PREMIUM_CLAIM_KIND_PURPLE = 'premium_purple_award';
export const PURPLE_GEN_AWARD_FIELD = 'purple_gen_award';
const ELIGIBLE_GENERAL_QUALITIES = new Set(['GOLD', 'RED', 'GOD']);
const ZHAOYUN_REQUIRED_LEVEL = 70;
const ZHAOYUN_REQUIRED_TEMPLATE = 69;
/**
 * 原版元宝直领 VIP 门槛（生效 VIP 等级）：
 * - 明月（PremiumUI.cs:5854）：VIPLEVEL >= 3 才启用元宝按钮；
 * - 赵云（PremiumUI.cs:3443 / :3457）：VIPLEVEL >= 5 才启用元宝按钮。
 */
const PREMIUM_GOLD_REQUIRED_VIP: Readonly<Record<PremiumQuestLineId, number>> = Object.freeze({
  mingyue: 3,
  zhaoyun: 5,
});

type PremiumQuestRow = Wp9HeroSystemsTablesData['tables']['premium_quests'][number];
type PremiumNewsRow = Wp9HeroSystemsTablesData['tables']['premium_quest_news'][number];
type PremiumPurpleRow = Wp9HeroSystemsTablesData['tables']['premium_purple_gens'][number];

interface RawSqlExecutor {
  all?(query: SQL): Promise<Array<Record<string, unknown>>>;
  run?(query: SQL): Promise<unknown>;
  execute?(query: SQL): Promise<{ rows: Array<Record<string, unknown>> }>;
}

async function selectRawRows(exec: DbExecutor, query: SQL): Promise<Array<Record<string, unknown>>> {
  const raw = exec as unknown as RawSqlExecutor;
  if (typeof raw.all === 'function') return raw.all(query);
  if (typeof raw.execute === 'function') return (await raw.execute(query)).rows;
  throw new Error('当前数据库事务执行器不支持原生查询');
}

async function runRawStatement(exec: DbExecutor, query: SQL): Promise<void> {
  const raw = exec as unknown as RawSqlExecutor;
  if (typeof raw.run === 'function') {
    await raw.run(query);
    return;
  }
  if (typeof raw.execute === 'function') {
    await raw.execute(query);
    return;
  }
  throw new Error('当前数据库事务执行器不支持原生写入');
}

function formatThousands(value: number): string {
  return Math.floor(value).toLocaleString('en-US');
}

function generalNameForTemplate(tables: LoadedTables, templateId: number): string | null {
  const hero = tables.heroesById.get(`hero_gen_${templateId}`);
  return hero?.name ?? null;
}

const MINGYUE_REQUIRED_TEMPLATE = 22;

/**
 * 武将拥有判定（原版 PremiumUI.doHaveGeneral，js-origin/source/Assembly-CSharp/PremiumUI.cs:5760-5792）：
 * 原版取 general_origin 表，把同 origin 且 form 更高的进阶形态一并视为拥有。
 * - origin 22 族：22 明月(form 10) → {22, 211 明月仙子(form 20)}；
 * - origin 66 族：69 赵云(form 20) → {69, 234 赵子龙(form 30)}（66 form 10 更低，不视为拥有 69/234）。
 * ref: js-origin/extracted/tables/device/general_origins.json idgeneral_template=22/211/66/69/234。
 * js-next 玩家持有武将在 player_heroes（模板 id 形如 hero_gen_69 / hero_gen_234），
 * 因此以 player_heroes 中出现同源族任一模板即视为拥有。
 */
const GENERAL_OWNERSHIP_FAMILY: Readonly<Record<number, readonly number[]>> = {
  22: [22, 211],
  69: [69, 234],
};

async function playerHasGeneralFamily(
  repos: Repositories,
  playerId: string,
  templateId: number,
): Promise<boolean> {
  const candidates = GENERAL_OWNERSHIP_FAMILY[templateId] ?? [templateId];
  for (const candidate of candidates) {
    const owned = await repos.heroes.findByPlayerAndTemplate(playerId, `hero_gen_${candidate}`);
    if (owned) return true;
  }
  return false;
}

/**
 * 明月线入口门禁（P2-10）：
 * 原版 PremiumUI.checkMingyue（js-origin/source/Assembly-CSharp/PremiumUI.cs:4933-4944）：
 * quest22 == 3 时隐藏，否则 doHaveGeneral(22) 才开放；doHaveGeneral 按 general_origin
 * 将同源更高 form 的进阶形态一并视为拥有（PremiumUI.cs:5760-5792），origin 22 族为 22/211。
 * js-next 口径：state 视图过滤未拥有 22 同源族的 mingyue 线，advance/gold 服务端入口同样拒绝；
 * 原版 quest22==3 完成后隐藏入口，本统一面板保留已完成线以回显通关态（产品口径）。
 */
async function requireMingyueUnlocked(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
): Promise<void> {
  if (await playerHasGeneralFamily(repos, playerId, MINGYUE_REQUIRED_TEMPLATE)) return;
  const name = generalNameForTemplate(tables, MINGYUE_REQUIRED_TEMPLATE) ?? '明月';
  throw appError(
    'PREREQUISITE_NOT_MET',
    `需要拥有武将 ${name}（模板 ${MINGYUE_REQUIRED_TEMPLATE} 或其同源进阶形态）`,
  );
}

/**
 * 临时适配（P2-13）：原版 Global.isNewNewbieActivity / Global.isNewerZhaoYunQuest 为角色级标志
 * （js-origin/source/Assembly-CSharp/PremiumUI.cs:2168-2178、:3562-3584）。
 * 本工程尚未落玩家级字段，暂以进程级环境变量 PREMIUM_ZHAOYUN_NEW_TABLE 全进程切换旧表/新表，
 * 多角色共存时无法按角色分流；两表仅步骤 id=6 奖励不同（旧表声望 5000 / 新表铭石 5000）。
 * 后续如需角色级切换须改为玩家/存档状态位。
 */
function isZhaoyunNewTable(): boolean {
  return process.env.PREMIUM_ZHAOYUN_NEW_TABLE === '1';
}

/** 选表：明月固定旧表；赵云按临时进程级 env PREMIUM_ZHAOYUN_NEW_TABLE 选 premium_quest_new / premium_quests。 */
function selectRows(data: Wp9HeroSystemsTablesData, line: PremiumQuestLineId): PremiumQuestRow[] {
  if (line === 'zhaoyun' && isZhaoyunNewTable()) {
    return data.tables.premium_quest_news as unknown as PremiumQuestRow[];
  }
  return data.tables.premium_quests;
}

/**
 * 待产品拍板（P2-11 / P-02 #4）：premium_quests id=9
 * （need_treasure=254×7 → award_treasure=36 法宝 param=31 ×1）未接入 steps。
 * 原版 PremiumUI.cs:3410-3413 在 quest69==4 || VIPLEVEL>=7 时另渲染第 5 条并走 cs_zhaoyun_quest_new；
 * 254 对应计数来源（SCZhaoyunQuest* 回包字段）尚无定论，当前不新造钱包键、不伪造计数，待产品确认后再实现。
 */
function resolveLineDef(
  data: Wp9HeroSystemsTablesData,
  tables: LoadedTables,
  line: PremiumQuestLineId,
): {
  line: PremiumQuestLineId;
  title: string;
  generalName: string;
  generalTemplateId: number;
  questId: number;
  steps: PremiumQuestRow[];
} {
  const generalTemplateId = line === 'mingyue' ? 22 : 69;
  const config = data.tables.premium_general_quests.find((row) => row.idgeneral_template === generalTemplateId);
  if (!config) {
    throw new TableLoadError(`wp9-hero-systems.json: 缺少 premium_general_quests 行 idgeneral_template=${generalTemplateId}`);
  }
  if (line === 'zhaoyun' && isZhaoyunNewTable() && data.tables.premium_quest_news.length === 0) {
    throw new TableLoadError('wp9-hero-systems.json: 缺少 premium_quest_news 表（PREMIUM_ZHAOYUN_NEW_TABLE=1）');
  }
  const rows = selectRows(data, line);
  const start = config.quest_startid ?? 1;
  const count = config.quest_maxstep ?? 1;
  const steps: PremiumQuestRow[] = [];
  for (let i = 0; i < count; i += 1) {
    const row = rows.find((item) => item.id === start + i);
    if (!row) {
      throw new TableLoadError(`wp9-hero-systems.json: ${line} 缺少 premium_quests id=${start + i}`);
    }
    steps.push(row);
  }
  const generalName = generalNameForTemplate(tables, generalTemplateId) ?? (line === 'mingyue' ? '明月' : '赵云');
  return {
    line,
    title: line === 'mingyue' ? '明月' : '赵云',
    generalName,
    generalTemplateId,
    questId: generalTemplateId,
    steps,
  };
}

function needLabelFor(line: PremiumQuestLineId, row: PremiumQuestRow, tables: LoadedTables): string {
  if (line === 'zhaoyun' && row.id === 4) {
    return `玩家等级达到 ${ZHAOYUN_REQUIRED_LEVEL} 级（不消耗资源）`;
  }
  if (line === 'zhaoyun' && row.id === 5) {
    const name = generalNameForTemplate(tables, ZHAOYUN_REQUIRED_TEMPLATE) ?? '赵云';
    return `拥有武将 ${name}（模板 ${ZHAOYUN_REQUIRED_TEMPLATE}）`;
  }
  if (row.need_treasure === 39 || row.need_treasure === 40) {
    const resolved = resolveTreasureReward(row.need_treasure, Math.floor(row.need_amount ?? 0));
    const label = resolved.ok ? resolved.grant.label : `将魂 ${row.need_treasure}`;
    return `消耗 ${label} × ${formatThousands(row.need_amount ?? 0)}`;
  }
  if (row.need_treasure !== undefined && row.need_treasure !== 255) {
    const resolved = resolveTreasureCost(row.need_treasure, Math.floor(row.need_amount ?? 0));
    const label = resolved.ok ? resolved.grant.label : `资源 ${row.need_treasure}`;
    return `消耗 ${label} × ${formatThousands(row.need_amount ?? 0)}`;
  }
  return '完成前置步骤（无需额外条件）';
}

function awardInfoFor(
  line: PremiumQuestLineId,
  row: PremiumQuestRow,
  tables: LoadedTables,
): { awardKind: PremiumQuestAwardKind; awardLabel: string; awardParam: number | null } {
  const awardTreasure = row.award_treasure;
  const param = row.award_param !== undefined ? Math.floor(row.award_param) : null;
  const amount = Math.floor(row.award_amount ?? 0);
  if (awardTreasure === 255) {
    return { awardKind: 'none', awardLabel: '无（原版空奖励）', awardParam: param };
  }
  const isGeneral =
    (awardTreasure === undefined || awardTreasure === 0) && param !== null && param > 0 && amount > 0;
  if (isGeneral) {
    const name = generalNameForTemplate(tables, param) ?? (line === 'mingyue' && param === 211 ? '明月仙子' : param === 234 ? '赵子龙' : `武将${param}`);
    return {
      awardKind: 'general',
      awardLabel: amount > 1 ? `武将 ${name} × ${formatThousands(amount)}` : `武将 ${name}`,
      awardParam: param,
    };
  }
  if (awardTreasure === 36) {
    const resolved = resolveTreasureReward(36, amount, param ?? undefined);
    const label = resolved.ok ? resolved.grant.label : '法宝';
    return {
      awardKind: 'artifact',
      awardLabel: `${label} × ${formatThousands(amount)}`,
      awardParam: param,
    };
  }
  if (awardTreasure !== undefined && awardTreasure !== 0) {
    const resolved = resolveTreasureReward(awardTreasure, amount, param ?? undefined);
    const label = resolved.ok ? resolved.grant.label : `资源 ${awardTreasure}`;
    return {
      awardKind: 'resource',
      awardLabel: `${label} × ${formatThousands(amount)}`,
      awardParam: param,
    };
  }
  return { awardKind: 'none', awardLabel: '无奖励', awardParam: param };
}

/** 占用幂等领取键；已存在则拒绝（EVENT_ALREADY_CLAIMED / 409）。 */
async function reserveClaim(
  exec: DbExecutor,
  playerId: string,
  claimKind: string,
  claimKey: string,
  now: number,
  payload: Record<string, unknown>,
): Promise<void> {
  const claimId = randomUUID();
  const payloadJson = JSON.stringify(payload);
  await runRawStatement(
    exec,
    sql`INSERT INTO wp9_claims (id, player_id, claim_kind, claim_key, claimed_at, payload_json)
        VALUES (${claimId}, ${playerId}, ${claimKind}, ${claimKey}, ${now}, ${payloadJson})
        ON CONFLICT (player_id, claim_kind, claim_key) DO NOTHING`,
  );
  const rows = await selectRawRows(
    exec,
    sql`SELECT id FROM wp9_claims WHERE player_id = ${playerId} AND claim_kind = ${claimKind} AND claim_key = ${claimKey}`,
  );
  if (rows.length === 0 || String(rows[0]!.id) !== claimId) {
    throw appError('EVENT_ALREADY_CLAIMED', '该奖励已领取，不可重复领取');
  }
}

async function hasClaim(
  exec: DbExecutor,
  playerId: string,
  claimKind: string,
  claimKey: string,
): Promise<boolean> {
  const rows = await selectRawRows(
    exec,
    sql`SELECT 1 AS ok FROM wp9_claims WHERE player_id = ${playerId} AND claim_kind = ${claimKind} AND claim_key = ${claimKey}`,
  );
  return rows.length > 0;
}

async function listLineClaims(
  exec: DbExecutor,
  playerId: string,
  line: PremiumQuestLineId,
): Promise<Map<string, { goldPaid: boolean; claimedAt: number }>> {
  const rows = await selectRawRows(
    exec,
    sql`SELECT claim_key, claimed_at, payload_json FROM wp9_claims
        WHERE player_id = ${playerId} AND claim_kind = ${PREMIUM_CLAIM_KIND_LINE}
          AND claim_key LIKE ${`${line}:%`}`,
  );
  const out = new Map<string, { goldPaid: boolean; claimedAt: number }>();
  for (const row of rows) {
    let goldPaid = false;
    try {
      const parsed = JSON.parse(String(row.payload_json ?? '{}')) as { goldPaid?: unknown };
      goldPaid = parsed.goldPaid === true;
    } catch {
      goldPaid = false;
    }
    out.set(String(row.claim_key), { goldPaid, claimedAt: Number(row.claimed_at ?? 0) });
  }
  return out;
}

async function listPurpleClaims(
  exec: DbExecutor,
  playerId: string,
): Promise<Map<string, number>> {
  const rows = await selectRawRows(
    exec,
    sql`SELECT claim_key, claimed_at FROM wp9_claims
        WHERE player_id = ${playerId} AND claim_kind = ${PREMIUM_CLAIM_KIND_PURPLE}`,
  );
  const out = new Map<string, number>();
  for (const row of rows) out.set(String(row.claim_key), Number(row.claimed_at ?? 0));
  return out;
}

async function readProgress(repos: Repositories, playerId: string, questId: number): Promise<number> {
  const row = await repos.wp9.quests.findByPlayerQuest(playerId, questId);
  return Math.max(0, Math.floor(row?.progress ?? 0));
}

async function writeProgress(
  repos: Repositories,
  playerId: string,
  questId: number,
  progress: number,
  completed: boolean,
  now: number,
): Promise<void> {
  const existing = await repos.wp9.quests.findByPlayerQuest(playerId, questId);
  if (existing) {
    await repos.wp9.quests.update(playerId, questId, {
      progress,
      completedAt: completed ? now : null,
      updatedAt: now,
    });
  } else {
    await repos.wp9.quests.insert({
      id: randomUUID(),
      playerId,
      questId,
      progress,
      completedAt: completed ? now : null,
      updatedAt: now,
    });
  }
}

function totalSouls(
  rows: ReadonlyArray<{ blue: number; purple: number; orange: number; red: number }>,
  color: 'blue' | 'purple' | 'orange' | 'red',
): number {
  return rows.reduce((sum, row) => sum + Math.max(0, Math.floor(row[color] ?? 0)), 0);
}

/**
 * 通用发奖（P-02）：
 * - award_treasure 缺省/0 且 award_param>0 → 发武将 hero_gen_${award_param}；
 * - award_treasure=255 → 只推进，不发奖不报错；
 * - 其余走 analyzePremiumReward + applyQuestRewardGrant；
 * - friendship 原版仅 UI 展示，绝不作为奖励发放。
 */
async function settleRowRewards(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  row: PremiumQuestRow,
  now: number,
): Promise<Reward[]> {
  const rewards: Reward[] = [];
  const awardTreasure = row.award_treasure;
  if (awardTreasure === 255) return rewards;
  const amount = Math.max(0, Math.floor(row.award_amount ?? 0));
  const generalParam = row.award_param;
  const isGeneralSlot =
    (awardTreasure === undefined || awardTreasure === 0) &&
    generalParam !== undefined &&
    generalParam > 0;
  if (isGeneralSlot) {
    if (amount <= 0) return rewards;
    const heroName = generalNameForTemplate(tables, generalParam) ?? `武将${generalParam}`;
    const granted = await grantPremiumGeneralAward(
      repos,
      tables,
      playerId,
      { templateId: generalParam, label: heroName, amount },
      now,
    );
    rewards.push(granted.reward);
    return rewards;
  }
  const analysis = analyzePremiumReward(row);
  if (analysis.pending.length > 0) {
    throw appError(
      'INTERNAL_ERROR',
      `高级招募任务 #${row.id} 奖励尚未映射到发放通道：${analysis.pending.map((item) => item.reason).join('；')}`,
    );
  }
  for (const grant of analysis.grants) {
    const applied = await applyQuestRewardGrant(repos, tables, playerId, grant, now);
    rewards.push(applied.reward);
  }
  for (const artifact of analysis.artifacts) {
    const granted = await grantWp10ArtifactInstance(repos, tables, playerId, artifact.templateId, artifact.level, now);
    rewards.push({
      type: 'CURRENCY',
      currencyId: `wp10_artifact:${granted.templateId}`,
      currencyLabel: granted.name,
      amount: 1,
    });
  }
  for (const general of analysis.generals) {
    const granted = await grantPremiumGeneralAward(repos, tables, playerId, general, now);
    rewards.push(granted.reward);
  }
  return rewards;
}

/**
 * 普通推进（非元宝）条件校验与资源扣减（P-02）：
 * - 明月 id1 扣铜钱 100000；id2 扣强化石 200；id3 扣紫魂 6000；
 * - 赵云 id4 校验玩家等级>=70（不扣资源）；id5 校验拥有赵云同源族（69/234，原版 doHaveGeneral）；
 *   id6 按原表 need_treasure+need_amount 扣资源（premium_quests id=6：need_treasure=10 强化石、need_amount=3000）；id7 扣橙魂 2000；id8 无额外条件。
 */
async function deductAdvanceRequirement(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  player: NonNullable<Awaited<ReturnType<Repositories['players']['findByIdForUpdate']>>>,
  line: PremiumQuestLineId,
  row: PremiumQuestRow,
  now: number,
): Promise<void> {
  if (line === 'zhaoyun') {
    if (row.id === 4) {
      if (player.level < ZHAOYUN_REQUIRED_LEVEL) {
        throw appError(
          'PREREQUISITE_NOT_MET',
          `玩家等级不足（需要 ${ZHAOYUN_REQUIRED_LEVEL} 级，当前 ${player.level} 级）`,
        );
      }
      return;
    }
    if (row.id === 5) {
      // ref: PremiumUI.cs:5760-5792 doHaveGeneral 按 general_origin 同源更高 form 归一；
      // premium_quests id=5 need_amount=69 赵云 → 持有 hero_gen_69 或同源进阶 hero_gen_234 均视为拥有。
      const requiredTemplate =
        row.need_amount !== undefined ? Math.floor(row.need_amount) : ZHAOYUN_REQUIRED_TEMPLATE;
      if (!(await playerHasGeneralFamily(repos, playerId, requiredTemplate))) {
        const name = generalNameForTemplate(tables, requiredTemplate) ?? '赵云';
        const family = GENERAL_OWNERSHIP_FAMILY[requiredTemplate] ?? [requiredTemplate];
        throw appError(
          'PREREQUISITE_NOT_MET',
          `需要拥有武将 ${name}（模板 ${requiredTemplate} 或其同源进阶形态 ${family.join('/')}）`,
        );
      }
      return;
    }
    if (row.id === 6) {
      const amount = Math.floor(row.need_amount ?? 0);
      // P2-16：扣费资源类型读原表 need_treasure（premium_quests id=6 need_treasure=10 强化石），禁止硬编码。
      if (row.need_treasure === undefined || row.need_treasure === 255) {
        throw appError('INTERNAL_ERROR', `步骤 #${row.id} 缺少 need_treasure 扣费配置`);
      }
      const resolved = resolveTreasureCost(row.need_treasure, amount);
      if (!resolved.ok) throw appError('INTERNAL_ERROR', `步骤 #${row.id} 扣费映射失败：${resolved.reason}`);
      await deductPremiumGrants(repos, playerId, player, [resolved.grant], now, `premium-quest:${row.id}`);
      return;
    }
    if (row.id === 7) {
      await consumeSoulCost(repos, playerId, 'orange', Math.floor(row.need_amount ?? 0), now);
      return;
    }
    return;
  }
  // 明月
  if (row.need_treasure === 39 || row.need_treasure === 40) {
    await consumeSoulCost(
      repos,
      playerId,
      row.need_treasure === 39 ? 'purple' : 'orange',
      Math.floor(row.need_amount ?? 0),
      now,
    );
    return;
  }
  if (row.need_treasure !== undefined && row.need_treasure !== 255) {
    const amount = Math.floor(row.need_amount ?? 0);
    const resolved = resolveTreasureCost(row.need_treasure, amount);
    if (!resolved.ok) throw appError('INTERNAL_ERROR', `步骤 #${row.id} 扣费映射失败：${resolved.reason}`);
    await deductPremiumGrants(repos, playerId, player, [resolved.grant], now, `premium-quest:${row.id}`);
  }
}

async function consumeSoulCost(
  repos: Repositories,
  playerId: string,
  color: 'purple' | 'orange',
  amount: number,
  now: number,
): Promise<void> {
  const rows = await repos.wp9.souls.listByPlayer(playerId);
  const have = totalSouls(rows, color);
  if (have < amount) {
    const label = color === 'purple' ? '紫魂' : '橙魂';
    throw appError('INSUFFICIENT_RESOURCES', `${label}不足（需要 ${amount}，当前 ${have}）`);
  }
  await consumeTotalSoul(repos, playerId, color, amount, now);
}

async function buildLineState(
  tx: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  line: PremiumQuestLineId,
): Promise<PremiumQuestLineState> {
  const def = resolveLineDef(data, tables, line);
  const rawProgress = await readProgress(repos, playerId, def.questId);
  const currentStep = Math.min(rawProgress, def.steps.length);
  const progress = currentStep;
  const claims = await listLineClaims(tx, playerId, line);
  const steps: PremiumQuestStep[] = def.steps.map((row, index) => {
    const claim = claims.get(`${line}:${row.id}`);
    const done = index < currentStep;
    const award = awardInfoFor(line, row, tables);
    return {
      index,
      questId: row.id,
      needLabel: needLabelFor(line, row, tables),
      awardLabel: award.awardLabel,
      awardKind: award.awardKind,
      awardParam: award.awardParam,
      awardAmount: Math.max(0, Math.floor(row.award_amount ?? 0)),
      descId: row.desc !== undefined ? Math.floor(row.desc) : null,
      goldCost: Math.max(0, Math.floor(row.gold_cost ?? 0)),
      goldPaid: claim?.goldPaid === true,
      done,
    };
  });
  void progress;
  return {
    line,
    title: def.title,
    generalName: def.generalName,
    generalTemplateId: def.generalTemplateId,
    steps,
    currentStep,
    completed: currentStep >= def.steps.length,
  };
}

async function countEligibleGenerals(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
): Promise<number> {
  const rows = await repos.heroes.listByPlayer(playerId);
  let count = 0;
  for (const row of rows) {
    if (row.isMainHero) continue;
    const hero = tables.heroesById.get(row.templateId);
    if (!hero) continue;
    if (ELIGIBLE_GENERAL_QUALITIES.has(String(hero.quality))) count += 1;
  }
  return count;
}

function purpleTypeLabel(type: number, amount: number): string {
  const resolved = resolveTreasureReward(type, amount);
  return resolved.ok ? resolved.grant.label : `资源 ${type}`;
}

async function buildPurpleMilestoneWithTables(
  tx: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
): Promise<{ state: PremiumPurpleMilestoneState; tiersRaw: PremiumPurpleRow[] }> {
  const tiersRaw = [...data.tables.premium_purple_gens].sort((a, b) => a.num - b.num);
  const ownedEligibleGenerals = await countEligibleGenerals(repos, tables, playerId);
  const rawClaimed = await repos.wp7.currencies.get(playerId, PURPLE_GEN_AWARD_FIELD);
  const claimedTiers = Math.max(0, Math.min(tiersRaw.length, Math.floor(rawClaimed)));
  const claims = await listPurpleClaims(tx, playerId);
  const tiers: PremiumPurpleMilestoneTier[] = tiersRaw.map((tier) => {
    const claimAt = claims.get(String(tier.num));
    return {
      num: tier.num,
      type: tier.type,
      typeLabel: purpleTypeLabel(tier.type, tier.amount),
      amount: Math.max(0, Math.floor(tier.amount)),
      claimed: tier.num <= claimedTiers || claimAt !== undefined,
      claimedAt: claimAt ?? 0,
    };
  });
  const nextTier = tiersRaw.find((tier) => tier.num > claimedTiers);
  const nextNum = nextTier ? nextTier.num : null;
  const nextTypeLabel = nextTier ? purpleTypeLabel(nextTier.type, nextTier.amount) : null;
  const nextAmount = nextTier ? Math.max(0, Math.floor(nextTier.amount)) : 0;
  const canClaim = nextTier !== undefined && ownedEligibleGenerals >= nextTier.num;
  const allClaimed = nextTier === undefined;
  return {
    state: {
      ownedEligibleGenerals,
      claimedTiers,
      totalTiers: tiersRaw.length,
      nextNum,
      nextTypeLabel,
      nextAmount,
      canClaim,
      allClaimed,
      tiers,
    },
    tiersRaw,
  };
}

async function buildResponse(
  tx: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  now: number,
): Promise<PremiumQuestStateResponse> {
  const lines: PremiumQuestLineState[] = [];
  for (const line of PremiumQuestLineIdSchema.options) {
    // P2-10：state 视图按拥有 22 同源族过滤明月线可见性/开放态（原版 checkMingyue，PremiumUI.cs:4933-4944；
    // doHaveGeneral 同源更高 form 归一口径见 PremiumUI.cs:5760-5792，origin 22 族 = 22/211）。
    if (line === 'mingyue' && !(await playerHasGeneralFamily(repos, playerId, MINGYUE_REQUIRED_TEMPLATE))) {
      continue;
    }
    lines.push(await buildLineState(tx, repos, tables, data, playerId, line));
  }
  const { state: purpleMilestone } = await buildPurpleMilestoneWithTables(tx, repos, tables, data, playerId);
  return { serverTime: now, lines, purpleMilestone };
}

async function loadData(ctx: PremiumQuestsCtx): Promise<Wp9HeroSystemsTablesData> {
  return loadWp9Tables(ctx.tables.dir);
}

export async function getPremiumQuestState(
  ctx: PremiumQuestsCtx,
  playerId: string,
): Promise<PremiumQuestStateResponse> {
  const data = await loadData(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    return buildResponse(tx, repos, ctx.tables, data, playerId, now);
  });
}

export async function advancePremiumQuest(
  ctx: PremiumQuestsCtx,
  playerId: string,
  lineInput: string,
): Promise<PremiumQuestActionResponse> {
  const line = PremiumQuestLineIdSchema.parse(lineInput);
  const data = await loadData(ctx);
  const def = resolveLineDef(data, ctx.tables, line);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    if (line === 'mingyue') await requireMingyueUnlocked(repos, ctx.tables, playerId);
    const rawProgress = await readProgress(repos, playerId, def.questId);
    const step = Math.min(rawProgress, def.steps.length);
    if (step >= def.steps.length) {
      throw appError('EVENT_ALREADY_CLAIMED', '任务线已完成，不可重复领取');
    }
    const row = def.steps[step]!;
    const claimKey = `${line}:${row.id}`;
    if (await hasClaim(tx, playerId, PREMIUM_CLAIM_KIND_LINE, claimKey)) {
      throw appError('EVENT_ALREADY_CLAIMED', '该步骤已完成领取，不可重复领取');
    }
    await deductAdvanceRequirement(repos, ctx.tables, playerId, player, line, row, now);
    await reserveClaim(tx, playerId, PREMIUM_CLAIM_KIND_LINE, claimKey, now, { goldPaid: false });
    const rewards = await settleRowRewards(repos, ctx.tables, playerId, row, now);
    const nextStep = step + 1;
    await writeProgress(repos, playerId, def.questId, nextStep, nextStep >= def.steps.length, now);
    const state = await buildResponse(tx, repos, ctx.tables, data, playerId, now);
    return PremiumQuestActionResponseSchema.parse({
      line,
      step: nextStep,
      completed: nextStep >= def.steps.length,
      goldSpent: 0,
      rewards,
      state,
    });
  });
}

export async function payPremiumQuestWithGold(
  ctx: PremiumQuestsCtx,
  playerId: string,
  lineInput: string,
): Promise<PremiumQuestActionResponse> {
  const line = PremiumQuestLineIdSchema.parse(lineInput);
  const data = await loadData(ctx);
  const def = resolveLineDef(data, ctx.tables, line);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    if (line === 'mingyue') await requireMingyueUnlocked(repos, ctx.tables, playerId);
    const rawProgress = await readProgress(repos, playerId, def.questId);
    const step = Math.min(rawProgress, def.steps.length);
    if (step >= def.steps.length) {
      throw appError('EVENT_ALREADY_CLAIMED', '任务线已完成，不可重复领取');
    }
    const row = def.steps[step]!;
    const claimKey = `${line}:${row.id}`;
    if (row.gold_cost === undefined || row.gold_cost <= 0) {
      throw appError('PREREQUISITE_NOT_MET', '该步骤原表未配置元宝价格，不支持元宝领取');
    }
    const goldCost = Math.floor(row.gold_cost);
    // ref: js-origin/source/Assembly-CSharp/PremiumUI.cs:5854（明月 VIPLEVEL>=3）/ :3443、:3457（赵云 VIPLEVEL>=5）
    const vipLevel = ctx.vipConfig ? ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth) : player.vipLevel;
    const requiredVip = PREMIUM_GOLD_REQUIRED_VIP[line];
    if (vipLevel < requiredVip) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `元宝直领需要 VIP${requiredVip}（当前 VIP${vipLevel}）`,
      );
    }
    if (await hasClaim(tx, playerId, PREMIUM_CLAIM_KIND_LINE, claimKey)) {
      throw appError('EVENT_ALREADY_CLAIMED', '该步骤已完成领取，不可重复领取');
    }
    if (player.gold < goldCost) {
      throw appError('INSUFFICIENT_RESOURCES', `元宝不足（需要 ${goldCost}，当前 ${player.gold}）`);
    }
    await reserveClaim(tx, playerId, PREMIUM_CLAIM_KIND_LINE, claimKey, now, { goldPaid: true });
    await repos.players.update(playerId, { gold: player.gold - goldCost, updatedAt: now });
    await repos.p97Consume.recordGold(playerId, {
      amount: goldCost,
      productKind: 'premium_quest_gold',
      productRefId: String(row.id),
      idempotencyKey: `premium_quest_gold:${playerId}:${line}:${row.id}`,
      now,
    });
    const rewards = await settleRowRewards(repos, ctx.tables, playerId, row, now);
    const nextStep = step + 1;
    await writeProgress(repos, playerId, def.questId, nextStep, nextStep >= def.steps.length, now);
    const state = await buildResponse(tx, repos, ctx.tables, data, playerId, now);
    return PremiumQuestActionResponseSchema.parse({
      line,
      step: nextStep,
      completed: nextStep >= def.steps.length,
      goldSpent: goldCost,
      rewards,
      state,
    });
  });
}

/**
 * P-04 紫将奖池：单字段 purple_gen_award 0..3，每次只领下一档 num；
 * 资格 N = 拥有橙将及以上（quality GOLD/RED/GOD，原版 color>=4）的武将数量，N >= num 可领。
 * P2-15：里程碑为账号级，不隶属 mingyue/zhaoyun 任何一线，不解析 line、不读/写任务线进度；
 * 兼容路由 POST /premium-quests/:line/claim 传入的 line 被忽略。
 */
export async function claimPremiumPurple(
  ctx: PremiumQuestsCtx,
  playerId: string,
): Promise<PremiumQuestActionResponse> {
  const data = await loadData(ctx);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const { state: milestone, tiersRaw } = await buildPurpleMilestoneWithTables(
      tx,
      repos,
      ctx.tables,
      data,
      playerId,
    );
    if (milestone.allClaimed) {
      throw appError('EVENT_ALREADY_CLAIMED', '紫将里程碑奖励已全部领取，不可重复领取');
    }
    const nextTier = tiersRaw.find((tier) => tier.num > milestone.claimedTiers);
    if (!nextTier) {
      throw appError('EVENT_ALREADY_CLAIMED', '紫将里程碑奖励已全部领取，不可重复领取');
    }
    if (milestone.ownedEligibleGenerals < nextTier.num) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `拥有橙将及以上武将 ${milestone.ownedEligibleGenerals} 名，领取第 ${nextTier.num} 档需要 ${nextTier.num} 名`,
      );
    }
    if (await hasClaim(tx, playerId, PREMIUM_CLAIM_KIND_PURPLE, String(nextTier.num))) {
      throw appError('EVENT_ALREADY_CLAIMED', '该档紫将里程碑奖励已领取，不可重复领取');
    }
    await reserveClaim(tx, playerId, PREMIUM_CLAIM_KIND_PURPLE, String(nextTier.num), now, {});
    const resolved = resolveTreasureReward(nextTier.type, nextTier.amount);
    if (!resolved.ok) {
      throw appError('INTERNAL_ERROR', `紫将里程碑第 ${nextTier.num} 档奖励类型尚未映射：${resolved.reason}`);
    }
    const applied = await applyQuestRewardGrant(repos, ctx.tables, playerId, resolved.grant, now);
    await repos.wp7.currencies.add(playerId, PURPLE_GEN_AWARD_FIELD, 1, now);
    const state = await buildResponse(tx, repos, ctx.tables, data, playerId, now);
    const after = state.purpleMilestone;
    // 响应 schema 保持兼容：line 固定占位（账号级里程碑不隶属任务线）；step/completed 取里程碑语义
    // （step=已领档位数，completed=全部档位领完），不再读取任务线进度。
    return PremiumQuestActionResponseSchema.parse({
      line: 'mingyue',
      step: after.claimedTiers,
      completed: after.allClaimed,
      goldSpent: 0,
      rewards: [applied.reward],
      state,
    });
  });
}
