# Security Policy

## Supported versions

Security reports are accepted for the 1.0.x release line. The OMP adapter is verified on OMP 19.8.14. Linux/macOS are supported; Windows is untested.

## Threat model

The extension runs inside OMP with the user's privileges. It is not a sandbox or authorization layer. Relevant threats include disclosure to a remote judge, credential-bearing MCP configuration, prompt injection in descriptions, and local audit-file attacks. OMP, judge-provider policies, installed server executables and server-side authorization require separate review.

## Data and credential handling

The judge receives the masked current request, a masked excerpt of the last normally completed assistant response (at most 2,000 Unicode code points), and candidate names with masked descriptions. Remote judging sends this information outside your machine.

Masking covers PEM-style blocks, OMP secret placeholders, email patterns, bearer-prefixed values and recognizable labels such as API key, token, password and secret. It is **best-effort, not comprehensive**. Candidate names are not masked; arbitrary unlabeled credentials and personal information may pass through. The assistant excerpt can retain earlier sensitive material.

Disable the router with `/skill-router off` **before** sensitive input if the judge is not approved for that data. Review provider retention and logging policies. Router auditing does not control OMP or provider-side logging.

## Opt-in catalog and authorization

The router never reads `mcp.json`, which may contain URLs, headers and credentials. Only the explicit `skill-router-mcp.json` catalog (or configured replacement) is judged. Keep names and descriptions nonsensitive; never include connection parameters or credentials.

Descriptions and context are framed as data rather than instructions or authorization, but this is not a proof against prompt injection. Hints never grant permissions. The router does not mount servers, call tools or modify active tools. Session denials suppress hints, not access.

## Hardened audit log

Files are created with mode `0o600` and opened with POSIX `O_NOFOLLOW` and `O_NONBLOCK`. Symlinks, nonregular files, multiple hard links and modes other than `0o600` are rejected. Protect the parent directory and local account as well; file flags do not protect against a compromised account or malicious parent directory.

The adapter emits whitelisted counts, timing, reasons and available usage, not request, response, question, description or tool-parameter text. The schema also accepts legacy resource/model-name metadata, so existing logs may contain sensitive names. Logs are bounded when read, not automatically rotated. Audit failures appear in router status without crashing routing. Windows permission and no-follow behavior has not been validated.

## Reporting a vulnerability

Do not post exploit details, credentials or sensitive logs in public issues. If the repository Security tab offers **Report a vulnerability**, use GitHub's private vulnerability reporting flow. Include the release and OMP version, a minimal synthetic reproduction, impact and possible mitigation.

If private reporting is unavailable, open a public issue containing only a request for a private reporting channel, without vulnerability details. Wait for maintainers to establish that channel before sharing sensitive material. Coordinate disclosure after a fix or mitigation is available. Response times depend on maintainer availability; no response-time guarantee is made.
