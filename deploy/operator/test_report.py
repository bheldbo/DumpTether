"""Run with python -m unittest discover -s deploy/operator."""
import json
import subprocess
import unittest
from unittest.mock import patch

import report


class ReportTests(unittest.TestCase):
    def setUp(self):
        monitor = patch.object(report, "backup", side_effect=OSError)
        monitor.start()
        self.addCleanup(monitor.stop)
        self.payload = {
            "version": 1,
            "stats": {**dict.fromkeys(report.COUNTS, 2), "generatedAt": "2026-01-02T00:00:00Z"},
            "users": [{"email": "test@example.com", "confirmed": True, "isActive": True,
                       "activeSessionCount": 1, "ownedBoardCount": 3, "createdAt": "2026-01-01T00:00:00Z",
                       "lastLoginAt": None, "private": "SECRET"}],
        }

    def fake_run(self, command, **kwargs):
        self.assertEqual(kwargs["cwd"], "/opt/dumptether")
        self.assertEqual(kwargs["stdin"], subprocess.DEVNULL)
        self.assertEqual(kwargs["stderr"], subprocess.DEVNULL)
        self.assertNotIn("DOCKER_HOST", kwargs["env"])
        self.assertFalse(kwargs.get("shell"))
        if command == report.COMPOSE + ["ps", "--all", "--quiet"]:
            text = "a" * 64
        elif command == [report.DOCKER, "container", "inspect", "--format", report.SERVICE, "a" * 64]:
            text = '{"service":"api","image":"image","state":"running","health":"","restarts":1}'
        elif command == report.COMPOSE + report.READY:
            text = '{"status":"healthy"}'
        elif command == report.COMPOSE + report.REPORT:
            text = json.dumps(self.payload)
        else:
            self.fail(f"Unexpected command {command}")
        return subprocess.CompletedProcess(command, 0, stdout=text)

    @patch.object(report, "host", return_value={"ready": False})
    def test_only_selected_fields_leave_server(self, _):
        with patch.object(subprocess, "run", side_effect=self.fake_run):
            data = report.snapshot()
        self.assertTrue(data["host"]["ready"])
        self.assertEqual(data["stats"]["registeredUserCount"], 2)
        self.assertIsNone(data["users"][0]["lastLoginAt"])
        self.assertNotIn("SECRET", json.dumps(data))
        self.assertEqual(data["services"][0]["restarts"], 1)

    @patch.object(report, "host", return_value={"ready": False})
    def test_partial_snapshot_during_api_outage(self, _):
        def offline(command, **kwargs):
            if "exec" in command:
                raise subprocess.TimeoutExpired(command, 1, stderr="SECRET")
            return self.fake_run(command, **kwargs)
        with patch.object(subprocess, "run", side_effect=offline):
            data = report.snapshot()
        self.assertFalse(data["host"]["ready"])
        self.assertIsNone(data["stats"])
        self.assertEqual(data["users"], [])
        self.assertEqual(data["services"][0]["service"], "api")
        self.assertNotIn("SECRET", json.dumps(data))

    @patch.object(report, "host", return_value={"ready": False})
    def test_future_version_does_not_expose_users(self, _):
        self.payload["version"] = 2
        with patch.object(subprocess, "run", side_effect=self.fake_run):
            data = report.snapshot()
        self.assertIsNone(data["stats"])
        self.assertEqual(data["users"], [])

    def test_unexpected_id_stops_inspection(self):
        with patch.object(report, "run", return_value="--help") as run:
            self.assertEqual(report.services(), [])
            run.assert_called_once()
