import { closeSync, constants, fstatSync, openSync, readSync, writeSync } from 'node:fs';

interface Match { kind: 'skill' | 'mcp'; name: string; p: number }
const events = ['hint', 'hit', 'judge_error', 'judged', 'attempt', 'returned', 'stale', 'delivered'] as const;
const reasons = ['catalog_unavailable', 'description_too_long', 'input_not_allowed', 'budget', 'timeout', 'judge_error', 'invalid_response', 'cancelled', 'stale'] as const;
const counts = ['promptChars', 'contextChars', 'descriptionChars', 'questionChars', 'candidates', 'batches', 'evaluated', 'skipped', 'estimatedTokens'] as const;
const usageKeys = ['input', 'output', 'cacheRead', 'cacheWrite'] as const;
type Counts = Partial<Record<typeof counts[number], number>>;
export type AuditReason = typeof reasons[number];
export type ModelUsage = Partial<Record<typeof usageKeys[number], number>>;
export interface AuditRow extends Counts {
  ts: number;
  event: typeof events[number];
  reason?: AuditReason;
  modelUsage?: ModelUsage;
  latencyMs?: number;
  model?: string;
  matches?: readonly Match[];
  skill?: string;
}

export interface AuditSummary {
  limit: number;
  count: number;
  start: number | null;
  end: number | null;
  events: Partial<Record<AuditRow['event'], number>>;
  reasons: Partial<Record<AuditReason, number>>;
  metricsRows: number;
  totals: Counts & { latencyMs?: number };
  modelUsageRows: number;
  modelUsage: ModelUsage;
}

const windowBytes = 256 * 1024;
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

// Construct fresh records rather than serializing caller objects (including toJSON).
function metadata(value: unknown): AuditRow | undefined {
  if (!record(value)) return;
  const { ts, event, latencyMs, skill, model, matches } = value;
  if (!finite(ts) || typeof event !== 'string' || !events.includes(event as AuditRow['event'])) return;
  const row: AuditRow = { ts, event: event as AuditRow['event'] };
  for (const key of counts) {
    const number = value[key];
    if (number !== undefined) {
      if (!Number.isSafeInteger(number) || (number as number) < 0) return;
      row[key] = number as number;
    }
  }
  if (value.reason !== undefined) {
    if (typeof value.reason !== 'string' || !reasons.includes(value.reason as AuditReason)) return;
    row.reason = value.reason as AuditReason;
  }
  if (value.modelUsage !== undefined) {
    if (!record(value.modelUsage)) return;
    const usage: ModelUsage = {};
    for (const key of usageKeys) {
      const number = value.modelUsage[key];
      if (number !== undefined) {
        if (!Number.isSafeInteger(number) || (number as number) < 0) return;
        usage[key] = number as number;
      }
    }
    if (usageKeys.some(key => usage[key] !== undefined)) row.modelUsage = usage;
  }
  if (latencyMs !== undefined) {
    if (!finite(latencyMs) || latencyMs < 0) return;
    row.latencyMs = latencyMs;
  }
  if (model !== undefined) {
    if (typeof model !== 'string') return;
    row.model = model;
  }
  if (skill !== undefined) {
    if (typeof skill !== 'string') return;
    row.skill = skill;
  }
  if (matches !== undefined) {
    if (!Array.isArray(matches)) return;
    const clean: Match[] = [];
    for (const match of matches as unknown[]) {
      if (!record(match)) return;
      const { kind, name, p } = match;
      if ((kind !== 'skill' && kind !== 'mcp') || typeof name !== 'string' || !finite(p) || p < 0 || p > 1) return;
      clean.push({ kind, name, p });
    }
    row.matches = clean;
  }
  return row;
}

export class Audit {
  private readonly path: string;
  constructor(path: string) { this.path = path; }

  private access<T>(flags: number, fallback: T, run: (fd: number, size: number) => T): T {
    try {
      const fd = openSync(this.path, flags | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
      try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o7777) !== 0o600) return fallback;
        return run(fd, stat.size);
      } finally { closeSync(fd); }
    } catch { return fallback; }
  }

  append(row: AuditRow): boolean {
    return this.access(constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND, false, fd => {
      const clean = metadata(row);
      if (!clean) return false;
      const bytes = new TextEncoder().encode(JSON.stringify(clean) + '\n');
      return bytes.length < windowBytes && writeSync(fd, bytes) === bytes.length;
    });
  }

  summary(n: number): AuditSummary {
    const limit = Number.isFinite(n) ? Math.min(50, Math.max(0, Math.floor(n))) : 0;
    const rows = this.tail(limit);
    const result: AuditSummary = {
      limit, count: rows.length, start: rows[0]?.ts ?? null,
      end: rows[rows.length - 1]?.ts ?? null,
      events: {}, reasons: {}, metricsRows: 0, totals: {}, modelUsageRows: 0, modelUsage: {},
    };
    for (const row of rows) {
      result.events[row.event] = (result.events[row.event] ?? 0) + 1;
      if (row.reason) result.reasons[row.reason] = (result.reasons[row.reason] ?? 0) + 1;
      let hasMetrics = false;
      for (const key of [...counts, 'latencyMs'] as const) {
        const value = row[key];
        if (value !== undefined) {
          result.totals[key] = (result.totals[key] ?? 0) + value;
          hasMetrics = true;
        }
      }
      if (hasMetrics) result.metricsRows++;
      if (row.modelUsage) {
        result.modelUsageRows++;
        for (const key of usageKeys) {
          const value = row.modelUsage[key];
          if (value !== undefined) result.modelUsage[key] = (result.modelUsage[key] ?? 0) + value;
        }
      }
    }
    return result;
  }

  tail(n: number): AuditRow[] {
    if (!Number.isFinite(n) || n < 1) return [];
    const limit = Math.floor(n);
    return this.access<AuditRow[]>(constants.O_RDONLY, [], (fd, size) => {
      const start = Math.max(0, size - windowBytes);
      const bytes = new Uint8Array(size - start);
      let filled = 0;
      while (filled < bytes.length) {
        const count = readSync(fd, bytes, filled, bytes.length - filled, start + filled);
        if (!count) break;
        filled += count;
      }
      const text = new TextDecoder().decode(bytes.subarray(0, filled));
      const rows: AuditRow[] = [];
      let end = text.length;
      while (end > 0 && rows.length < limit) {
        const newline = text.lastIndexOf('\n', end - 1);
        if (newline < 0 && start > 0) break; // The first line may be truncated.
        if (end > newline + 1) {
          try {
            const parsed = metadata(JSON.parse(text.slice(newline + 1, end)));
            if (parsed) rows.push(parsed);
          } catch { /* Skip malformed lines, not the entire log. */ }
        }
        end = newline;
      }
      return rows.reverse();
    });
  }
}
