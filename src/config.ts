import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

export interface RouterConfig {
  coreSkills: string[];
  threshold: number;
  timeoutMs: number;
  concurrency: number;
  maxDescriptionChars: number;
  mcpCatalogFile: string;
}

export function loadConfig(path = join(homedir(), '.omp', 'agent', 'skill-router.json')): RouterConfig {
  const defaults: RouterConfig = { coreSkills: [], threshold: 0.7, timeoutMs: 2500, concurrency: 3, maxDescriptionChars: 2000, mcpCatalogFile: 'skill-router-mcp.json' };
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults;
    const value = parsed as Record<string, unknown>;
    const positiveInt = (input: unknown): input is number => typeof input === 'number' && Number.isSafeInteger(input) && input > 0;
    return {
      coreSkills: Array.isArray(value.coreSkills) && value.coreSkills.every((item: unknown) => typeof item === 'string') ? value.coreSkills : defaults.coreSkills,
      threshold: typeof value.threshold === 'number' && value.threshold > 0 && value.threshold <= 1 ? value.threshold : defaults.threshold,
      timeoutMs: positiveInt(value.timeoutMs) && value.timeoutMs <= 4294967295 ? value.timeoutMs : defaults.timeoutMs,
      concurrency: positiveInt(value.concurrency) ? value.concurrency : defaults.concurrency,
      maxDescriptionChars: positiveInt(value.maxDescriptionChars) ? value.maxDescriptionChars : defaults.maxDescriptionChars,
      mcpCatalogFile: typeof value.mcpCatalogFile === 'string' && value.mcpCatalogFile.trim() !== '' && /^(?![A-Za-z]:)[^\\\u0000-\u001f]+$/.test(value.mcpCatalogFile) && value.mcpCatalogFile.split('/').every(part => part !== '' && part !== '.' && part !== '..') ? value.mcpCatalogFile : defaults.mcpCatalogFile,
    };
  } catch { return defaults; }
}
