#!/usr/bin/python3 -I
"""Fixed read-only report for the DumpTether operator SSH account."""
import json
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
        env={"PATH": "/usr/bin:/bin", "HOME": "/root", "LANG": "C.UTF-8"},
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


def snapshot():
    result = {"version": 1, "stats": None, "users": [], "host": host(), "services": []}
    unavailable = (subprocess.SubprocessError, OSError, ValueError, TypeError, KeyError)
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
