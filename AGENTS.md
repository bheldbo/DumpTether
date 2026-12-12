# AGENTS.md

## Product

This project is called DumpTether.

DumpTether is a lightweight personal task-and-note system that turns messy working notes into structured tasks with history, checklists, filters, and a simple archive.

The product should feel like a plain personal task wall with structured notes inside each task and powerful filtering when needed.

It is not a Jira clone.
It is not a timeline-heavy audit system.
It is not a generic notes app.
It is not a kanban-first project manager.
It is not a complex import or parser tool.

## Core rules

- Everything is a task.
- A title is enough to create a task. A description is optional.
- Notes are text with an optional checkbox. Count active checkbox notes on the task and all readable direct subtasks once. Keep status independent.
- Task history should be useful evidence, not timeline ceremony.
- Task templates are retired from the product UI. Preserve stored fields and compatibility for older clients.
- Boards group tasks into areas of work or life.
- A task belongs to one board and can have multiple categories.
- Projects are legacy terminology, not a separate product concept.
- Temporary and reusable filters define how users narrow a board or All Tasks.
- Organization-managed saved views are deferred enterprise behavior.
- Archiving is direct and preserves timeline evidence; it does not require a resolution or note.
- Sharing, calendar, email and AI are extensions.

## Architecture

Use a modular monolith.

Code projects:

- apps/web: React + TypeScript + Vite frontend
- src/DumpTether.Api: ASP.NET Core API
- src/DumpTether.Domain: domain model and business rules
- src/DumpTether.App: application services/use cases
- src/DumpTether.Data: EF Core persistence
- src/DumpTether.Database: runnable database maintenance shell for migrations/local data chores

Do not introduce microservices.
Do not introduce AI features into the MVP.
Do not introduce MCP into the MVP.
Do not introduce calendar/email integrations into the MVP.

## Refactor notes

- If you find historical, legacy, duplicated or unused code while working, do not derail the active task unless it is blocking or dangerous.
- Record the finding in `docs/engineering/refactor-backlog.md` with context, affected files and why it can wait.
- Prefer small cleanup commits when the cleanup is directly adjacent to the active work.
- Prefer backlog notes when the cleanup crosses feature boundaries or would distract from the user's current goal.

## GitHub issue hygiene

- Before starting a work packet, inspect related open issues and milestones when GitHub is available.
- Do not create duplicate issues. Add reproduction details, acceptance criteria, or architecture context to an existing issue when it already covers the finding.
- Record out-of-scope defects discovered during implementation in `docs/engineering/refactor-backlog.md` and create or update a GitHub issue when the finding is user-visible, risky, or needs a future work packet.
- Before opening or merging a pull request, reconcile the related issues. Close only issues fully implemented and verified by the run; comment on partially covered issues with the remaining work.
- Reference the relevant issue in the branch and pull request when the work started from an issue.

## Context map

Use these docs as the repo grows instead of rediscovering the same decisions from code alone:

- Product direction: `docs/product/product-brief.md`, `docs/product/product-principles.md`, `docs/product/ui-principles.md`, `docs/product/roadmap.md`
- Future teams/enterprise direction: `docs/product/enterprise-teams.md`
- Frontend structure: `docs/product/web-frontend-architecture.md`
- Core architecture/config: `docs/adr/0001-architecture.md`, `docs/adr/0002-configuration.md`
- Desktop/offline/sync: `docs/adr/0003-desktop-offline-architecture.md`, `docs/adr/0006-local-offline-runtime-and-sync.md`
- Auth/security: `docs/adr/0004-auth-server-sync-readiness.md`, `docs/security/auth-hardening.md`, `docs/security/security-principles.md`
- Archive behavior (superseded policy decision): `docs/adr/0007-effective-archive-policy.md`
- Task hierarchy: `docs/adr/0011-task-subtask-hierarchy.md`
- Transactional email: `docs/adr/0008-transactional-email-boundary.md`
- Server operations/admin: `docs/adr/0009-server-operations-and-administration.md`
- Legal/privacy: `docs/adr/0010-legal-privacy-foundation.md`, `docs/legal/terms-of-use.md`, `docs/legal/privacy-notice.md`, `docs/security/gdpr-readiness.md`
- Live collaboration: `docs/adr/0005-live-collaboration-signalr.md`
- Deployment: `docs/deployment/docker-compose-production.md`, `docs/deployment/ubuntu-vps-production.md`, `docs/deployment/microsoft-identity-and-mailpit.md`, `docs/deployment/postgresql-resilience.md`
- Deferred cleanup: `docs/engineering/refactor-backlog.md`

When a feature touches one of these areas, skim the matching docs first and update them when the decision changes.

## Agent operating model

Use `.agents/README.md` to select roles, reasoning effort and workflow.

- The main thread is the Coordinator and owns integration.
- The human owner is the final product authority.
- Product ambiguity requires a Product Owner readback before implementation.
- Persistence, authorization, sync, public API, configuration, deployment,
  module-boundary, or multi-client changes require an architecture screen.
- Implementation uses bounded vertical work packets with one owner.
- Significant changes receive independent review and appropriate verification.
- Use Security and UX reviewers only when their documented triggers apply.
- Concurrent agents must have disjoint deliverables and write scopes.
- Skip roles that do not own a distinct decision or artifact.

## Backend rules

- Use C# and ASP.NET Core.
- Use `TaskItem`, not `Task`.
- Keep domain logic out of controllers.
- Controllers call application services.
- Application services enforce use cases.
- Domain entities enforce core invariants.
- Every meaningful task change should create a TaskTimelineEntry.
- Archiving must preserve task history and create timeline evidence.
- Do not delete timeline history.
- Do not store deployment secrets in source control.

## Configuration rules

Separate configuration into three categories:

1. Deployment/runtime configuration
   - connection strings
   - signing keys
   - external API keys
   - SMTP credentials
   - storage paths

2. User/workspace configuration
   - legacy templates and fields
   - temporary and reusable filters
   - categories
   - display preferences

3. Integration configuration
   - provider settings in the database
   - credentials/secrets in secret storage

Never commit real secrets.

## Frontend rules

- Use React + TypeScript.
- Keep task field rendering modular.
- New field types must include renderer and editor support.
- Prefer a plain task wall with simple task units.
- Let users create their own statuses, categories, and task colors.
- Make note entry fast, with minimal overhead.
- Prefer simple list/table/detail views before kanban.
- The task detail page must integrate the board and parent path, Back, description, checklist progress and compact note history. The wall expands hidden child notes inline.

## Frontend architecture rules

- Treat `apps/web/src/App.tsx` as app composition and cross-feature orchestration. Do not add large feature UI directly to it.
- Put feature-owned UI in `apps/web/src/features/<feature>/`.
- Put reusable primitives in `apps/web/src/components/`.
- Keep API access in `apps/web/src/api.ts`; feature components should receive data and callbacks through props.
- Keep shared formatting, filtering, layout and field logic in narrow utility modules instead of duplicating it inside components.
- Keep localization strings in the localization module; do not hardcode user-facing English or Danish inside feature components.
- Prefer typed DTOs from `apps/web/src/types.ts` over feature-local response shapes.
- Use toasts for recoverable user-facing errors. Use blocking page errors only when the page cannot function.
- Backend authorization and validation are authoritative. Frontend checks are only for a smoother user experience.
- Responsive work must be checked across desktop, tablet and phone widths when the affected UI is visible there.

When adding a feature:

1. Add backend/domain/app/data behavior and tests when the feature changes business behavior.
2. Add or update API DTOs and client API functions before wiring UI.
3. Add the UI as a feature module, with small reusable components extracted when they cross feature boundaries.
4. Add localization keys for visible text.
5. Run the backend and frontend checks listed below, or explain why a check could not run.

## Database rules

- Use PostgreSQL.
- Use EF Core migrations.
- Do not change persisted entities without a migration.
- Use JSON for flexible configuration and field values only where appropriate.
- Keep core concepts relational.
- Keep domain entities in `DumpTether.Domain`.
- Keep application repository/use-case interfaces in `DumpTether.App`.
- Keep EF Core mappings, repositories and migrations in `DumpTether.Data`.
- Use `DumpTether.Database` for runnable database maintenance; do not turn the API into a database console.

## Testing rules

Backend:
- dotnet test

Frontend:
- npm run lint
- npm run typecheck
- npm run build

If tests cannot be run, explain why.

## Pull request rules

Every PR must include:

- Summary
- What changed
- Tests run
- Risks
- Follow-up work
