# MCP lifecycle: Always-on / On-demand / Parked

Mounted servers can add active tool schemas to model context. Keep seldom-used servers unmounted while making approved capabilities discoverable through a separate routing catalog. The router never manages connections itself.

## Always-on

Keep servers needed in nearly every session mounted through OMP configuration. Their active tool schemas have ongoing context cost. Usually omit these servers from the router catalog: already-visible matches are filtered from hints, but catalog entries would still incur judge-request cost.

## On-demand

List safe server names and trigger-first descriptions in `~/.omp/agent/skill-router-mcp.json`, leaving the servers initially unmounted. The catalog is read on eligible turns and its descriptions enter judge requests even when no hint is selected. `mcpCatalogFile` can select another catalog relative to the agent directory.

A hint is not permission or connection configuration. First use tools already available; otherwise verify inactivity and authorization before mounting once. Unknown status is not authorization. A failed operation is not a reason to reconnect. Router hints ask the agent to leave a successfully connected server connected.

OMP command patterns:

```text
o2ctl mcp mount <name>
o2ctl mcp mount <name> -- <server-command> [args]
o2ctl mcp mount <name> --url https://mcp.example.com/mcp
```

The name-only form mounts an already configured, disabled server. Other forms require an approved executable or endpoint and any required authentication. These are patterns, not ready-to-run server installations. Configure credentials separately using OMP's approved mechanisms; never put them in the routing catalog.

## Parked

Keep unused servers neither mounted nor catalogued. They add no router-catalog or active tool-schema cost. Retain safe installation notes separately, without credentials.

To promote a Parked server, review its installation, authorization and usefulness, add a sanitized catalog entry, and leave it unmounted until needed. To demote an On-demand server, remove its catalog entry and manage any existing connection separately. Editing the catalog never disconnects a running server. Reserve Always-on status for frequent needs and review it periodically.

## Trigger-first descriptions

The judge receives the name and masked description alongside the masked request and assistant excerpt, not connection configuration. Lead with when to use a server, then capabilities and exclusions:

```json
{
  "name": "postgres",
  "description": "Use when the user asks to inspect PostgreSQL schemas or run authorized read-only SQL. Not for SQLite files, migrations, or destructive operations."
}
```

Keep descriptions within `maxDescriptionChars` (default 2,000 Unicode code points); longer masked descriptions are excluded rather than truncated. Use generic, nonsensitive names. Never include private endpoints, headers, tokens or connection strings. See the [catalog example](../examples/skill-router-mcp.example.json).

The catalog is opt-in because `mcp.json` may contain credentials. The router never reads it. Missing or invalid catalogs leave skill routing active with an incomplete-routing notice; `[]` explicitly disables MCP candidates. `/skill-router deny <server>` suppresses hints only, not tools or permissions.

## OMP exposure caveat

**OMP ignores classic Pi's `toolExposure` / `exposure` keys.** Do not use them as a way to hide mounted tool schemas or enforce authorization. Control lifecycle through mounting and catalog membership instead; tool permissions remain OMP's responsibility.

## Companion skill

The [MCP server onboarding skill](../skills/mcp-server-onboarding/SKILL.md) covers classification, safe descriptions, installation review and mount verification. It is OMP-specific, like the router adapter.
