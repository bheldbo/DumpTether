#!/usr/bin/python3 -I
"""Fixed read-only report for the DumpTether operator SSH account."""
import json
from datetime import datetime, timezone
import stat
import time
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys

DOCKER = "/usr/bin/docker"
COMPOSE = [DOCKER, "compose", "--env-file", ".env.prod", "-f", "docker-compose.prod.yml"]
REPORT = ["exec", "-T", "api", "dotnet", "/tools/admin/DumpTether.Admin.dll", "report"]
# The proxy has both the production hostname and access to the private API network.
READY = ["exec", "-T", "reverse-proxy", "sh", "-ec",
         'wget -q -T 3 -O - --header="Host: $DUMPTETHER_DOMAIN" http://api:8080/health/ready']
SERVICE = (
    '{"service":{{json (index .Config.Labels "com.docker.compose.service")}},'
    '"image":{{json .Config.Image}},"state":{{json .State.Status}},'
    '"health":{{if .State.Health}}{{json .State.Health.Status}}{{else}}""{{end}},'
    '"restarts":{{.RestartCount}}}'
)
COUNTS = ("registeredUserCount", "activeUserCount", "confirmedUserCount", "activeSessionCount",
          "recentlySeenSessionCount", "boardCount", "activeTaskCount", "archivedTaskCount")


def run(command, timeout=5):
    return subprocess.run(
        command, cwd="/opt/dumptether", timeout=timeout, check=True,
        env={"PATH": "/usr/bin:/bin", "HOME": "/root", "LANG": "C.UTF-8", "TZ": "UTC"},
        stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdout=subprocess.PIPE,
        encoding="utf-8",
    ).stdout


def services():
    ids = run(COMPOSE + ["ps", "--all", "--quiet"]).split()
    if not ids or not all(re.fullmatch("[a-f0-9]{12,64}", key) for key in ids):
        return []
    lines = run([DOCKER, "container", "inspect", "--format", SERVICE, *ids])
    return [json.loads(line) for line in lines.splitlines()]


def host():
    mem = {line.split(":")[0]: int(line.split()[1]) // 1024
           for line in Path("/proc/meminfo").read_text().splitlines()
           if line.startswith(("MemTotal:", "MemAvailable:"))}
    disk = shutil.disk_usage("/opt/dumptether")
    return {
        "name": socket.gethostname(), "load1": os.getloadavg()[0], "cores": os.cpu_count() or 1,
        "memoryTotalMiB": mem["MemTotal"], "memoryFreeMiB": mem["MemAvailable"],
        "diskTotalGiB": disk.total // 2**30, "diskFreeGiB": disk.free // 2**30,
        "uptimeSeconds": int(float(Path("/proc/uptime").read_text().split()[0])), "ready": False,
    }


def accounts():
    data = json.loads(run(COMPOSE + REPORT, timeout=15))
    if data["version"] != 1 or len(data["users"]) > 500:
        raise ValueError("Unsupported report")
    # Keep the outbound schema explicit even when the CLI grows new fields.
    stats = {key: int(data["stats"][key]) for key in COUNTS}
    stats["generatedAt"] = data["stats"]["generatedAt"]
    fields = ("email", "isActive", "confirmed", "activeSessionCount", "ownedBoardCount",
              "createdAt", "lastLoginAt")
    optional = ("id", "lastSeenAt", "lastDevice", "lastSessionType", "lastCountry", "hasPassword")
    users = [{**{key: row[key] for key in fields}, **{key: row.get(key) for key in optional}}
             for row in data["users"]]
    return stats, users


NIGHTLY = Path("/var/backups/dumptether/nightly")


def backup():
    def show(unit, fields):
        output = run(["/usr/bin/systemctl", "show", "dumptether-backup." + unit,
                      "--property=" + fields], timeout=2)
        return dict(line.split("=", 1) for line in output.splitlines() if "=" in line)

    timer = show("timer", "ActiveState,UnitFileState,NextElapseUSecRealtime")
    job = show("service", "Result,ActiveState,LoadState")
    try:
        next_time = datetime.strptime(timer.get("NextElapseUSecRealtime", ""),
                                      "%a %Y-%m-%d %H:%M:%S UTC").isoformat() + "Z"
    except ValueError:
        next_time = None
    directory = NIGHTLY.lstat()
    if not stat.S_ISDIR(directory.st_mode):
        raise ValueError("Invalid backup directory")
    private = directory.st_uid == 0 and directory.st_mode & 0o077 == 0
    items = []
    for path in NIGHTLY.iterdir():
        if not re.fullmatch(r"dumptether-[0-9]{8}T[0-9]{6}Z\.dump\.gpg", path.name):
            continue
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o077:
            private = False
        if stat.S_ISREG(info.st_mode):
            published = datetime.strptime(path.name, "dumptether-%Y%m%dT%H%M%SZ.dump.gpg")
            items.append((published.replace(tzinfo=timezone.utc), info))
    published, latest = max(items, default=(None, None))
    stamp = published.isoformat() if published else None
    verified = latest and latest.st_size and abs(latest.st_mtime - published.timestamp()) <= 2
    result = job.get("Result") if job.get("LoadState") == "loaded" else None
    if (NIGHTLY / ".unverified").exists() and job.get("ActiveState") != "activating":
        result = "incomplete" if result in (None, "success") else result
    return {
        "timerActive": timer.get("ActiveState") == "active",
        "timerEnabled": timer.get("UnitFileState") == "enabled",
        "nextUtc": next_time, "lastResult": result or "unknown",
        "latestUtc": stamp, "ageSeconds": int(time.time() - published.timestamp()) if published else None,
        "sizeBytes": latest.st_size if latest else 0, "count": len(items), "private": private,
        # Only a successfully decrypted and restored archive is renamed into this namespace.
        "restoreVerifiedUtc": stamp if verified else None,
    }


def snapshot():
    result = {"version": 1, "stats": None, "users": [], "host": host(), "services": []}
    unavailable = (subprocess.SubprocessError, OSError, ValueError, TypeError, KeyError)
    try:
        result["backup"] = backup()
    except unavailable:
        result["backup"] = None
    try:
        result["services"] = services()
    except unavailable:
        pass
    try:
        result["host"]["ready"] = json.loads(run(COMPOSE + READY))["status"] == "healthy"
    except unavailable:
        pass
    try:
        result["stats"], result["users"] = accounts()
    except unavailable:
        pass
    return result


if __name__ == "__main__":
    if len(sys.argv) != 1:
        sys.exit(2)
    try:
        print(json.dumps(snapshot(), allow_nan=False))
    except (OSError, ValueError, KeyError):
        sys.exit("Operator report unavailable.")
