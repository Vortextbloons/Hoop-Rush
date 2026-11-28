"""Duplicate and near-duplicate detection against the published library.

Two signals: a perceptual hash for structural near-copies, and a coarse face
descriptor for the same face restyled by a different seed or prompt. Both are
compared against every published portrait, which is cheap at library scale
because hashes are short fixed-length strings held in one table.
"""

from __future__ import annotations

from dataclasses import dataclass

from .hashing import descriptor_similarity, phash_distance


@dataclass(frozen=True)
class DuplicateHit:
    portrait_id: str
    kind: str
    distance: int
    similarity: float

    def describe(self) -> str:
        if self.kind == "phash":
            return f"phash distance {self.distance} to {self.portrait_id}"
        return f"face similarity {self.similarity:.3f} to {self.portrait_id}"


class DuplicateIndex:
    """In-memory index of published hashes."""

    def __init__(
        self,
        *,
        max_phash_distance: int,
        max_face_similarity: float,
    ) -> None:
        self.max_phash_distance = max_phash_distance
        self.max_face_similarity = max_face_similarity
        self._entries: list[tuple[str, str, str]] = []

    def __len__(self) -> int:
        return len(self._entries)

    def add(self, portrait_id: str, phash: str, descriptor: str) -> None:
        self._entries.append((portrait_id, phash, descriptor))

    def replace_all(self, entries: list[tuple[str, str, str]]) -> None:
        self._entries = list(entries)

    def find(
        self, phash: str, descriptor: str, *, ignore: str | None = None
    ) -> DuplicateHit | None:
        best: DuplicateHit | None = None
        for portrait_id, known_phash, known_descriptor in self._entries:
            if portrait_id == ignore:
                continue
            distance = phash_distance(phash, known_phash)
            if distance <= self.max_phash_distance:
                candidate = DuplicateHit(portrait_id, "phash", distance, 0.0)
                if best is None or distance < best.distance:
                    best = candidate
                continue
            similarity = descriptor_similarity(descriptor, known_descriptor)
            if similarity >= self.max_face_similarity:
                candidate = DuplicateHit(portrait_id, "face", distance, similarity)
                if best is None or similarity > best.similarity:
                    best = candidate
        return best
