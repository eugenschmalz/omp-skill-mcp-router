export type Question = { type: "noul"; instructions: string };
export type Questions = Record<string, Question>;
export type JudgeState = { lastAssistantSnippet: string; userPrompt: string };
export type Request = { state: JudgeState; questions: Questions };
// The caller supplies a fit test only when it knows the applicable request limit.
export type Fits = (request: Request) => boolean;
export type BatchPlan = { batches: Questions[]; oversized: number };
export type BatchResult = {
	answers: Record<string, unknown>;
	evaluated: number;
	budget: number;
	timeout: number;
	judge_error: number;
	invalid_response: number;
	cancelled: boolean;
};

export function planBatches(state: JudgeState, questions: Questions, fits?: Fits): BatchPlan {
	if (!fits) return { batches: Object.keys(questions).length ? [questions] : [], oversized: 0 };
	const batches: Questions[] = [];
	let batch: Questions = {};
	let oversized = 0;
	for (const [key, question] of Object.entries(questions)) {
		const next = { ...batch, [key]: question };
		if (fits({ state, questions: next })) {
			batch = next;
			continue;
		}
		if (Object.keys(batch).length) batches.push(batch);
		batch = { [key]: question };
		if (!fits({ state, questions: batch })) {
			oversized++;
			batch = {};
		}
	}
	if (Object.keys(batch).length) batches.push(batch);
	return { batches, oversized };
}

export async function evaluateBatches(
	state: JudgeState,
	plan: BatchPlan,
	judge: (request: Request, signal: AbortSignal) => Promise<{ answers: unknown }>,
	options: { signal?: AbortSignal; timeoutMs?: number; concurrency?: number } = {},
): Promise<BatchResult> {
	const result: BatchResult = { answers: {}, evaluated: 0, budget: plan.oversized, timeout: 0, judge_error: 0, invalid_response: 0, cancelled: false };
	const timeout = AbortSignal.timeout(options.timeoutMs ?? 2500);
	const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
	let next = 0;
	let closed = false;
	const pending = new Set<number>();
	const stop = Promise.withResolvers<void>();
	const onAbort = () => stop.resolve();
	signal.addEventListener("abort", onAbort, { once: true });
	if (signal.aborted) onAbort();
	async function worker() {
		while (!closed && !signal.aborted && next < plan.batches.length) {
			const index = next++;
			const questions = plan.batches[index]!;
			pending.add(index);
			try {
				const response = await judge({ state, questions }, signal);
				if (closed || signal.aborted) return;
				const answers = response?.answers;
				const values = typeof answers === "object" && answers !== null && !Array.isArray(answers) ? answers as Record<string, unknown> : {};
				for (const key of Object.keys(questions)) {
					const value = Object.hasOwn(values, key) ? values[key] : undefined;
					if (typeof value === "object" && value !== null && !Array.isArray(value)) {
						const answer = value as Record<string, unknown>;
						if (answer.type === "noul" && typeof answer.noul === "number" && Number.isFinite(answer.noul) && answer.noul >= 0 && answer.noul <= 1) {
							result.answers[key] = value;
							result.evaluated++;
							continue;
						}
					}
					result.invalid_response++;
				}
			} catch {
				if (closed || signal.aborted) return;
				result.judge_error += Object.keys(questions).length;
			} finally {
				pending.delete(index);
			}
		}
	}
	const concurrency = Math.max(1, Math.floor(options.concurrency ?? 3));
	const workers = Promise.all(Array.from({ length: Math.min(concurrency, plan.batches.length) }, () => worker()));
	await Promise.race([workers, stop.promise]);
	closed = true;
	signal.removeEventListener("abort", onAbort);
	result.cancelled = options.signal?.aborted ?? false;
	if (timeout.aborted && !result.cancelled) {
		for (const index of pending) result.timeout += Object.keys(plan.batches[index]!).length;
		for (let index = next; index < plan.batches.length; index++) result.timeout += Object.keys(plan.batches[index]!).length;
	}
	return result;
}
