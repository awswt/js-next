/**
 * T7-C2 63 好友详情/装备/成就查看 · 前端测试（#9-#13）。
 * 断言依据：PHASE-7-TASK-LIST.md §四 T7-C2 7. 前先红后绿测试清单 3252-3257 行、
 * 弹窗规格 3200-3237 行、接口 Schema 3084-3125 行。
 *
 * 环境无 jsdom / testing-library（沿用仓库「不引入新依赖」口径），
 * 本文件内置一个最小 React 渲染调度器（vi.hoisted），直接调用组件函数、
 * 真实执行 useState/useEffect/useMemo/useRef/useSyncExternalStore 与按钮 onClick，
 * 对返回的宿主树做 textContent 与 data-testid 断言。
 */
import { createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  InspectGeneralsResponse,
  InspectHonorResponse,
  InspectOverviewResponse,
  InspectSpiritTechResponse,
} from '@js/shared';
import { InspectPlayerModal } from '../ui/wave7/InspectPlayerModal';
import { Wave7cOverlays } from '../ui/wave7/Wave7cOverlays';
import { useWave7cOverlayStore } from '../ui/wave7/wave7c-overlay-store';
import { FriendCardView } from '../ui/panels/wp14b/FriendCardView';

/* ------------------------------ 最小 React 调度器 ------------------------------ */

const mini = vi.hoisted(() => {
  interface HookSlot {
    kind: string;
    value?: unknown;
    deps?: unknown[];
    cleanup?: unknown;
    current?: unknown;
  }
  interface Instance {
    hooks: HookSlot[];
    pending: Array<{ slot: HookSlot; fn: () => unknown }>;
  }
  let instances = new Map<string, Instance>();
  let current: { inst: Instance; cursor: number } | null = null;
  let dirty = false;
  let rootElement: unknown = null;
  let currentTree: unknown[] = [];

  function getSlot(kind: string): HookSlot {
    if (!current) throw new Error('hook called outside render');
    const index = current.cursor++;
    let slot = current.inst.hooks[index];
    if (!slot) {
      slot = { kind };
      current.inst.hooks[index] = slot;
    }
    return slot;
  }

  function depsChanged(slot: HookSlot, deps?: unknown[]): boolean {
    if (!('deps' in slot) || !deps || !slot.deps) return true;
    if (deps.length !== slot.deps.length) return true;
    return deps.some((value, index) => !Object.is(value, slot.deps![index]));
  }

  const hooks = {
    useState(initial: unknown) {
      const slot = getSlot('state');
      if (!('value' in slot)) slot.value = typeof initial === 'function' ? (initial as () => unknown)() : initial;
      const setState = (next: unknown) => {
        const prev = slot.value;
        const value = typeof next === 'function' ? (next as (p: unknown) => unknown)(prev) : next;
        if (Object.is(prev, value)) return;
        slot.value = value;
        dirty = true;
      };
      return [slot.value, setState];
    },
    useRef(initial: unknown) {
      const slot = getSlot('ref');
      if (!('current' in slot)) slot.current = initial;
      return slot;
    },
    useMemo(factory: () => unknown, deps?: unknown[]) {
      const slot = getSlot('memo');
      if (depsChanged(slot, deps)) {
        slot.value = factory();
        slot.deps = deps ? [...deps] : undefined;
      }
      return slot.value;
    },
    useCallback(fn: unknown, deps?: unknown[]) {
      return hooks.useMemo(() => fn, deps);
    },
    useEffect(fn: () => unknown, deps?: unknown[]) {
      const slot = getSlot('effect');
      if (depsChanged(slot, deps)) {
        slot.deps = deps ? [...deps] : undefined;
        current!.inst.pending.push({ slot, fn });
      }
    },
    useSyncExternalStore(_subscribe: unknown, getSnapshot: () => unknown) {
      return getSnapshot();
    },
    useContext(context: unknown) {
      if (!context || typeof context !== 'object') return undefined;
      const ctx = context as { _currentValue?: unknown };
      return ctx._currentValue;
    },
    useDebugValue() {},
  };

  function expand(node: unknown, path: string): unknown[] {
    if (node === null || node === undefined || typeof node === 'boolean') return [];
    if (typeof node === 'string' || typeof node === 'number') return [{ kind: 'text', text: String(node) }];
    if (Array.isArray(node)) return node.flatMap((child, i) => expand(child, `${path}.${i}`));
    if (typeof node !== 'object') return [];
    const element = node as { type?: unknown; props?: Record<string, unknown> };
    const type = element.type;
    const props = element.props ?? {};
    if (type === Symbol.for('react.fragment')) return expand(props.children, `${path}#f`);
    if (typeof type === 'string') {
      return [{ kind: 'host', tag: type, props, children: expand(props.children, `${path}>${type}`) }];
    }
    if (typeof type === 'function') {
      const instPath = `${path}:${(type as { name?: string }).name || 'component'}`;
      let inst = instances.get(instPath);
      if (!inst) {
        inst = { hooks: [], pending: [] };
        instances.set(instPath, inst);
      }
      const prev = current;
      current = { inst, cursor: 0 };
      let out: unknown;
      try {
        out = (type as (p: Record<string, unknown>) => unknown)(props);
      } finally {
        current = prev;
      }
      return expand(out, instPath);
    }
    if (type && typeof type === 'object') {
      const typeObj = type as { render?: unknown; type?: unknown };
      const renderFn =
        typeof typeObj.render === 'function'
          ? (typeObj.render as (p: Record<string, unknown>, ref: unknown) => unknown)
          : typeof typeObj.type === 'function'
            ? (typeObj.type as (p: Record<string, unknown>, ref: unknown) => unknown)
            : null;
      if (renderFn) {
        const instPath = `${path}:${renderFn.name || 'forward-ref'}`;
        let inst = instances.get(instPath);
        if (!inst) {
          inst = { hooks: [], pending: [] };
          instances.set(instPath, inst);
        }
        const prev = current;
        current = { inst, cursor: 0 };
        let out: unknown;
        try {
          out = renderFn(props, null);
        } finally {
          current = prev;
        }
        return expand(out, instPath);
      }
    }
    return [];
  }

  function flushEffects() {
    const queue: Array<{ slot: HookSlot; fn: () => unknown }> = [];
    instances.forEach((inst) => {
      if (inst.pending.length > 0) {
        queue.push(...inst.pending);
        inst.pending = [];
      }
    });
    for (const item of queue) {
      if (typeof item.slot.cleanup === 'function') (item.slot.cleanup as () => void)();
      const cleanup = item.fn();
      item.slot.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
    }
  }

  function renderLoop(): unknown[] {
    let guard = 0;
    while (dirty && guard < 40) {
      dirty = false;
      currentTree = expand(rootElement, 'root');
      flushEffects();
      guard++;
    }
    return currentTree;
  }

  function mount(element: unknown): unknown[] {
    instances = new Map();
    current = null;
    dirty = false;
    rootElement = element;
    currentTree = [];
    dirty = true;
    return renderLoop();
  }

  interface HostNode {
    kind: 'host';
    tag: string;
    props: Record<string, unknown>;
    children: unknown[];
  }

  function walkHost(nodes: unknown[], visit: (node: HostNode) => void) {
    for (const raw of nodes) {
      const node = raw as { kind?: string; children?: unknown[] };
      if (node.kind === 'host') {
        visit(raw as HostNode);
        walkHost(node.children ?? [], visit);
      }
    }
  }

  function findByTestId(nodes: unknown[], testid: string): HostNode | null {
    let found: HostNode | null = null;
    walkHost(nodes, (node) => {
      if (!found && node.props['data-testid'] === testid) found = node;
    });
    return found;
  }

  function textOf(nodes: unknown[]): string {
    let out = '';
    const walk = (list: unknown[]) => {
      for (const raw of list) {
        const node = raw as { kind: string; text?: string; children?: unknown[] };
        if (node.kind === 'text') out += node.text ?? '';
        else if (node.kind === 'host') walk(node.children ?? []);
      }
    };
    walk(nodes);
    return out;
  }

  async function flush(): Promise<unknown[]> {
    for (let i = 0; i < 30; i++) {
      if (dirty) renderLoop();
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (dirty) continue;
      await Promise.resolve();
      if (!dirty) break;
    }
    if (dirty) renderLoop();
    return currentTree;
  }

  function click(testid: string): unknown[] {
    const node = findByTestId(currentTree, testid);
    if (!node) throw new Error(`testid not found: ${testid}`);
    const handler = node.props.onClick;
    if (typeof handler !== 'function') throw new Error(`no onClick on: ${testid}`);
    (handler as (event: unknown) => void)({ stopPropagation() {}, preventDefault() {}, target: {}, currentTarget: {} });
    return renderLoop();
  }

  return {
    ...hooks,
    mount,
    flush,
    click,
    current: () => currentTree,
    text: (nodes?: unknown[]) => textOf(nodes ?? currentTree),
    find: (testid: string, nodes?: unknown[]) => findByTestId(nodes ?? currentTree, testid),
  };
});

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const reactDefault = (actual.default ?? actual) as Record<string, unknown>;
  return {
    ...actual,
    useState: mini.useState,
    useEffect: mini.useEffect,
    useLayoutEffect: mini.useEffect,
    useRef: mini.useRef,
    useMemo: mini.useMemo,
    useCallback: mini.useCallback,
    useSyncExternalStore: mini.useSyncExternalStore,
    useContext: mini.useContext,
    useDebugValue: mini.useDebugValue,
    default: { ...reactDefault, ...mini },
  };
});

const apiMocks = vi.hoisted(() => ({
  overview: vi.fn(),
  generals: vi.fn(),
  spiritTech: vi.fn(),
  honor: vi.fn(),
}));

vi.mock('../net/wave7-inspect-api', () => ({
  wave7InspectApi: apiMocks,
}));

// lucide-react 为 node_modules 外部化依赖，其内部原生 import react 会绕过 vi.mock('react')，
// 在无 react-dom 调度器的测试环境里触发真实 hooks 调用，这里替换为纯占位组件。
vi.mock('lucide-react', () => {
  const icon = () => null;
  return new Proxy<Record<string, unknown>>(
    {},
    {
      get: (_target, prop) => (prop === 'then' ? undefined : icon),
      has: () => true,
    },
  );
});

// zustand 的 create 同样在外部化依赖里原生调用 react 的 useSyncExternalStore，
// 这里用纯 JS 迷你 store（复用上面的 mini.useSyncExternalStore）替代 create。
vi.mock('zustand', () => {
  const create = (
    initializer?: (set: (partial: unknown) => void, get: () => unknown) => unknown,
  ): unknown => {
    // zustand v5 柯里化写法：create<T>()(initializer)
    if (typeof initializer !== 'function') {
      return (init: (set: (partial: unknown) => void, get: () => unknown) => unknown) => create(init);
    }
    let state: unknown;
    const listeners = new Set<() => void>();
    const setState = (partial: unknown) => {
      const next = typeof partial === 'function' ? (partial as (s: unknown) => unknown)(state) : partial;
      if (next !== state && next !== undefined) {
        state = { ...(state as Record<string, unknown>), ...(next as Record<string, unknown>) };
        listeners.forEach((listener) => listener());
      }
    };
    const getState = () => state;
    state = initializer(setState, getState);
    const useBoundStore = (selector?: (s: unknown) => unknown) => {
      const select = selector ?? ((s: unknown) => s);
      return mini.useSyncExternalStore(
        () => () => {},
        () => select(getState()),
      );
    };
    Object.assign(useBoundStore, {
      getState,
      setState,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    });
    return useBoundStore;
  };
  return { create, default: create };
});

/* --------------------------------- 测试夹具 --------------------------------- */

// ref: PHASE-7-TASK-LIST.md §四 T7-C2 3200-3237 行 + 接口 Schema 3084-3125 行
const NOW = 1_800_000_000_000;

function makeOverview(over: Partial<InspectOverviewResponse> = {}): InspectOverviewResponse {
  return {
    playerId: 'p-1',
    name: '云游剑客',
    level: 37,
    combatPower: 98765,
    arenaRank: 7,
    brawlRank: 0,
    heroCounts: { blue: 1, purple: 1, orange: 1, total: 3 },
    formationTemplateId: '1',
    formationName: '天覆阵',
    formationHeroes: [
      {
        heroRowId: 'ph-gold',
        templateId: 'hero_gen_67',
        name: '关羽',
        level: 20,
        star: 5,
        slot: 0,
        qualityLabel: '金品',
        maxHp: 12345.6,
        atk: 2345.6,
        def: 1000.2,
        speed: 120.4,
      },
    ],
    spiritSummary: { unlocked: true, beastId: 2, name: '蛟龙', tier: 3, level: 12 },
    startech: 27,
    activeTitle: null,
    icon: 'hero_gen_67',
    ...over,
  };
}

function makeGenerals(over: Partial<InspectGeneralsResponse> = {}): InspectGeneralsResponse {
  return {
    playerId: 'p-1',
    formationName: '天覆阵',
    heroes: [
      {
        heroRowId: 'ph-gold',
        templateId: 'hero_gen_67',
        name: '关羽',
        level: 20,
        star: 5,
        quality: 'GOLD',
        qualityLabel: '金品',
        deployed: true,
        slot: 0,
        maxHp: 12345.6,
        atk: 2345.6,
        def: 1000.2,
        speed: 120.4,
        combatPower: 0,
        equipment: [
          {
            id: 'eq-1',
            name: '青龙偃月刀',
            qualityText: '传说',
            slotText: '武器',
            enhanceText: '强化 +7',
          },
        ],
        amulets: [
          {
            id: 'amu-1',
            name: '盘龙护符',
            qualityText: '史诗',
            rankText: '等阶 3',
            gems: [{ id: 'gem-1', name: '暴击宝石', qualityText: '传说', levelText: '等级 4' }],
          },
        ],
        runes: [{ id: 'rune-1', name: '5级伤害符石', levelText: '等级 6' }],
      },
      {
        heroRowId: 'ph-purple',
        templateId: 'hero_gen_95',
        name: '典韦',
        level: 15,
        star: 4,
        quality: 'PURPLE',
        qualityLabel: '紫品',
        deployed: false,
        slot: null,
        maxHp: 0,
        atk: 0,
        def: 0,
        speed: 0,
        combatPower: 0,
        equipment: [],
        amulets: [],
        runes: [],
      },
    ],
    ...over,
  };
}

function makeSpiritTech(over: Partial<InspectSpiritTechResponse> = {}): InspectSpiritTechResponse {
  return {
    playerId: 'p-1',
    spirit: {
      unlocked: true,
      beastId: 2,
      name: '蛟龙',
      tier: 3,
      level: 12,
      exp: 345,
      skills: [
        { slotIndex: 0, skillId: 1, name: '全军鼓舞', qualityText: '良品', typeLabel: '鼓舞' },
        { slotIndex: 2, skillId: 3, name: '再生神术', qualityText: '良品', typeLabel: '全体回血' },
      ],
    },
    techTree: [
      { techId: 'tech_military_atk', name: '兵器锻造', level: 5 },
      { techId: 'tech_military_def', name: '甲胄工艺', level: 2 },
    ],
    starSpiritNodes: [{ nodeId: 'spirit_qinglong', name: '青龙星灵', level: 4 }],
    ...over,
  };
}

function makeHonor(over: Partial<InspectHonorResponse> = {}): InspectHonorResponse {
  return {
    playerId: 'p-1',
    activeTitle: { titleId: 1, name: '天下第一' },
    titles: [
      {
        titleId: 1,
        name: '天下第一',
        desc: '赢得争霸赛冠军',
        acquired: true,
        equipped: true,
        claimedAt: NOW,
        timeLimitSec: 2592000,
      },
      {
        titleId: 4,
        name: '盖世英雄',
        desc: '获得亚军',
        acquired: true,
        equipped: false,
        claimedAt: NOW,
        timeLimitSec: 31536000,
      },
    ],
    ...over,
  };
}

function mountModal(playerId = 'p-1', initialName = '云游剑客') {
  return mini.mount(createElement(InspectPlayerModal, { playerId, initialName, onClose: vi.fn() }));
}

beforeEach(() => {
  vi.clearAllMocks();
  useWave7cOverlayStore.setState({ inspectTarget: null });
  apiMocks.overview.mockResolvedValue(makeOverview());
  apiMocks.generals.mockResolvedValue(makeGenerals());
  apiMocks.spiritTech.mockResolvedValue(makeSpiritTech());
  apiMocks.honor.mockResolvedValue(makeHonor());
});

/* --------------------------------- 用例 #9-#13 ------------------------------ */

describe('T7-C2 好友详情弹窗 UI（#9-#13）', () => {
  // ref: 任务卡 3253 行（#9）：默认总览页签拉取一次 overview，显示昵称/战力/阵型/上阵武将中文名，无称号不显示徽章
  it('#9 打开弹窗默认在总览页签并只拉取 overview 一次；未佩戴称号不显示称号徽章', async () => {
    mountModal();
    await mini.flush();

    expect(apiMocks.overview).toHaveBeenCalledTimes(1);
    expect(apiMocks.overview).toHaveBeenCalledWith('p-1');
    expect(apiMocks.generals).not.toHaveBeenCalled();
    expect(apiMocks.spiritTech).not.toHaveBeenCalled();
    expect(apiMocks.honor).not.toHaveBeenCalled();

    const text = mini.text();
    expect(text).toContain('云游剑客');
    expect(text).toContain('战力 98765');
    expect(text).toContain('天覆阵');
    expect(text).toContain('关羽');
    expect(text).toContain('金品');
    // ref: 任务卡 3201 行：拉到 overview 后标题显示「{name} 的名帖」
    expect(text).toContain('云游剑客 的名帖');
    // ref: 任务卡 3218 行：无 activeTitle 不显示称号徽章
    expect(mini.find('wave7-inspect-active-title')).toBeNull();
    // 5 个页签按钮均存在
    for (const key of ['overview', 'generals', 'star-tech', 'spirit', 'honor']) {
      expect(mini.find(`wave7-inspect-tab-${key}`), key).not.toBeNull();
    }
  });

  // ref: 任务卡 3254 行（#10）：点击武将装备懒加载一次，展示装备/护符/宝石，来回切换不重复请求
  it('#10 点击「武将装备」懒加载一次并展示装备/护符/宝石；切回再切不重复请求', async () => {
    mountModal();
    await mini.flush();

    mini.click('wave7-inspect-tab-generals');
    await mini.flush();

    expect(apiMocks.generals).toHaveBeenCalledTimes(1);
    expect(apiMocks.generals).toHaveBeenCalledWith('p-1');
    const text = mini.text();
    expect(text).toContain('青龙偃月刀');
    expect(text).toContain('武器');
    expect(text).toContain('强化 +7');
    expect(text).toContain('盘龙护符');
    expect(text).toContain('等阶 3');
    expect(text).toContain('暴击宝石');
    expect(text).toContain('等级 4');
    expect(text).toContain('5级伤害符石');
    expect(text).toContain('等级 6');
    expect(text).toContain('已上阵');
    expect(text).toContain('未上阵');

    mini.click('wave7-inspect-tab-overview');
    await mini.flush();
    mini.click('wave7-inspect-tab-generals');
    await mini.flush();

    expect(apiMocks.generals).toHaveBeenCalledTimes(1);
    expect(mini.text()).toContain('青龙偃月刀');
  });

  // ref: 任务卡 3255 行（#11）：灵兽与星灵科技共享一次 spirit-tech 拉取，中文名，无 spirit_/tech_ 原始键
  it('#11 灵兽与星灵科技共享一次拉取，分别渲染中文技能名与中文星灵/科技名', async () => {
    mountModal();
    await mini.flush();

    mini.click('wave7-inspect-tab-spirit');
    await mini.flush();
    expect(apiMocks.spiritTech).toHaveBeenCalledTimes(1);
    expect(apiMocks.spiritTech).toHaveBeenCalledWith('p-1');
    let text = mini.text();
    expect(text).toContain('蛟龙');
    expect(text).toContain('全军鼓舞');
    expect(text).toContain('再生神术');
    expect(text).toContain('鼓舞');
    expect(text).toContain('全体回血');
    expect(text).not.toMatch(/spirit_|tech_/);

    mini.click('wave7-inspect-tab-star-tech');
    await mini.flush();
    expect(apiMocks.spiritTech).toHaveBeenCalledTimes(1);
    text = mini.text();
    expect(text).toContain('兵器锻造');
    expect(text).toContain('甲胄工艺');
    expect(text).toContain('青龙星灵');
    expect(text).toContain('5 级');
    expect(text).toContain('4 级');
    expect(text).not.toMatch(/spirit_|tech_/);
  });

  // ref: 任务卡 3256 行（#12）：称号页签拉取 honor 并显示「当前佩戴称号：天下第一」与描述
  it('#12 点击「称号」拉取 honor 并显示当前佩戴称号与称号描述', async () => {
    mountModal();
    await mini.flush();

    mini.click('wave7-inspect-tab-honor');
    await mini.flush();
    expect(apiMocks.honor).toHaveBeenCalledTimes(1);
    expect(apiMocks.honor).toHaveBeenCalledWith('p-1');
    const text = mini.text();
    expect(text).toContain('当前佩戴称号：天下第一');
    expect(text).toContain('赢得争霸赛冠军');
    expect(text).toContain('盖世英雄');
    expect(text).toContain('获得亚军');
  });

  // ref: 任务卡 3256 行（#12 后半）：API 失败显示中文错误提示与「重试」按钮，点击重试后恢复
  it('#12b honor 接口失败显示中文错误提示与「重试」按钮，点击重试后成功渲染', async () => {
    apiMocks.honor.mockRejectedValueOnce(new Error('network down'));
    mountModal();
    await mini.flush();

    mini.click('wave7-inspect-tab-honor');
    await mini.flush();
    expect(mini.text()).toContain('暂时无法查看该玩家详情，请稍后再试');
    expect(mini.find('wave7-inspect-retry')).not.toBeNull();
    expect(apiMocks.honor).toHaveBeenCalledTimes(1);

    mini.click('wave7-inspect-retry');
    await mini.flush();
    expect(apiMocks.honor).toHaveBeenCalledTimes(2);
    const text = mini.text();
    expect(text).toContain('当前佩戴称号：天下第一');
    expect(text).toContain('赢得争霸赛冠军');
  });

  // ref: 任务卡 3257 行（#13）：好友卡「查看详情」写入 overlay store，挂载浮层打开对应玩家弹窗
  it('#13 好友卡「查看详情」写入 inspectTarget 并挂载浮层打开对应玩家弹窗', async () => {
    const card = {
      playerId: 'friend-1',
      name: '云游剑客',
      level: 37,
      reputation: 100,
      combatPower: 98765,
      friend: true,
      online: true,
      following: true,
      blocked: false,
    } as unknown as Parameters<typeof FriendCardView>[0]['card'];

    mini.mount(createElement(FriendCardView, { card, busyKey: null, onAction: vi.fn() }));
    expect(mini.text()).toContain('查看详情');
    expect(mini.find('wp14b-friend-inspect-friend-1')).not.toBeNull();

    mini.click('wp14b-friend-inspect-friend-1');
    expect(useWave7cOverlayStore.getState().inspectTarget).toEqual({
      playerId: 'friend-1',
      name: '云游剑客',
    });

    // 挂载全局浮层宿主（HudRoot 中 <Wave7cOverlays />）
    mini.mount(createElement(Wave7cOverlays));
    expect(mini.text()).toContain('云游剑客 的详情');
    await mini.flush();
    expect(mini.find('wave7-inspect-modal')).not.toBeNull();
    expect(apiMocks.overview).toHaveBeenCalledWith('friend-1');
    expect(mini.text()).toContain('云游剑客 的名帖');
  });
});
