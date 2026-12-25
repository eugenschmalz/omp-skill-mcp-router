export type Candidate = { kind: 'skill' | 'mcp'; name: string; description: string };
export type Match = { kind: Candidate['kind']; name: string; p: number };
type Entry = Pick<Candidate, 'name' | 'description'>;

export class RouterState {
  readonly loadedSkills = new Set<string>();
  readonly hintedSkills = new Set<string>();
  readonly hintedMcp = new Set<string>();
  compacted = false;
  epoch = 0;

  compact(): void {
    this.loadedSkills.clear();
    this.hintedSkills.clear();
    this.epoch++;
    this.compacted = true;
  }
}

const skillName = /^[a-zA-Z0-9][a-zA-Z0-9_-]*(?:[:/][a-zA-Z0-9][a-zA-Z0-9_-]*)?$/;
const serverName = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;

export function candidates(state: RouterState, skills: readonly Entry[], mcp: readonly Entry[], tokens: number, coreSkills: ReadonlySet<string> = new Set<string>()): Candidate[] {
  const result: Candidate[] = [];
  const seen = new Set<string>();
  for (const { name, description } of skills) {
    if (skillName.test(name) && !seen.has(`skill:${name}`) &&
        (!coreSkills.has(name) || state.compacted || tokens >= 120000)) {
      seen.add(`skill:${name}`);
      result.push({ kind: 'skill', name, description });
    }
  }
  for (const { name, description } of mcp) {
    if (serverName.test(name) && !seen.has(`mcp:${name}`)) {
      seen.add(`mcp:${name}`);
      result.push({ kind: 'mcp', name, description });
    }
  }
  return result;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function select(candidates: readonly Candidate[], answers: unknown, threshold: number): Match[] {
  if (!record(answers) || !(threshold >= 0 && threshold <= 1)) return [];
  const matches: Match[] = [];
  const seen = new Set<string>();
  for (const { kind, name } of candidates) {
    const key = `${kind}:${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!Object.hasOwn(answers, key)) continue;
    const answer = answers[key];
    if (!record(answer) || answer.type !== 'noul') continue;
    const p = answer.noul;
    if (typeof p === 'number' && p >= threshold && p <= 1) matches.push({ kind, name, p });
  }
  matches.sort((a, b) => b.p - a.p);
  return matches;
}

export function hint(matches: readonly Match[]): string {
  const lines: string[] = [];
  for (const { kind, name } of matches) {
    if (kind === 'skill' && skillName.test(name)) lines.push(`- Apply skill://${name} to this task. If the actual skill instructions are present in your current context, follow them directly. Otherwise, read skill://${name} before proceeding.`);
    if (kind === 'mcp' && serverName.test(name)) lines.push(`- For ${name}, obey the user's restrictions. Use already available tools. If status is uncertain, check it through an available official mechanism; connect once only if inactivity and authorization are confirmed, and leave it connected. If status cannot be verified, do not connect on assumption; explain the limitation. An operation failure is not a reason to reconnect.`);
  }
  return lines.join('\n');
}

// A bare two-segment path may also be an extensionless subordinate file.
// Callers should confirm the returned name is an exact catalog entry.
export function skillRead(path: unknown): string | undefined {
  if (typeof path !== 'string' || !path.startsWith('skill://')) return undefined;
  const suffix = '/SKILL.md';
  const name = path.slice('skill://'.length, path.endsWith(suffix) ? -suffix.length : undefined);
  return skillName.test(name) ? name : undefined;
}
