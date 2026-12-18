#!/usr/bin/python3 -I
"""Separate, write-capable SSH command. Never authorize it for report-only identities."""
import json
import os
import re
import subprocess
import sys
import uuid

COMMAND = ["/usr/bin/docker", "compose", "--env-file", ".env.prod", "-f",
           "docker-compose.prod.yml", "exec", "-T", "api", "dotnet",
           "/tools/admin/DumpTether.Admin.dll", "action"]
SUCCESS = {"send-password-reset": "reset-sent", "revoke-sessions": "sessions-revoked"}
FAILURES = {"account-unavailable", "invalid-request", "action-failed", "delivery-failed"}


def execute(raw, operator):
    if len(raw) > 4096 or not re.fullmatch(r"[a-z_][a-z0-9_-]{0,31}", operator):
        raise ValueError()
    data = json.loads(raw)
    if not isinstance(data, dict) or set(data) != {"action", "userId", "email", "reason"}:
        raise ValueError()
    if any(not isinstance(value, str) or not value.strip() or not value.isprintable()
           for value in data.values()):
        raise ValueError()
    if (data["action"] not in SUCCESS or len(data["reason"]) > 300 or len(data["email"]) > 320
            or uuid.UUID(data["userId"]).int == 0):
        raise ValueError()
    data["actor"] = "ssh:" + operator
    result = subprocess.run(
        COMMAND, cwd="/opt/dumptether", timeout=40, check=False,
        env={"PATH": "/usr/bin:/bin", "HOME": "/root", "LANG": "C.UTF-8"},
        input=json.dumps(data, ensure_ascii=False), stderr=subprocess.DEVNULL,
        stdout=subprocess.PIPE, encoding="utf-8")
    reply = json.loads(result.stdout)
    code = reply["code"]
    if result.returncode == 0 and reply["ok"] is True and code == SUCCESS[data["action"]]:
        count = reply.get("revokedCount")
        if code == "sessions-revoked" and (type(count) is not int or count < 0):
            raise ValueError()
        return {"ok": True, "code": code, "revokedCount": count if code == "sessions-revoked" else None}
    if result.returncode != 0 and reply["ok"] is False and code in FAILURES:
        return {"ok": False, "code": code}
    raise ValueError()


if __name__ == "__main__":
    if len(sys.argv) != 1:
        sys.exit(2)
    try:
        print(json.dumps(execute(sys.stdin.buffer.read(4097), os.environ.get("SUDO_USER", ""))))
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError, RecursionError):
        sys.exit("Operator action result unavailable.")
