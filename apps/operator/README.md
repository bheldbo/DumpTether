# DumpTether Operator for Windows

Open DumpTether.Operator.exe, review **SSH request**, then click **Connect via SSH**. Refresh opens a new connection. Clear, minimize or wait five minutes to clear the snapshot. The PC must have Windows OpenSSH, .NET 8 Desktop Runtime, the verified server key in known_hosts and the operator identity in the SSH agent.

The dashboard shows the one-minute load average, available memory and disk, uptime, API readiness and account totals. Containers shows state, health checks and restart counts. Users filters up to 500 loaded accounts by email. Times are local to the PC. This is a snapshot. A recently active session does not prove that a person is online.

## Account support

Select an account under **Users** to see last login, most recent session
activity, device and estimated country at sign-in. The device label can be
user supplied. Country can reflect a VPN. Older sessions have no country.

To use **Send reset link** or **Sign out all sessions**, enter an audit reason,
check the account and host in the confirmation, then confirm. The reset email
goes only to the confirmed account address. The user chooses their own password.
Refresh after an action. If SSH disconnects, check the audit log before retrying.

## Install

1. Publish the API with the version 1 admin report. Install the reviewed LF copy of `deploy/operator/report.py` as root-owned `/usr/local/sbin/dumptether-report`, mode 0755. It assumes the existing production Compose layout in /opt/dumptether. Verify the deployment owner and write permissions before authorizing an operator.
2. Use a dedicated SSH identity restricted to this one command. Limit sudo to the fixed report with no arguments, disable forwarding and interactive shells. Ensure the operator cannot change the wrapper, Compose inputs or Docker configuration. Using a pre-existing administrator identity retains all its server privileges. The UI cannot restrict what that identity does outside the application.
3. Build from the repository root with `dotnet publish apps/operator -c Release --self-contained false -o releases/Operator`. Keep the published files together. Create `connection.local.json` beside the executable and keep it private.

```json
{"host":"example.org","user":"operator","identityFile":"dumptether-operator"}
```

The identity file is a filename under your Windows .ssh directory. Only port 22 is used. SSH configuration files are ignored. Verify the host fingerprint independently before first use. Never disable host key checking. No passwords, keys or account records belong in the settings file.

For write access, install `deploy/operator/action.py` separately as root-owned
`/usr/local/sbin/dumptether-action`, mode 0755, using LF line endings. Only
authorize this exact sudo command without arguments for designated operators.
A key restricted to the report alone must remain read-only. Add
`"enableActions": true` to the connection JSON only for authorized accounts.
The client switch controls presentation. Server permissions enforce access.

Run the executable with `--verify` to test the transport without showing account data. Exit 0 means the host, containers and application returned a ready report. Exit 1 indicates a connection or format error and 2 means partial results. Account actions are disabled by default. Run `python -B -m unittest discover -s deploy/operator` to test the report wrapper without contacting Docker.
