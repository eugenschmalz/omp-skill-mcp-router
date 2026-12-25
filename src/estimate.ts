// This estimates only the supplied judge arguments, not OMP's final provider request.
// Four UTF-8 bytes per token is an uncalibrated heuristic, not a tokenizer or a limit.
export function estimateRequestTokens(request: {
  state: { lastAssistantSnippet: string; userPrompt: string };
  questions: Readonly<Record<string, { type: 'noul'; instructions: string }>>;
} | undefined): number | undefined {
  if (request === undefined) return undefined;
  return Math.ceil(new TextEncoder().encode(JSON.stringify(request)).length / 4);
}
