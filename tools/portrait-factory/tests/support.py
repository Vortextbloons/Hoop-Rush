"""Shared test fixtures: a temporary factory rooted at a temp directory."""

from __future__ import annotations

import shutil
import tempfile
import unittest
from pathlib import Path

from portrait_factory.appearance.taxonomy import load_taxonomy
from portrait_factory.production.repository import ProductionRepository
from portrait_factory.settings import load_settings
from portrait_factory.store import Database

FACTORY_ROOT = Path(__file__).resolve().parent.parent


class FactoryTestCase(unittest.TestCase):
    """Owns a throwaway build directory and a real taxonomy."""

    def setUp(self) -> None:
        self.temp_dir = Path(tempfile.mkdtemp(prefix="portrait-factory-test-"))
        self.addCleanup(shutil.rmtree, self.temp_dir, ignore_errors=True)

        base = load_settings(FACTORY_ROOT / "config" / "factory.toml")
        from dataclasses import replace

        from portrait_factory.settings import PathSettings

        self.settings = replace(base, root=self.temp_dir, paths=PathSettings(build="build"))
        self.settings.ensure_directories()
        self.taxonomy = load_taxonomy(self.settings.appearance_path)
        self.database = Database(self.settings.database_path)
        self.database.initialize()
        self.repository = ProductionRepository(self.database)
