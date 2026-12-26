# omp-skill-mcp-router

[![Oh My Pi (OMP) Smart Skill and MCP Router interactive architecture diagram](docs/assets/omp-skill-mcp-router-oh-my-pi-architecture.png "Oh My Pi (OMP) Smart Skill & MCP Router — interactive architecture diagram")](https://gitdiagram.com/eugenschmalz/omp-skill-mcp-router?utm_source=readme&utm_medium=picture)

[Open interactive architecture diagram for Oh My Pi (OMP) Skill & MCP Router →](https://gitdiagram.com/eugenschmalz/omp-skill-mcp-router?utm_source=readme&utm_medium=picture)

A token-saving **Smart Skill & MCP Router** for Oh My Pi (OMP), verified on OMP **19.8.14**. Classic Pi is not supported by this adapter.

Keep your advertised skill list small and your rarely used MCP servers unmounted. Before ordinary user turns, the router asks OMP's configured `judge` role which discovered skills and opt-in MCP servers are relevant, then returns a short agent-only hint. Savings depend on your OMP configuration and judge overhead; the router does not itself hide skill entries or tool schemas.

The router **never mounts or unmounts servers, calls tools, rewrites the system prompt, or changes active tools**. Incomplete judgments are reported, not treated as negative answers. A returned hint does not prove delivery or agent compliance.

## Quick start (5 minutes)

### 1. Get the code

Download or clone this repository into a local directory. Replace `/path/to/omp-skill-mcp-router` below with its absolute path. OMP supplies runtime imports and judge credentials; there are no external npm dependencies to install for production use.

### 2. Register the extension and judge

Merge these entries into `~/.omp/agent/config.yml`, preserving existing configuration:

```yaml
extensions:
  - /path/to/omp-skill-mcp-router/src/index.ts
modelRoles:
  judge: openrouter/typesafe/jev-1.16
```

This identifier is the verified OMP 19.8.14 `judge` example, not a hard requirement. Use any OMP-supported `judge` model approved for your data. See [the configuration snippet](examples/config.snippet.yml).

For prompt savings, configure OMP's `skills.manualSkills` selection to advertise only your chosen core skill entries. Keep that selection aligned with `coreSkills` below. The router consumes OMP-discovered skills; it does not install skills or change their advertisement settings.

### 3. Optional: configure the router

Create `~/.omp/agent/skill-router.json` using [the example](examples/skill-router.example.json):

```json
{
  "coreSkills": [],
  "threshold": 0.7,
  "timeoutMs": 2500,
  "concurrency": 3,
  "maxDescriptionChars": 2000,
  "mcpCatalogFile": "skill-router-mcp.json"
}
```

| Field | Default | Meaning |
| --- | --- | --- |
| `coreSkills` | `[]` | Your core skill names. Normally excluded from judging, but eligible again after compaction or at 120,000 context tokens. Does not configure OMP's advertised list. |
| `threshold` | `0.7` | Minimum relevance score for hints; not a calibrated accuracy probability. |
| `timeoutMs` | `2500` | Shared deadline for batch evaluation. |
| `concurrency` | `3` | Maximum parallel judge batches. |
| `maxDescriptionChars` | `2000` | Maximum masked description length in Unicode code points; longer descriptions are excluded, not truncated. |
| `mcpCatalogFile` | `skill-router-mcp.json` | Catalog path relative to the OMP agent directory. |

Missing configuration uses defaults. Invalid or out-of-range fields fall back safely to defaults. Configuration loads when the extension activates; restart after editing it. `/skill-router threshold` overrides the loaded value for the running process, including its active session, without persisting to disk.

### 4. Optional: opt in to MCP routing

Create `~/.omp/agent/skill-router-mcp.json` as a JSON array:

```json
[
  {
    "name": "github",
    "description": "Use when the user asks about GitHub issues, pull requests, reviews, or CI runs. Not for local git operations."
  }
]
```

See [the full catalog example](examples/skill-router-mcp.example.json). Include only safe names and trigger-first descriptions, never credentials or connection parameters. The router never reads `mcp.json`. Missing, unreadable or invalid catalogs cause an incomplete-routing notice while skill evaluation continues. Use `[]` to explicitly disable MCP candidates. Catalog changes are read on eligible turns.

### 5. Restart and inspect

Start a fresh OMP process and run `/skill-router status`. Opening an empty session does not call the judge. Install additional skills through OMP's normal discovery mechanism and restart to refresh discovery; there is no second ordinary-skill registry to maintain.

## Architecture

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/architecture-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/architecture-light.svg">
  <img alt="omp-skill-mcp-router architecture diagram" src="docs/assets/architecture-light.svg" width="100%">
</picture>

Subagents, non-prompt events, blank prompts, slash commands, expanded `<skill ...` prompts and router-off mode skip judging. Eligible skills may be suggested again on later turns: follow instructions already in context or read the skill first. See [architecture](docs/architecture.md) for hooks and observability.

### Three-tier MCP lifecycle

| Tier | State | Cost and use |
| --- | --- | --- |
| **Always-on** | Mounted through OMP configuration | Active tool schemas enter context; reserve for frequently needed servers. |
| **On-demand** | Catalogued, initially unmounted | Descriptions enter eligible judge requests; tool schemas appear after authorized mounting. |
| **Parked** | Neither mounted nor catalogued | No router catalog or tool-schema cost; retain separately for later review. |

The agent may use `o2ctl mcp mount` only after confirming inactivity and authorization; a hint never grants permission. See [MCP lifecycle](docs/mcp-lifecycle.md) and the [onboarding companion skill](skills/mcp-server-onboarding/SKILL.md).

> **OMP ignores classic Pi's `toolExposure` / `exposure` keys.** Do not rely on them to hide mounted tool schemas. Use the three-tier lifecycle instead.

## Slash commands

| Command | Effect |
| --- | --- |
| `/skill-router` or `/skill-router status` | State, threshold, session denials, audit health and recent-window summary: at most 50 valid rows from the last 256 KiB. |
| `/skill-router deny <server>` | Suppress that server's hints in this session and filter its prior hint lines from model input. Stored history, permissions, tools and connections are unchanged. |
| `/skill-router undeny <server>` | Restore hint eligibility for that server. |
| `/skill-router log [N]` | Recent audit rows; default 10, valid range 1–50, bounded to the last 256 KiB. |
| `/skill-router threshold <p>` | Override the threshold for this process; valid range 0.50–0.95. |
| `/skill-router on` / `/skill-router off` | Enable or disable new hints and judge calls for this process; does not clear history or alter advertised skills. |

Server names use letters, digits, underscores, dots or hyphens and begin with a letter or digit. Denials survive compaction and are isolated per session. Recent-window summaries are not lifetime statistics; `returned` is not confirmed delivery.

## Privacy and security

- **Sent to the judge:** masked current request, masked excerpt of the last normally completed assistant response (at most 2,000 code points), and candidate names with masked descriptions. A remote judge receives this data outside your machine.
- **Masking:** PEM-style blocks, OMP secret placeholders, email patterns, bearer-prefixed values, and values labeled as API keys, tokens, passwords or secrets. This is best-effort, not comprehensive. Names are not masked; arbitrary unlabeled credentials and personal data may pass through. Run `/skill-router off` **before** sensitive input when the judge is not approved for it. Earlier sensitive content can also occur in the assistant excerpt.
- **Opt-in catalog:** the router does not inspect credential-bearing `mcp.json`; only your explicit routing catalog is judged. Catalog entries neither configure nor authorize connections.
- **Audit:** `skill-router.events.jsonl` in the agent directory, overridable with `OMP_SKILL_ROUTER_AUDIT`. Current adapter events contain counts, sizes, timing and available usage, not request, response or description text. Legacy resource/model-name metadata may be sensitive. Logs are not automatically rotated.
- **File hardening:** POSIX `O_NOFOLLOW` and `0o600` permissions reject symlinks and unsafe existing audit files. Linux/macOS are supported; Windows is untested. Protect the parent directory and local account too.

See [SECURITY.md](SECURITY.md). Router auditing does not control OMP or provider-side logging.

## Platform boundary

`src/index.ts` is the OMP-only adapter: hooks, judge integration, catalog loading and slash commands. `router.ts`, `batching.ts`, `estimate.ts`, `audit.ts` and `config.ts` form the harness-agnostic core with no OMP imports. Routing and estimation are pure logic; audit/config modules use filesystem APIs. Another harness needs its own adapter, not an unchanged OMP entry point.

## Portability & Adapting to Other Agents

- **Current host support:** `src/index.ts` targets OMP (`19.8.14` `ExtensionAPI`); Classic Pi is not supported by this entry point.
- **Reusable core (0 OMP imports):** `src/router.ts`, `src/batching.ts`, `src/estimate.ts`, `src/audit.ts`, and `src/config.ts` can be imported directly into another TypeScript/JavaScript runtime.
- **Adapting to Claude Code, Codex CLI, OpenCode, Cursor, or Gemini CLI:** Write a thin host adapter replacing `src/index.ts` to feed user prompts, assistant excerpts, and candidate catalogs into the core router, wire your judge model call, and surface the returned skill/MCP hints through the target harness's hook or middleware API.

## Development

With Bun and TypeScript available:

```bash
bun test
tsc --noEmit
```

See [CONTRIBUTING.md](CONTRIBUTING.md). Offline tests do not establish live judge behavior.

## Uninstall

Remove only this extension's entry from OMP configuration and restart. Separately revert your `skills.manualSkills` selection if you want the full skill list advertised again. Turning the router off alone leaves that selection and prior history unchanged.

## License

[MIT](LICENSE).
