# DumpTether

DumpTether is a task wall for the notes you write while working. Start with a title like “Get the posters printed”. Add the printer’s quote as a note, turn proof approval into a checkbox, and give pickup its own subtask if it needs a separate follow-up.

**[Open DumpTether](https://dumptether.bheldbo.dk) · [Try the tutorial](https://dumptether.bheldbo.dk/?view=tour) · [Desktop releases](https://github.com/bheldbo/DumpTether/releases)**

The tutorial works without signing in. Its example boards live in browser memory, so you can practice without changing your account. To open it again after signing in, go to **Account → Help → Open tutorial**.

## Your first board

1. Select **+** beside **Boards** and give the board a name. Each task belongs to one board. **All tasks** brings your boards together and asks you to choose a destination when creating a task.
2. On the board, choose **+ → Add task**, type a title and press Enter. You can also use **Alt+N**. The description and category are optional.
3. Open the task and type a note. Press Enter to add it or Shift+Enter for another line. Choose **Add checkbox** to track something you need to do.
4. Use **Subtasks** for work that needs its own notes. On the wall, expand **… +N** to open a hidden subtask directly. **Back** returns to the previous view. The path at the top lets you go straight to the parent or board.

Checklist progress includes boxes on the task and its subtasks. If the task has one checked box and a subtask has three of four checked, the wall shows **4/5**. Checking the last box leaves the task’s status unchanged.

Use categories, colors, status and follow-up dates to find tasks again. On a phone, open **Filters** beside search. In **Settings**, you can switch between English and Danish or choose names and colors for your statuses.

### Sharing and archiving

On the hosted app, invite people to a board or share a single top-level task. Subtasks have no separate sharing controls. Check **Account → Notifications** for invitations and shared tasks.

**Archive** keeps the task, notes and subtasks together. The archived task and its subtasks are read-only until you **Reopen** the parent from **Archive**. Deleting a subtask is permanent. Use a status such as **Done** if you want to keep it on the task.

### Using the desktop app offline

The Windows and Linux apps store tasks in SQLite on your device. You can work without a cloud account. With a server configured, sign in and choose which boards to sync.

**Sync is partial.** Linked tasks support text notes, checkbox changes and note deletion. Concurrent task edits can overwrite each other, and clearing a status, category or colour may leave the old value on the server. Avoid editing the same task on two devices at once. Task archiving and deletion do not propagate reliably. Keep a backup of local-only boards. See [desktop setup](apps/desktop/README.md) and [the sync review](docs/engineering/desktop-sync-review.md).

## Run from source

Use Git, the .NET 8 SDK and Node.js 24 with npm. Run the commands from the repository root. Start with SQLite for a single-user development session, or use PostgreSQL to test accounts and sharing.

### Quick start with SQLite

In Windows PowerShell, run

```powershell
dotnet restore DumpTether.sln
.\scripts\dev.ps1 -Target LocalBoth -OpenBrowser
```

This starts the local API and Vite in separate windows. The script installs web dependencies if needed. No Docker or Rust toolchain is required. The web app opens at [127.0.0.1:5173](http://127.0.0.1:5173).

For a manual start, run the API in one terminal

```sh
dotnet run --project src/DumpTether.Api --launch-profile DumpTether.Api.Local
```

Then run the web app in a second terminal

```sh
cd apps/web
npm ci
npm run dev
```

SQLite defaults to `%APPDATA%\DumpTether\dumptether.db` on Windows and `DumpTether/dumptether.db` under the local application data directory on Linux. Set `Database__Sqlite__Path` before starting the API to keep test data separate from your desktop data.

### Web app with PostgreSQL

Install Docker with Compose. With the default local configuration, run

```sh
docker compose up -d --wait
dotnet run --project src/DumpTether.Database --no-launch-profile -- migrate
dotnet run --project src/DumpTether.Api --launch-profile DumpTether.Api
```

Start Vite in another terminal as above. Stop the SQLite API first if it is already using port 55868. On Windows, `.\scripts\dev.ps1 -Target Backend` starts PostgreSQL, runs migrations and starts the API. Use `.\scripts\dev.ps1 -Target Web -OpenBrowser` in the other terminal.

If Vite reports `ECONNREFUSED`, check [API liveness](http://127.0.0.1:55868/health/live) and [database readiness](http://127.0.0.1:55868/health/ready). Vite forwards `/api` and `/health` to port 55868 by default. Set `VITE_PROXY_TARGET` if you use a different API address.

For local email tests, start Mailpit with `.\scripts\dev.ps1 -Target Mail` and open the [inbox](http://127.0.0.1:8025). The [Microsoft login and Mailpit guide](docs/deployment/microsoft-identity-and-mailpit.md) covers provider configuration and callbacks.

### Desktop development

The Tauri shell runs the same React UI against a local ASP.NET Core process. Install Rust with Cargo and the [desktop prerequisites](apps/desktop/README.md) for your operating system. On Windows, install the Visual Studio C++ desktop workload and WebView2.

```powershell
.\scripts\desktop.ps1 -Target Install
.\scripts\desktop.ps1 -Target Dev
```

For sync testing, `.\scripts\dev.ps1 -Target All -OpenBrowser` runs PostgreSQL, Mailpit, the hosted development API, Vite and the desktop shell together. For a Windows build, use `BuildExe` for the executable alone or `Build` for the installer.

### Configuration and maintenance

The [API settings](src/DumpTether.Api/appsettings.json) supply defaults. Environment-specific JSON and environment variables override them. The PowerShell scripts read the repository’s `.env` and then `.env.local`. See [.env.example](.env.example), [.env.local.example](.env.local.example) and the [configuration guide](docs/adr/0002-configuration.md). Keep secrets out of Git.

The [client targets](deploy/targets) hold public build metadata, including the default cloud endpoint. To generate a development build configuration, run `node scripts/configure-client.mjs --target development`. Use `--target public` to restore the checked-in release configuration before submitting changes.

| Task | Command from the repository root |
| --- | --- |
| Inspect the configured database | `dotnet run --project src/DumpTether.Database --no-launch-profile -- status` |
| Inspect the local SQLite location | `dotnet run --project src/DumpTether.Database --no-launch-profile -- local-info` |
| Seed a development database | `dotnet run --project src/DumpTether.Database --no-launch-profile -- seed-test-data` |
| Start or stop the development database | `.\scripts\db.ps1 -Action Start` or `.\scripts\db.ps1 -Action Stop` |
| Inspect build output before cleanup | `.\scripts\clean.ps1 -Target Status` |

Check the configured database before seeding or resetting it. The cleanup script’s `Generated` and `All` options include the entire repository-local `.tmp` directory. Check for any work you need to keep there first.

## Working on the code

DumpTether is a modular monolith. Web and desktop share the UI, API and task rules.

| Location | Responsibility |
| --- | --- |
| [apps/web](apps/web) | React, TypeScript, Vite and translations |
| [apps/desktop](apps/desktop) | Tauri shell, local API packaging and desktop builds |
| [DumpTether.Api](src/DumpTether.Api) | ASP.NET Core endpoints and live updates |
| [DumpTether.App](src/DumpTether.App) and [DumpTether.Domain](src/DumpTether.Domain) | Use cases, permissions and task rules |
| [DumpTether.Data](src/DumpTether.Data) and [DumpTether.Data.Sqlite](src/DumpTether.Data.Sqlite) | EF Core persistence and provider-specific migrations |
| [DumpTether.Database](src/DumpTether.Database) | Database maintenance commands |
| [DumpTether.Admin](src/DumpTether.Admin) | Operator commands for hosted accounts and sessions |

Open [DumpTether.sln](DumpTether.sln) in Visual Studio 2022 or use the CLI. See the [architecture overview](docs/adr/0001-architecture.md), [frontend structure](docs/product/web-frontend-architecture.md) and [UI guidelines](docs/product/ui-principles.md).

Run the checks from the repository root

```sh
dotnet build DumpTether.sln --configuration Release -warnaserror
dotnet test DumpTether.sln --configuration Release
npm --prefix apps/web ci
npm --prefix apps/web run lint
npm --prefix apps/web run typecheck
npm --prefix apps/web run build
```

## Hosting and releases

Start with the [Ubuntu VPS walkthrough](docs/deployment/ubuntu-vps-production.md) or [production Compose guide](docs/deployment/docker-compose-production.md). Keep PostgreSQL private, serve the public site over HTTPS and store production secrets in the server’s `.env.prod`. Back up PostgreSQL and the Data Protection keys before migrations. Verify that you can restore them.

- [Server administration](docs/deployment/operator-administration.md) covers statistics, account recovery and session management through the private CLI.
- [PostgreSQL resilience](docs/deployment/postgresql-resilience.md) covers database operations and recovery.
- Review [authentication hardening](docs/security/auth-hardening.md), [privacy readiness](docs/security/gdpr-readiness.md) and the [legal documents](docs/legal) before enabling public signup.

Pushing a `v*` tag triggers the [hosted image build](.github/workflows/hosted-release.yml) and the [desktop release](.github/workflows/desktop-release.yml). Publishing images leaves running servers unchanged. Deploy the chosen image versions separately and check both health endpoints.

## Repository notes

The [hosted terms of use](docs/legal/terms-of-use.md) cover the hosted service. The repository has no source-code license yet.

Development uses AI coding assistance. DumpTether itself has no AI features.
