/**
 * P9.7 WP21 character creation configuration, deterministic random names and
 * login/welcome announcements backed by the original create_namess/create_eventss rows.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  P97CreationConfigSchema,
  createSeededRng,
  type P97CreationAnnouncement,
  type P97CreationAnnouncementSegment,
  type P97CreationConfig,
  type P97CreationWelcomeResponse,
  type P97CreateEventRow,
  type P97RandomNamesResponse,
} from '@js/shared';
import { SERVER_ROOT } from '../config/table-loader.js';
import type { PlayerRow } from '../db/schema.js';
import { appError } from '../lib/errors.js';

const CONFIG_CACHE = new Map<string, Promise<P97CreationConfig>>();
const COLOR_TOKEN = /#c=([0-9a-fA-F]{6})/g;

async function resolveCreationConfigPath(tablesDir: string): Promise<string> {
  const candidates = [
    path.join(tablesDir, 'p97-creation.json'),
    path.resolve(SERVER_ROOT, '../../data/tables/seed/p97-creation.json'),
  ];
  for (const candidate of candidates) {
    try {
      await readFile(candidate, 'utf8');
      return candidate;
    } catch {
      // try the next configured location
    }
  }
  throw appError('INTERNAL_ERROR', '未找到 WP21 创角配置表 p97-creation.json');
}

export function loadP97CreationConfig(tablesDir: string): Promise<P97CreationConfig> {
  const cached = CONFIG_CACHE.get(tablesDir);
  if (cached) return cached;
  const pending = resolveCreationConfigPath(tablesDir)
    .then(async (file) => P97CreationConfigSchema.parse(JSON.parse(await readFile(file, 'utf8')) as unknown))
    .catch((error: unknown) => {
      CONFIG_CACHE.delete(tablesDir);
      throw error;
    });
  CONFIG_CACHE.set(tablesDir, pending);
  return pending;
}

export function pickRandomCreationNames(
  config: P97CreationConfig,
  count: number,
  seed: number,
): P97RandomNamesResponse {
  const pool = config.tables.create_namess
    .map((row) => row.cname)
    .filter((name, index, all) => name.length > 0 && all.indexOf(name) === index);
  const target = Math.min(Math.max(1, Math.floor(count)), pool.length);
  const rng = createSeededRng(seed >>> 0);
  for (let index = 0; index < target; index += 1) {
    const swapIndex = index + Math.floor(rng.next() * (pool.length - index));
    const current = pool[index];
    const picked = pool[swapIndex];
    if (current !== undefined && picked !== undefined) {
      pool[index] = picked;
      pool[swapIndex] = current;
    }
  }
  return {
    names: pool.slice(0, target),
    total: 319,
    source: 'create_namess',
  };
}

function fnv1a32(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function weightedCreationEvent(
  rows: readonly P97CreateEventRow[],
  seedKey: string,
): P97CreateEventRow | null {
  const weighted = rows
    .filter((row) => row.rate > 0)
    .slice()
    .sort((a, b) => a.id - b.id);
  const total = weighted.reduce((sum, row) => sum + row.rate, 0);
  if (total <= 0) return null;
  let cursor = fnv1a32(seedKey) % total;
  for (const row of weighted) {
    if (cursor < row.rate) return row;
    cursor -= row.rate;
  }
  return weighted[weighted.length - 1] ?? null;
}

export function parseCreationEventTemplate(
  rawTemplate: string,
  playerName: string,
): { text: string; segments: P97CreationAnnouncementSegment[] } {
  const template = rawTemplate.trim();
  const segments: P97CreationAnnouncementSegment[] = [];
  let color: string | null = null;
  let lastIndex = 0;
  let hasVisibleChunk = false;
  const push = (text: string) => {
    const normalized = text.replace(/\s+/g, ' ');
    if (!normalized) return;
    segments.push({ text: normalized, color });
    hasVisibleChunk = true;
  };

  for (const match of template.matchAll(COLOR_TOKEN)) {
    const matchIndex = match.index ?? 0;
    push(template.slice(lastIndex, matchIndex));
    color = `#${match[1]!.toLowerCase()}`;
    lastIndex = matchIndex + match[0].length;
  }
  push(template.slice(lastIndex));

  const prefix: P97CreationAnnouncementSegment = {
    text: playerName,
    color: hasVisibleChunk ? null : color,
  };
  const withSubject = [prefix, ...segments].filter((segment) => segment.text.length > 0);
  return {
    text: withSubject.map((segment) => segment.text).join(''),
    segments: withSubject,
  };
}

export function selectCreationAnnouncements(
  rows: readonly P97CreateEventRow[],
  playerId: string,
  dateKey: string,
): P97CreateEventRow[] {
  const ordered = rows.slice().sort((a, b) => a.id - b.id);
  const guaranteed = ordered.find((row) => row.rate >= 100) ?? ordered[0];
  const candidates = ordered.filter((row) => row.id !== guaranteed?.id);
  const selected = guaranteed ? [guaranteed] : [];
  const bonus = weightedCreationEvent(candidates, `${playerId}|${dateKey}|announcement`);
  if (bonus) selected.push(bonus);
  return selected;
}

export async function getCreationWelcomeEvent(
  tablesDir: string,
  player: Pick<PlayerRow, 'id' | 'name'>,
  now: number,
): Promise<P97CreationWelcomeResponse> {
  const config = await loadP97CreationConfig(tablesDir);
  const dateKey = new Date(now).toISOString().slice(0, 10);
  const selected = selectCreationAnnouncements(
    config.tables.create_eventss,
    player.id,
    dateKey,
  );
  const announcements: P97CreationAnnouncement[] = selected.map((row) => {
    const parsed = parseCreationEventTemplate(row.cevent, player.name);
    return {
      eventId: row.id,
      rate: row.rate,
      text: parsed.text,
      segments: parsed.segments,
    };
  });
  const rawTemplates = Object.fromEntries(selected.map((row) => [String(row.id), row.cevent]));
  return {
    playerId: player.id,
    playerName: player.name,
    dateKey,
    source: 'create_eventss',
    loadedEventCount: 34,
    announcements,
    rawTemplates,
  };
}
