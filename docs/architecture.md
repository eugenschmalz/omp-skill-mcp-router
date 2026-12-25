# Architecture

## Core and OMP adapter

| Module | Responsibility |
| --- | --- |
| `src/index.ts` | OMP-only adapter: hooks, judge resolution and usage journal, catalog loading, tool visibility and slash commands. |
| `src/router.ts` | Candidate eligibility, session state, score selection, hint formatting and skill URI parsing. |
| `src/batching.ts` | Request planning, bounded concurrency, shared deadline and cancellation. |
| `src/estimate.ts` | Local UTF-8 token heuristic. |
| `src/audit.ts` | Hardened JSONL append, bounded reading and recent-window summaries. |
| `src/config.ts` | Optional runtime configuration with safe per-field defaults. |

Only the adapter imports OMP. The core is harness-agnostic: routing and estimation are pure logic; audit/config modules perform filesystem I/O. Classic Pi cannot load the OMP adapter unchanged. The verified OMP baseline is 19.8.14.

## Hook lifecycle

### `before_agent_start`

The first ordinary user turn and later ordinary turns are eligible; opening an empty session does not call the judge. Subagents, non-`prompt` events, blank prompts, slash commands, expanded `<skill ...` prompts and router-off mode skip judging.

1. Collect discovered skills from `ctx.skills` and MCP entries from the explicit routing catalog. Validate and deduplicate names. Core skills are normally excluded, but eligible after compaction or at 120,000 context tokens. Exclude session-denied MCP servers.
2. Mask descriptions and current request; exclude masked descriptions exceeding `maxDescriptionChars` Unicode code points. Candidate names are not masked.
3. Build relevance questions with namespaced `skill:` and `mcp:` keys. Descriptions and context are explicitly framed as data, not instructions or authorization. The current request takes priority over continuation context.
4. Plan and evaluate judge batches. No eligible questions means no judge call. Select valid scores at or above the threshold; scores are not calibrated accuracy probabilities.
5. Filter matched MCP servers whose registered tools are already active, or which are now denied. Tool visibility is not backend health or authorization.
6. Return at most one hidden custom message: `customType: "skill-router-hint"`, `display: false`, `attribution: "agent"`. Incomplete evaluation tells the agent to briefly notify the user and continue with available resources.

A newer attempt, compaction, mode change or abort invalidates pending results. Stale results are discarded, not delivered later. Skills may be suggested again on subsequent turns; hints direct the agent to follow instructions already in context or read the skill first.

### `message_end`

Only a normally completed assistant response is retained. Text blocks are joined, masked, and reduced to at most 2,000 Unicode code points, keeping beginning and end with an omission marker. This excerpt helps resolve continuation requests; it can still contain earlier sensitive information.

### `context`

Session-denied MCP hint lines are removed from prior router custom messages before model input. Stored history and unrelated messages are unchanged. This is hint suppression, not access control.

### Compaction and session hooks

`session_compact` and successful `auto_compaction_end` invalidate evaluations and make core reminders eligible again; repeated compaction identifiers are ignored. Denials survive compaction. `session_tree` resets routing state and clears the excerpt. `session_shutdown` invalidates the attempt and removes session state. Session excerpts and denials are isolated by session identifier.

## Batching, concurrency and deadline

Without a caller-provided `fits` predicate, `planBatches` puts all questions in one batch. With a known-limit predicate, it greedily packs questions and counts any question that cannot fit alone as `budget`. Normal extension activation does not supply that predicate: provider limits are not automatically discovered.

`evaluateBatches` runs at most `concurrency` batches in parallel under a single `timeoutMs` evaluation deadline, combined with an external abort signal. Defaults are three workers and 2,500 ms. Missing work is counted by cause: `timeout`, `judge_error`, `invalid_response` or `budget`. Incomplete evaluation is not a negative answer. OMP resolves the judge and supplies its shared judgment cache and usage journal.

## Local UTF-8 token estimator

The estimate is `ceil(UTF8Bytes(JSON.stringify(knownJudgeArguments)) / 4)`. It is an uncalibrated local heuristic, not a tokenizer, actual usage measurement, provider-request total or model budget. It is not used to enforce limits.

Actual `modelUsage.input`, `output`, `cacheRead` and `cacheWrite` remain separate and are recorded only when OMP supplies attributable usage. Missing usage is unknown, not zero; cached judgments may have no usage record.

## Hardened audit log

The default is `skill-router.events.jsonl` in the active OMP agent directory; `OMP_SKILL_ROUTER_AUDIT` overrides it. Files are created with mode `0o600` and opened with `O_NOFOLLOW` and `O_NONBLOCK`. Nonregular files, multiple hard links and modes other than `0o600` are rejected. Protect the parent directory and local account too. Linux/macOS are supported; Windows is untested.

Current adapter events:

| Event | Fields beyond `ts` and `event` |
| --- | --- |
| `attempt` | `promptChars`, `contextChars`, `descriptionChars`, `questionChars`, `candidates`, `batches`, optional `estimatedTokens` |
| `returned` | `evaluated`, `skipped`, `latencyMs`, optional `reason` and `modelUsage` |
| `stale` | `reason`: `cancelled` or `stale` |

Incomplete reasons include `catalog_unavailable`, `description_too_long`, `budget`, `timeout`, `judge_error` and `invalid_response`. No prompt, response, question, description or tool-parameter text is emitted by the adapter. The schema also accepts legacy events and resource/model-name fields (`model`, `skill`, `matches`); existing logs may therefore contain sensitive names.

Readers inspect at most the last 256 KiB and skip invalid rows. Status summarizes at most 50 valid rows: requested limit, count, first/last timestamps, event/reason counts, metric totals and available usage. This is not lifetime accounting. A failed write is surfaced by status without crashing routing; logs are not rotated automatically.

`returned` proves only that the hook completed. It does not prove OMP delivered the hint or that the agent followed it; delivery requires independent evidence.
