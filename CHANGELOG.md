# Changelog

All notable changes are documented here. The format follows Keep a Changelog and version numbers follow Semantic Versioning.

## [Unreleased]

## [1.0.0] - 2026-12-25

### Added

- Smart skill and opt-in MCP routing through OMP's configured judge role.
- Agent-only hints with incomplete-routing notices and stale-result cancellation.
- `/skill-router` commands: `status`, `threshold`, `deny`, `undeny`, `log`, `on` and `off`.
- Optional runtime configuration with safe per-field defaults and no predefined core skills.
- Explicit MCP routing catalog, separate from credential-bearing connection configuration.
- Batch planning, bounded concurrency and a shared evaluation deadline.
- Local UTF-8 token estimates and separate available model-usage accounting.
- Hardened metadata audit log with `0o600`, `O_NOFOLLOW` and bounded recent-window summaries.
- Best-effort masking of recognizable credentials and email patterns before judging.
- Portable unit and hook tests, English documentation, MIT license, configuration examples and issue templates.
- Three-tier MCP lifecycle guide and companion MCP onboarding skill.

### Compatibility

- OMP-only adapter, verified on OMP 19.8.14; classic Pi is not supported by this adapter.
- Harness-agnostic core without OMP imports.
- Linux/macOS supported; Windows untested.
