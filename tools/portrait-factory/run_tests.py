"""Test runner that honors the repository's `test:quick` exclusion patterns.

`bun run check:test-exclusions` requires every workspace `test:quick` script to
mirror the manifest exclusions, so this runner accepts the same
`--path-ignore-patterns` flags and applies them with the same glob semantics
rather than ignoring them.
"""

from __future__ import annotations

import argparse
import fnmatch
import sys
import unittest
from pathlib import Path

TESTS_DIR = Path(__file__).resolve().parent / "tests"


def glob_matches(relative_path: str, pattern: str) -> bool:
    """`**/` may match zero directories, unlike `fnmatch`'s default."""
    if fnmatch.fnmatchcase(relative_path, pattern):
        return True
    if pattern.startswith("**/"):
        return fnmatch.fnmatchcase(relative_path, pattern[3:])
    return False


def discover(ignored: list[str]) -> unittest.TestSuite:
    loader = unittest.TestLoader()
    suite = unittest.TestSuite()
    for path in sorted(TESTS_DIR.glob("test_*.py")):
        relative = path.relative_to(TESTS_DIR.parent).as_posix()
        if any(glob_matches(relative, pattern) for pattern in ignored):
            continue
        suite.addTests(loader.loadTestsFromName(f"tests.{path.stem}"))
    return suite


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="run_tests")
    parser.add_argument("--path-ignore-patterns", action="append", default=[])
    parser.add_argument("-v", "--verbose", action="store_true")
    args = parser.parse_args(argv)

    result = unittest.TextTestRunner(verbosity=2 if args.verbose else 1).run(
        discover(args.path_ignore_patterns)
    )
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    sys.exit(main())
