import json
import subprocess
import unittest
from unittest.mock import patch

import action


class ActionTests(unittest.TestCase):
    request = dict(action="send-password-reset", email="test@example.org",
                   userId="c0335d25-3360-4235-b341-77a292b291aa", reason="Support request")

    @patch.object(subprocess, "run")
    def test_strict_request(self, run):
        for extra in [dict(action="delete"), dict(actor="forged"), dict(reason=""),
                      dict(email="x\ny"), dict(userId=""), dict(reason="a"*301)]:
            with self.assertRaises(ValueError):
                action.execute(json.dumps({**self.request, **extra}), "operator")
        run.assert_not_called()

    @patch.object(subprocess, "run")
    def test_no_shell_or_private_output(self, run):
        run.return_value = subprocess.CompletedProcess([], 0,
            stdout='{"ok":true,"code":"reset-sent","token":"secret"}')
        reply = action.execute(json.dumps(self.request), "operator")
        self.assertEqual(run.call_args.args[0], action.COMMAND)
        self.assertFalse(run.call_args.kwargs.get("shell"))
        self.assertEqual(json.loads(run.call_args.kwargs["input"])["actor"], "ssh:operator")
        self.assertNotIn("secret", json.dumps(reply))

    @patch.object(subprocess, "run")
    def test_reject_mismatched_response(self, run):
        run.return_value = subprocess.CompletedProcess([], 0,
            stdout='{"ok":true,"code":"sessions-revoked","revokedCount":4}')
        with self.assertRaises(ValueError):
            action.execute(json.dumps(self.request), "operator")
        data = dict(self.request, action="revoke-sessions")
        self.assertEqual(action.execute(json.dumps(data), "operator")["revokedCount"], 4)

    @patch.object(subprocess, "run")
    def test_failure_is_sanitized(self, run):
        run.return_value = subprocess.CompletedProcess([], 3,
            stdout='{"ok":false,"code":"delivery-failed","error":"secret"}')
        self.assertEqual(action.execute(json.dumps(self.request), "operator"),
                         {"ok": False, "code": "delivery-failed"})
