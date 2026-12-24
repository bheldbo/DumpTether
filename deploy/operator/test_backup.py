import stat
import unittest
from unittest.mock import Mock, patch
from datetime import datetime, timezone

import report


class BackupTests(unittest.TestCase):
    def setUp(self):
        self.folder = Mock()
        self.folder.lstat.return_value = Mock(st_mode=stat.S_IFDIR | 0o700, st_uid=0)
        self.folder.__truediv__ = Mock(return_value=Mock())
        self.folder.__truediv__.return_value.exists.return_value = False
        self.archive = Mock()
        self.archive.name = "dumptether-20261224T030000Z.dump.gpg"
        self.when = datetime(2026, 12, 24, 3, tzinfo=timezone.utc).timestamp()
        self.info = Mock(st_mode=stat.S_IFREG | 0o600, st_uid=0, st_size=256, st_mtime=self.when)
        self.archive.lstat.return_value = self.info
        self.folder.iterdir.return_value = [self.archive]
        self.timer = "ActiveState=active\nUnitFileState=enabled\nNextElapseUSecRealtime=Fri 2026-12-25 02:15:00 UTC"

    def read(self, result="success"):
        with patch.object(report, "NIGHTLY", self.folder), patch.object(
            report, "run", side_effect=[self.timer, "LoadState=loaded\nResult=" + result]
        ), patch.object(report.time, "time", return_value=self.when + 300):
            return report.backup()

    def test_schedule(self):
        data = self.read()
        self.assertEqual(data["nextUtc"], "2026-12-25T02:15:00Z")
        self.assertEqual(data["ageSeconds"], 300)
        self.assertTrue(data["private"] and data["restoreVerifiedUtc"])
        self.assertEqual(data["count"], 1)

    def test_changed_file_does_not_refresh_age(self):
        self.info.st_mtime += 290
        self.info.st_mode |= 0o040
        data = self.read()
        self.assertFalse(data["private"])
        self.assertIsNone(data["restoreVerifiedUtc"])
        self.assertEqual(data["ageSeconds"], 300)

    def test_interrupted_job(self):
        self.folder.__truediv__.return_value.exists.return_value = True
        self.assertEqual(self.read()["lastResult"], "incomplete")
        self.assertEqual(self.read("exit-code")["lastResult"], "exit-code")

    def test_missing_and_symlink(self):
        self.info.st_mode = stat.S_IFLNK
        self.timer = "ActiveState=inactive\nUnitFileState=disabled"
        data = self.read()
        self.assertFalse(data["timerEnabled"] or data["timerActive"] or data["private"])
        self.assertIsNone(data["latestUtc"])
        self.assertIsNone(data["nextUtc"])
