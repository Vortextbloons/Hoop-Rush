"""Hoop Rush portrait factory.

Local-only utility that generates, processes, validates, and publishes
fictional basketball player portraits. It is intentionally independent of the
game: nothing here imports from `apps/web` or `packages/*`, and the game never
runs this code.
"""

from __future__ import annotations

__all__ = ["__version__"]

__version__ = "0.1.0"
