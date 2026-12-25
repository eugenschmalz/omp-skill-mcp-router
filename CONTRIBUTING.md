# Contributing

Thank you for improving omp-skill-mcp-router.

## Development setup

Use Bun 1.2 or newer and a TypeScript compiler available as `tsc`. The package has no external npm dependencies. OMP supplies runtime imports when loading the extension.

From the repository root:

```bash
bun test
tsc --noEmit
```

Run both before submitting a pull request. Tests must remain fast, deterministic, offline and isolated: no real user profiles, credentials, provider calls or MCP connections. Offline tests do not establish live OMP or judge compatibility; describe any separately authorized live checks explicitly.

## Architecture boundary

`src/index.ts` is the only OMP-specific adapter. Hooks, judge integration, tool visibility and slash commands belong there.

`src/router.ts`, `src/batching.ts`, `src/estimate.ts`, `src/audit.ts` and `src/config.ts` form the harness-agnostic core. Do not import OMP or depend on its runtime objects in these modules. Keep routing and estimation pure; filesystem operations belong in audit/config modules. A different harness needs a separate adapter.

## Pull requests

- Keep each PR focused and explain the user-visible problem and solution.
- Include relevant tests for behavior changes and report exact checks and limitations.
- Preserve safe fallback behavior, bounded evaluation and session isolation.
- Preserve opt-in MCP discovery and best-effort masking; do not log prompt, response, description or credential text.
- Keep examples generic and all shipped prose English. Do not include personal paths, usernames, private project names or real secrets.
- Update relevant documentation and add user-visible changes under `Unreleased` in `CHANGELOG.md`.
- Use clear commit messages and avoid unrelated formatting or refactors.

Use the GitHub templates for bugs and feature requests. Follow [SECURITY.md](SECURITY.md), not public issue templates, for security problems.
