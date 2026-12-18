# ADR 0009: Server operations and administration

## Status

Accepted and initially implemented by `DumpTether.Admin`.

## Context

Workspace Owner, Member and Guest roles govern product data. They are not
server-operator roles. A server operator can affect every account, session and
deployment on one hosted DumpTether installation, so exposing those actions in
the ordinary web, desktop or mobile client would enlarge the public attack
surface and blur two different authorization boundaries.

DumpTether also needs deployment health and security notifications. The API
cannot reliably report that it has stopped, because a stopped process cannot
send its own alert.

## Decision

The first administration surface is a separate server-side operations CLI:

```text
SSH key or private VPN
  -> restricted operating-system account
  -> DumpTether operations CLI or one-shot container
  -> application-level operator use cases
  -> PostgreSQL
```

The CLI will not publish a network port and will not be bundled into ordinary
clients. It will reuse application services instead of editing database tables
directly. `DumpTether.Database` remains the migrations and maintenance tool;
account and session operations belong in a separate operations host.

A future graphical admin host may bind to loopback only and be reached through
an SSH tunnel or private VPN. Network location is an extra boundary, not a
replacement for operator authentication, short sessions, CSRF protection and
authorization.

Operators see account, session, usage and deployment metadata by default, not
private task or note content. Locking an account revokes its sessions and live
connections. Every privileged mutation is recorded in an append-only operator
audit log with actor, action, target, reason and time. Metadata reads remain
visible to the restricted operating-system account and should be covered by
SSH/system audit logs. Passwords, session tokens, secrets and unrestricted raw
network history are never printed or logged.

Service availability is monitored externally against `/health/live` and
`/health/ready`. The external monitor may send email or another alert when the
API or VPS is unavailable. Administrative security events may use the normal
transactional email provider while the API is running.

High-risk operator mutations may notify a configured security address after the
audit record is committed. Notification failure must not erase or roll back the
audit evidence, and alert delivery credentials remain server-side secrets.

## Personal operator client (#72)

The separate Windows application uses the operator's SSH
client and host-key verification. Keep the privileged tool on the VPS. Restrict
the SSH identity to an allowlisted server wrapper that accepts specific reports
and returns versioned JSON. Keep shell strings, Docker privileges, database
credentials and raw SQL out of the client. Do not expose a new public port.

The fixed server report returns v1 JSON with resource and container health, aggregate counts and up to 500 account summaries. See [the Windows client](../../apps/operator/README.md). Label recent sessions
as estimates. Historical trends require deliberate collection, retention and
access decisions. Avoid caching identifiable results on the PC. The read-only command stays separate from the optional
`dumptether-action` wrapper. Only an SSH identity authorized for that command
can send a reset link or revoke sessions. The wrapper derives the actor from
sudo, validates a bounded JSON request and supplies it to the CLI over stdin.
The application checks the account ID and email together. A reset requires a
confirmed active password account and uses the ordinary recovery mail flow.
Never send a password, display a reset token or retry an uncertain result automatically.

A deployment may retain a two-letter sign-in country with each session.
Only enable this behind a proxy that overwrites the internal header from
verified Cloudflare peers and strips it for direct connections. Never use
country as identity evidence or for authorization.

## Consequences

- There is no `Admin` workspace role.
- Server administration is unavailable from public product clients.
- SSH/VPN and operating-system hardening remain part of the deployment model.
- A compromised product account does not automatically gain an administration
  surface.
- Operations tooling can be added without duplicating domain rules or granting
  direct database access to a browser.

## Non-goals

- No public administration endpoint or generic GUI command execution.
- No task-content inspection is granted to operators.
- No assumption is made that one VPS can monitor its own complete failure.
