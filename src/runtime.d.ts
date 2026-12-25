declare const process: { env: Record<string, string | undefined> };
declare module "@oh-my-pi/pi-coding-agent" {
  export const settings: unknown;
  export function getAgentDir(): string;
}
declare module "@oh-my-pi/pi-coding-agent/judgment" {
  export function sharedJudgmentCache(): unknown;
  export function journalJudgmentUsage(sessionManager: unknown): ((usage: unknown) => void) | undefined;
  export function resolveJudge(options: {
    settings: unknown; registry: unknown; sessionModel?: unknown; sessionId: string;
    purpose: string; onUsage?: (usage: unknown) => void; cache: unknown;
  }): {
    judge(request: {
      state: { lastAssistantSnippet: string; userPrompt: string };
      questions: Record<string, { type: "noul"; instructions: string }>;
    }, options: { signal: AbortSignal }): Promise<{ answers: unknown; provider: string; model: string }>;
  };
}
declare module "node:fs" {
  export const constants: Record<"O_NOFOLLOW" | "O_NONBLOCK" | "O_RDONLY" | "O_WRONLY" | "O_CREAT" | "O_APPEND", number>;
  interface Stats { isFile(): boolean; nlink: number; mode: number; size: number }
  export function openSync(path: string, flags: number, mode: number): number;
  export function closeSync(fd: number): void;
  export function fstatSync(fd: number): Stats;
  export function statSync(path: string): Stats;
  export function readSync(fd: number, bytes: Uint8Array, offset: number, length: number, position: number): number;
  export function writeSync(fd: number, bytes: Uint8Array): number;
  export function readFileSync(path: string, encoding: "utf8"): string;
  export function appendFileSync(path: string, data: string): void;
  export function writeFileSync(path: string, data: string): void;
  export function mkdirSync(path: string): void;
  export function chmodSync(path: string, mode: number): void;
  export function mkdtempSync(prefix: string): string;
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void;
  export function symlinkSync(source: string, path: string): void;
}
declare module "node:path" { export function join(...parts: string[]): string }
declare module "node:os" { export function tmpdir(): string; export function homedir(): string }
declare module "bun:test" {
  export function test(name: string, run: () => void | Promise<void>): void;
  export const mock: { module(name: string, factory: () => unknown): void; restore(): void };
  export function expect(value: unknown): { toEqual(expected: unknown): void; toBe(expected: unknown): void };
}
declare module "node:assert/strict" {
  const assert: {
    equal(actual: unknown, expected: unknown, message?: string): void;
    deepEqual(actual: unknown, expected: unknown, message?: string): void;
    match(actual: string, expected: RegExp, message?: string): void;
    doesNotMatch(actual: string, expected: RegExp, message?: string): void;
    ok(value: unknown, message?: string): asserts value;
  };
  export default assert;
}
