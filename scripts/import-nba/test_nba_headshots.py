import importlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

headshots = importlib.import_module("scripts.import-nba.fetch_nba_headshots")


def response(status_code=200, content_length=None):
    headers = {} if content_length is None else {"Content-Length": str(content_length)}
    return Mock(status_code=status_code, headers=headers)


class NBAHeadshotTests(unittest.TestCase):
    def setUp(self):
        self.tempdir = tempfile.TemporaryDirectory()
        self.cache_path = Path(self.tempdir.name) / "nba_headshot_status.json"
        self.path_patch = patch.object(headshots, "NBA_HEADSHOT_STATUS_PATH", self.cache_path)
        self.path_patch.start()
        headshots._cache = {}
        headshots._cache_loaded = False
        headshots._dirty = 0

    def tearDown(self):
        self.path_patch.stop()
        self.tempdir.cleanup()

    def test_placeholder_and_missing_responses_are_false(self):
        with patch("requests.head", return_value=response(200, headshots.NBA_PLACEHOLDER_BYTES)):
            self.assertIs(headshots.nba_headshot_available("1"), False)
        with patch("requests.head", return_value=response(404)):
            self.assertIs(headshots.nba_headshot_available("2"), False)
        headshots.flush_cache()
        cached = json.loads(self.cache_path.read_text(encoding="utf-8"))
        self.assertEqual(cached, {"1": False, "2": False})

    def test_real_headshot_is_true(self):
        with patch("requests.head", return_value=response(200, 198447)):
            self.assertIs(headshots.nba_headshot_available("2544"), True)

    def test_transient_failure_is_not_cached_or_annotated(self):
        with patch("requests.head", side_effect=OSError("connection reset")):
            self.assertIsNone(headshots.nba_headshot_available("3"))
        with patch("requests.head", return_value=response(503)):
            self.assertIsNone(headshots.nba_headshot_available("4"))
        player = {"playerExternalId": "3", "altIds": {}}
        with patch("requests.head", side_effect=OSError("connection reset")):
            headshots.annotate_nba_headshots([player])
        self.assertEqual(player["altIds"], {})
        headshots.flush_cache()
        self.assertFalse(self.cache_path.exists())


if __name__ == "__main__":
    unittest.main()
