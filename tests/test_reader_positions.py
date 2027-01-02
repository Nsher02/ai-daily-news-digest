"""Run the dependency-free JavaScript reading-state regressions in offline CI."""
from pathlib import Path
import subprocess
import unittest


class ReaderPositionTests(unittest.TestCase):
    def test_device_local_restart_recovery_and_storage_failures(self):
        result = subprocess.run(['node', 'tests/test_reader_positions.cjs'],
                                cwd=Path(__file__).resolve().parents[1],
                                capture_output=True, text=True, timeout=15)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
