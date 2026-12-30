/**
 * 服务端双写日志流（零外部依赖）：
 * 当配置 LOG_DIR 时，将 Fastify/Pino 的结构化 JSON 日志同时输出到：
 * - stdout（供 docker logs 实时查看）
 * - <LOG_DIR>/server.log（全量请求与运行日志）
 * - <LOG_DIR>/error.log（level >= 50 的错误与异常堆栈，便于直接定位 500）
 */
import { createWriteStream, mkdirSync, type WriteStream } from 'node:fs';
import path from 'node:path';
import { Writable } from 'node:stream';

export interface ServerLoggerHandle {
  logger: boolean | { level: string; stream: Writable };
  close: () => Promise<void>;
}

const VALID_LOG_LEVELS = new Set(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']);

function normalizeLogLevel(raw: string | undefined): string {
  const value = (raw ?? '').trim().toLowerCase();
  return VALID_LOG_LEVELS.has(value) ? value : 'info';
}

function isErrorLogLine(line: string): boolean {
  // Fastify/Pino JSON 行默认含 "level":50 或 "level":60，优先做零开销正则/解析判定。
  const fastMatch = /"level"\s*:\s*(\d+)/.exec(line);
  if (fastMatch) {
    return Number(fastMatch[1]) >= 50;
  }
  try {
    const parsed = JSON.parse(line) as { level?: unknown };
    return typeof parsed.level === 'number' && parsed.level >= 50;
  } catch {
    return false;
  }
}

function endStream(stream: WriteStream): Promise<void> {
  return new Promise((resolve) => {
    if (stream.closed || stream.destroyed) {
      resolve();
      return;
    }
    stream.once('finish', () => resolve());
    stream.once('error', () => resolve());
    stream.end();
  });
}

export function createServerLogger(options: {
  enabled?: boolean;
  logDir?: string | null;
  logLevel?: string;
}): ServerLoggerHandle {
  const enabled = options.enabled ?? true;
  if (!enabled) {
    return { logger: false, close: async () => undefined };
  }

  const resolvedDir = (options.logDir ?? '').trim();
  const level = normalizeLogLevel(options.logLevel);
  if (!resolvedDir) {
    return {
      logger: { level, stream: process.stdout },
      close: async () => undefined,
    };
  }

  mkdirSync(resolvedDir, { recursive: true });
  const serverLogStream = createWriteStream(path.join(resolvedDir, 'server.log'), {
    flags: 'a',
    encoding: 'utf8',
  });
  const errorLogStream = createWriteStream(path.join(resolvedDir, 'error.log'), {
    flags: 'a',
    encoding: 'utf8',
  });

  // 防止磁盘权限等流异常导致未捕获崩溃，保底 stdout 仍可工作。
  serverLogStream.on('error', (err) => {
    process.stderr.write(`[logger] server.log write error: ${err.message}\n`);
  });
  errorLogStream.on('error', (err) => {
    process.stderr.write(`[logger] error.log write error: ${err.message}\n`);
  });

  const teeStream = new Writable({
    write(chunk, _encoding, callback) {
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      process.stdout.write(text);
      if (!serverLogStream.destroyed) serverLogStream.write(text);
      if (!errorLogStream.destroyed && isErrorLogLine(text)) {
        errorLogStream.write(text);
      }
      callback();
    },
  });

  return {
    logger: { level, stream: teeStream },
    close: async () => {
      await Promise.all([endStream(serverLogStream), endStream(errorLogStream)]);
    },
  };
}
