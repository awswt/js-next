import { useMemo } from 'react';
import { BookOpen, Check, Compass, Flame, Lock, Shield, Sparkles, Swords } from 'lucide-react';
import { formatNumber } from '../../../lib/format';
import { formatTechBonusKind, formatTechBonusUnit, formatTechCategory } from '../../../lib/zh-labels';
import { SealButton, StatLine } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';

function pickTechNodeIcon(name: string, category: string) {
  if (/兵器|剑|刃|攻|战|军|兵/.test(name)) return <Swords size={15} aria-hidden="true" />;
  if (/甲|盾|护|防|城/.test(name)) return <Shield size={15} aria-hidden="true" />;
  if (/阵|谋|策/.test(name)) return <Compass size={15} aria-hidden="true" />;
  if (/火|焰|爆|雷|法|灵/.test(name)) return <Flame size={15} aria-hidden="true" />;
  if (category === 'military') return <Swords size={15} aria-hidden="true" />;
  if (category === 'spirit') return <Sparkles size={15} aria-hidden="true" />;
  return <BookOpen size={15} aria-hidden="true" />;
}

export interface TechTreeNodeDef {
  id: string;
  name: string;
  category: string;
  bonusKind: string;
  valuePerLevel: number;
  maxLevel: number;
  prerequisiteId?: string;
  levels: Array<{
    level: number;
    copperCost: number;
    requiredMainHallLevel: number;
    researchTimeSec: number;
  }>;
}

interface TechTreeCanvasProps {
  techDefs: readonly TechTreeNodeDef[];
  allTechDefs: readonly TechTreeNodeDef[];
  techLevels: Readonly<Record<string, number>>;
  selectedTechId: string | null;
  onSelectTech: (id: string) => void;
  busy: string | null;
  onResearch: (def: TechTreeNodeDef) => void;
}

interface PositionedNode {
  def: TechTreeNodeDef;
  col: number;
  row: number;
  x: number;
  y: number;
  tierLabel: string;
}

interface TreeEdge {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  lit: boolean;
  explicit: boolean;
}

const COL_GAP = 128;
const ROW_GAP = 76;
const PAD_X = 64;
const PAD_Y = 48;

function baseTierInfo(def: TechTreeNodeDef): { rank: number; label: string } {
  const reqHall = def.levels[0]?.requiredMainHallLevel ?? 1;
  if (reqHall <= 1) return { rank: 0, label: '启蒙 · 主城1级' };
  if (reqHall <= 2) return { rank: 1, label: '阵法 · 主城2级' };
  if (reqHall <= 20) return { rank: 2, label: '进阶 · 主城20级' };
  if (reqHall <= 40) return { rank: 3, label: '附魔 · 主城40级' };
  return { rank: 4, label: '宗师 · 主城200级' };
}

/** 将科技列表构建为带层级列与 SVG 树枝连线的可视化树布局。 */
function buildTreeLayout(
  defs: readonly TechTreeNodeDef[],
  techLevels: Readonly<Record<string, number>>,
) {
  const byId = new Map(defs.map((d) => [d.id, d]));

  // 1) 计算每个节点的逻辑深度（优先遵循 prerequisiteId，其次按主城解锁阶段分列）
  const rawRanks = new Map<string, number>();
  const rankLabels = new Map<number, string>();

  const computeRank = (def: TechTreeNodeDef, visiting = new Set<string>()): number => {
    const cached = rawRanks.get(def.id);
    if (cached !== undefined) return cached;
    if (visiting.has(def.id)) return 0;
    visiting.add(def.id);
    const base = baseTierInfo(def);
    let rank = base.rank;
    if (def.prerequisiteId && byId.has(def.prerequisiteId)) {
      const parentRank = computeRank(byId.get(def.prerequisiteId)!, visiting);
      rank = Math.max(rank, parentRank + 1);
    }
    rawRanks.set(def.id, rank);
    if (!rankLabels.has(rank)) {
      rankLabels.set(rank, def.prerequisiteId ? `高阶研习 · 第${rank + 1}重` : base.label);
    }
    return rank;
  };

  for (const def of defs) computeRank(def);

  // 2) 压缩空列，使树横向紧凑
  const distinctRanks = Array.from(new Set(rawRanks.values())).sort((a, b) => a - b);
  const rankToCol = new Map(distinctRanks.map((r, idx) => [r, idx]));

  const cols: TechTreeNodeDef[][] = distinctRanks.map(() => []);
  for (const def of defs) {
    const colIdx = rankToCol.get(rawRanks.get(def.id) ?? 0) ?? 0;
    cols[colIdx]!.push(def);
  }

  // 每列内按前置归属与名称排序，尽量让子节点贴近父节点
  const maxRows = Math.max(1, ...cols.map((c) => c.length));
  const canvasWidth = Math.max(360, PAD_X * 2 + Math.max(0, cols.length - 1) * COL_GAP + 48);
  const canvasHeight = Math.max(220, PAD_Y * 2 + Math.max(0, maxRows - 1) * ROW_GAP + 32);

  const nodes: PositionedNode[] = [];
  const nodeById = new Map<string, PositionedNode>();
  const colHeaders: Array<{ col: number; x: number; label: string }> = [];

  cols.forEach((colDefs, colIdx) => {
    const x = PAD_X + colIdx * COL_GAP;
    const rank = distinctRanks[colIdx]!;
    colHeaders.push({ col: colIdx, x, label: rankLabels.get(rank) ?? `第 ${colIdx + 1} 阶` });

    // 让子节点尽量居中对齐
    const totalColHeight = (colDefs.length - 1) * ROW_GAP;
    const startY = Math.max(PAD_Y, (canvasHeight - totalColHeight) / 2);
    colDefs.forEach((def, rowIdx) => {
      const y = startY + rowIdx * ROW_GAP;
      const node: PositionedNode = {
        def,
        col: colIdx,
        row: rowIdx,
        x,
        y,
        tierLabel: rankLabels.get(rank) ?? `第 ${colIdx + 1} 阶`,
      };
      nodes.push(node);
      nodeById.set(def.id, node);
    });
  });

  // 3) 构建树枝连线：显式前置直接连线；相邻阶层无显式前置的节点挂接到上一阶主干节点
  const edges: TreeEdge[] = [];
  for (const node of nodes) {
    if (node.def.prerequisiteId && nodeById.has(node.def.prerequisiteId)) {
      const parent = nodeById.get(node.def.prerequisiteId)!;
      const parentLit = (techLevels[parent.def.id] ?? 0) > 0;
      edges.push({
        key: `pre:${parent.def.id}->${node.def.id}`,
        x1: parent.x,
        y1: parent.y,
        x2: node.x,
        y2: node.y,
        lit: parentLit,
        explicit: true,
      });
    } else if (node.col > 0) {
      const prevColNodes = nodes.filter((n) => n.col === node.col - 1);
      if (prevColNodes.length > 0) {
        // 连接到上一列中垂直距离最近的树干节点，形成自然树状分支
        let nearest = prevColNodes[0]!;
        let bestDist = Math.abs(nearest.y - node.y);
        for (const cand of prevColNodes) {
          const dist = Math.abs(cand.y - node.y);
          if (dist < bestDist) {
            bestDist = dist;
            nearest = cand;
          }
        }
        const parentLit = (techLevels[nearest.def.id] ?? 0) > 0;
        edges.push({
          key: `tier:${nearest.def.id}->${node.def.id}`,
          x1: nearest.x,
          y1: nearest.y,
          x2: node.x,
          y2: node.y,
          lit: parentLit,
          explicit: false,
        });
      }
    }
  }

  return { nodes, edges, colHeaders, canvasWidth, canvasHeight };
}

export function TechTreeCanvas({
  techDefs,
  allTechDefs,
  techLevels,
  selectedTechId,
  onSelectTech,
  busy,
  onResearch,
}: TechTreeCanvasProps) {
  const allById = useMemo(() => new Map(allTechDefs.map((d) => [d.id, d])), [allTechDefs]);
  const layout = useMemo(() => buildTreeLayout(techDefs, techLevels), [techDefs, techLevels]);

  const selected =
    techDefs.find((d) => d.id === selectedTechId) ??
    techDefs[0] ??
    null;

  const selectedLevel = selected ? (techLevels[selected.id] ?? 0) : 0;
  const selectedNext = selected
    ? selected.levels.find((item) => item.level === selectedLevel + 1)
    : undefined;
  const selectedPrereq = selected?.prerequisiteId ? allById.get(selected.prerequisiteId) : undefined;
  const prereqMet = !selectedPrereq || (techLevels[selectedPrereq.id] ?? 0) > 0;

  return (
    <div
      data-testid="tech-tree-canvas-root"
      className="grid min-h-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_210px] lg:grid-cols-[minmax(0,1fr)_240px]"
    >
      {/* 左侧可拖滑树状画布（隐藏原生白角滚条，触屏直接平移） */}
      <div
        data-testid="tech-tree-graph"
        className="scrollbar-none relative min-h-[180px] min-w-0 overflow-auto touch-pan-x touch-pan-y rounded-xl border border-gold-300/20 bg-[radial-gradient(ellipse_at_24%_30%,rgba(244,211,130,0.09),rgba(8,14,28,0.82)_68%)] pb-4"
      >
        <div
          className="relative"
          style={{ width: `${layout.canvasWidth}px`, height: `${layout.canvasHeight}px` }}
        >
          {/* 阶段列标题 */}
          {layout.colHeaders.map((header) => (
            <div
              key={header.col}
              className="pointer-events-none absolute top-1.5 -translate-x-1/2 whitespace-nowrap rounded-full border border-gold-300/20 bg-ink-950/75 px-2 py-0.5 text-[10px] font-medium text-gold-200/85"
              style={{ left: `${header.x}px` }}
            >
              {header.label}
            </div>
          ))}

          {/* SVG 树枝连线 */}
          <svg
            aria-hidden="true"
            width={layout.canvasWidth}
            height={layout.canvasHeight}
            className="pointer-events-none absolute inset-0"
          >
            {layout.edges.map((edge) => {
              const midX = (edge.x1 + edge.x2) / 2;
              const d = `M ${edge.x1} ${edge.y1} C ${midX} ${edge.y1}, ${midX} ${edge.y2}, ${edge.x2} ${edge.y2}`;
              return (
                <path
                  key={edge.key}
                  d={d}
                  fill="none"
                  stroke={
                    edge.lit
                      ? 'rgba(244, 211, 130, 0.85)'
                      : edge.explicit
                        ? 'rgba(244, 211, 130, 0.42)'
                        : 'rgba(164, 190, 224, 0.24)'
                  }
                  strokeWidth={edge.lit ? 2.4 : edge.explicit ? 1.8 : 1.3}
                  strokeDasharray={edge.explicit || edge.lit ? undefined : '4 3'}
                />
              );
            })}
          </svg>

          {/* 科技树节点 */}
          {layout.nodes.map((node) => {
            const level = techLevels[node.def.id] ?? 0;
            const maxed = level >= node.def.maxLevel;
            const prereqDef = node.def.prerequisiteId ? allById.get(node.def.prerequisiteId) : undefined;
            const locked = Boolean(prereqDef && (techLevels[prereqDef.id] ?? 0) <= 0);
            const isSelected = selected?.id === node.def.id;

            return (
              <button
                key={node.def.id}
                type="button"
                data-testid={`tech-node-${node.def.id}`}
                aria-pressed={isSelected}
                onClick={() => onSelectTech(node.def.id)}
                style={{ left: `${node.x}px`, top: `${node.y}px` }}
                className={`group absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center ${FOCUS_RING}`}
              >
                <span
                  className={`relative flex h-10 w-10 items-center justify-center rounded-full border text-[11px] font-bold transition-transform duration-150 ${
                    maxed
                      ? 'border-jade-300 bg-jade-500/25 text-jade-200 shadow-[0_0_16px_rgba(95,213,188,0.45)]'
                      : level > 0
                        ? 'border-gold-300 bg-gold-400/25 text-gold-100 shadow-[0_0_14px_rgba(244,211,130,0.4)]'
                        : locked
                          ? 'border-white/15 bg-ink-950/80 text-mist-400'
                          : 'border-gold-300/45 bg-ink-900/85 text-gold-200 hover:border-gold-200'
                  } ${isSelected ? 'scale-110 ring-2 ring-gold-200 ring-offset-2 ring-offset-ink-950' : ''}`}
                >
                  {maxed ? (
                    <Check size={16} aria-hidden="true" />
                  ) : locked ? (
                    <Lock size={14} aria-hidden="true" />
                  ) : level > 0 ? (
                    `Lv.${level}`
                  ) : (
                    pickTechNodeIcon(node.def.name, node.def.category)
                  )}
                  <span className="absolute -bottom-1.5 rounded-full border border-white/15 bg-ink-950/95 px-1.5 text-[9px] font-semibold tabular-nums text-gold-200">
                    {level}/{node.def.maxLevel}
                  </span>
                </span>
                <span className="mt-2 max-w-[92px] truncate rounded bg-ink-950/75 px-1.5 py-px text-[11px] font-semibold text-mist-100 [text-shadow:0_1px_4px_rgba(4,10,22,0.95)]">
                  {node.def.name}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 右侧常驻科技详情与研习操作区 */}
      <aside
        aria-label="当前科技详情"
        data-testid="tech-tree-side-panel"
        className="relative flex min-h-0 flex-col justify-between rounded-xl border border-gold-300/20 bg-ink-950/55 p-2.5"
      >
        {selected ? (
          <>
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-2">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="truncate font-display text-[16px] font-semibold text-gold-100">
                  {selected.name}
                </h3>
                <span className="shrink-0 rounded-full bg-gold-300/15 px-2 py-0.5 text-[10px] font-semibold text-gold-200">
                  {formatTechCategory(selected.category)}
                </span>
              </div>

              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-jade-400 to-gold-200"
                  style={{ width: `${(selectedLevel / selected.maxLevel) * 100}%` }}
                />
              </div>

              <div className="mt-2 space-y-0.5">
                <StatLine
                  label="当前等级"
                  value={`Lv.${selectedLevel} / ${selected.maxLevel}`}
                  className="py-1"
                />
                <StatLine
                  label="每级加成"
                  value={`${formatTechBonusKind(selected.bonusKind)} +${selected.valuePerLevel}${formatTechBonusUnit(selected.bonusKind)}`}
                  className="py-1"
                />
                <StatLine
                  label="当前总加成"
                  value={`+${selectedLevel * selected.valuePerLevel}${formatTechBonusUnit(selected.bonusKind)}`}
                  className="py-1"
                />
                {selectedPrereq ? (
                  <StatLine
                    label="前置科技"
                    value={`${selectedPrereq.name}${prereqMet ? '（已达成）' : '（未研习）'}`}
                    className="py-1"
                  />
                ) : null}
                {selectedNext ? (
                  <>
                    <StatLine
                      label="下级消耗"
                      value={`铜钱 ${formatNumber(selectedNext.copperCost)}`}
                      className="py-1"
                    />
                    <StatLine
                      label="主城要求"
                      value={`主城 ${selectedNext.requiredMainHallLevel} 级 · ${selectedNext.researchTimeSec}s`}
                      className="py-1"
                    />
                  </>
                ) : (
                  <div className="pt-1 text-[12px] font-semibold text-jade-300">已研习至满级</div>
                )}
              </div>
            </div>

            <div className="shrink-0 pt-2">
              <SealButton
                variant="primary"
                className="w-full"
                loading={busy === `tech:${selected.id}`}
                disabled={busy !== null || !selectedNext || !prereqMet}
                onClick={() => onResearch(selected)}
              >
                <Sparkles size={15} aria-hidden="true" />
                {!selectedNext
                  ? '已满级'
                  : !prereqMet
                    ? '需先研习前置'
                    : `研习 · ${formatNumber(selectedNext.copperCost)} 铜钱`}
              </SealButton>
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center text-[12px] text-mist-300">
            点选左侧科技树节点查看详情
          </div>
        )}
      </aside>
    </div>
  );
}
