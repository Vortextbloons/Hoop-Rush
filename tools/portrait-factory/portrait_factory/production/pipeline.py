"""One candidate's journey from raw image to published asset.

`process_candidate` is a pure-ish function over an image plus settings: it
returns either a rejection reason or the bytes to publish. It writes nothing;
the runner owns persistence and file layout so a failed stage never leaves a
half-published portrait behind.
"""

from __future__ import annotations

import time
from dataclasses import dataclass

import numpy as np
from PIL import Image

from ..imaging.align import HeadBox, HeadGeometryError, SilhouetteHeadDetector, plan_crop
from ..imaging.dedupe import DuplicateHit, DuplicateIndex
from ..imaging.encode import EncodeError, encode_mask, encode_portrait
from ..imaging.hashing import face_descriptor, phash
from ..imaging.jersey import (
    JerseyMask,
    JerseyMaskError,
    extract_jersey_mask,
    mask_image,
    validate_jersey_mask,
)
from ..imaging.matte import BorderColorMatte, apply_alpha, subject_fraction
from ..imaging.quality import (
    QualityVerdict,
    check_framing,
    check_front_facing,
    check_jersey,
    check_monochrome,
    check_plain_jersey,
    check_sharpness,
    check_single_subject,
    check_subject_fraction,
)
from ..settings import FactorySettings

DETECTOR = SilhouetteHeadDetector()
MATTE = BorderColorMatte()


@dataclass(frozen=True)
class ProcessedPortrait:
    portrait_image: Image.Image
    mask_image: Image.Image
    reference_image: Image.Image
    portrait_bytes: bytes
    mask_bytes: bytes
    width: int
    height: int
    phash: str
    face_descriptor: str
    head: HeadBox


class DuplicatePortrait(ValueError):
    """Raised when a publish-time duplicate check finds a near-identical face."""

    def __init__(self, hit: DuplicateHit) -> None:
        super().__init__(hit.describe())
        self.hit = hit


@dataclass(frozen=True)
class ProcessingOutcome:
    rejection: QualityVerdict | None
    result: ProcessedPortrait | None
    duplicate: DuplicateHit | None = None

    @staticmethod
    def reject(verdict: QualityVerdict) -> "ProcessingOutcome":
        return ProcessingOutcome(rejection=verdict, result=None)

    @staticmethod
    def accept(result: ProcessedPortrait) -> "ProcessingOutcome":
        return ProcessingOutcome(rejection=None, result=result)


def _record_stage(timings: dict[str, float] | None, name: str, started: float) -> None:
    if timings is not None:
        timings[name] = timings.get(name, 0.0) + (time.perf_counter() - started)


def descriptor_box(head: HeadBox, crop_size: int, edge: int) -> tuple[int, int, int, int]:
    """Head box in published-portrait pixels, scaled from the working crop.

    Duplicate signals describe the face, so the box is measured on the aligned
    working crop and then scaled onto the published resolution. Passing the whole
    frame instead made the descriptor a thumbnail of the jersey and silhouette.
    """
    scale = edge / crop_size
    return (
        round(head.x * scale),
        round(head.y * scale),
        round(head.width * scale),
        round(head.height * scale),
    )


def process_candidate(
    raw: Image.Image,
    settings: FactorySettings,
    *,
    index: DuplicateIndex | None = None,
    matte=None,
    timings: dict[str, float] | None = None,
) -> ProcessingOutcome:
    """Run alignment, matting, masking, encoding, and duplicate checks.

    When `timings` is given, per-stage seconds (matte, detect, dedupe, encode)
    are accumulated into it so the runner can report where processing time goes.
    """
    quality = settings.quality
    active_matte = matte if matte is not None else MATTE

    verdict = check_sharpness(raw, quality.min_sharpness)
    if not verdict.ok:
        return ProcessingOutcome.reject(verdict)

    raw_rgb = np.asarray(raw.convert("RGB"), dtype=np.float32)
    stage_started = time.perf_counter()
    alpha = active_matte.alpha(raw)
    _record_stage(timings, "matte", stage_started)
    verdict = check_monochrome(raw_rgb, alpha)
    if not verdict.ok:
        return ProcessingOutcome.reject(verdict)

    fraction = subject_fraction(alpha)
    verdict = check_subject_fraction(
        fraction, quality.min_subject_fraction, quality.max_subject_fraction
    )
    if not verdict.ok:
        return ProcessingOutcome.reject(verdict)

    verdict = check_single_subject(alpha)
    if not verdict.ok:
        return ProcessingOutcome.reject(verdict)

    stage_started = time.perf_counter()
    try:
        head = DETECTOR.detect(alpha)
    except HeadGeometryError as error:
        _record_stage(timings, "detect", stage_started)
        return ProcessingOutcome.reject(QualityVerdict.reject("no_head_detected", str(error)))
    _record_stage(timings, "detect", stage_started)

    verdict = check_framing(head, alpha, raw.width)
    if not verdict.ok:
        return ProcessingOutcome.reject(verdict)

    # Orientation is checked on the source at the detected head box, before the
    # crop, so a profile view cannot be normalized into an acceptable frame.
    verdict = check_front_facing(raw_rgb, head)
    if not verdict.ok:
        return ProcessingOutcome.reject(verdict)

    # A head box filled almost entirely by subject is usually a crop that lost
    # the face (hair-only or scalp close-up), not a tight portrait.
    head_box = alpha[
        max(0, head.y) : head.y + head.height,
        max(0, head.x) : head.x + head.width,
    ]
    head_coverage = float((head_box > 0.5).mean()) if head_box.size else 0.0
    if head_coverage > 0.92:
        return ProcessingOutcome.reject(
            QualityVerdict.reject(
                "cropped_hairstyle",
                f"head box is {head_coverage:.0%} subject; face likely cropped out",
            )
        )

    source = apply_alpha(raw, alpha)
    plan = plan_crop(head, raw.width, raw.height)
    cropped = source.crop((plan.left, plan.top, plan.left + plan.size, plan.top + plan.size))

    edge = settings.image.published_resolution
    portrait = cropped.resize((edge, edge), Image.Resampling.LANCZOS)

    # Mask the cropped full-resolution subject, then scale, so mask edges keep
    # the source lighting gradient rather than a resampled hard boundary.
    cropped_rgb = raw.crop((plan.left, plan.top, plan.left + plan.size, plan.top + plan.size))
    alpha_crop = alpha[plan.top : plan.top + plan.size, plan.left : plan.left + plan.size]
    crop_head = HeadBox(
        x=head.x - plan.left,
        y=head.y - plan.top,
        width=head.width,
        height=head.height,
    )
    mask_error: Exception | None = None
    jersey: JerseyMask | None = None
    try:
        jersey = extract_jersey_mask(cropped_rgb.convert("RGBA"), alpha_crop, crop_head)
        validate_jersey_mask(jersey)
    except JerseyMaskError as error:
        mask_error = error
    verdict = check_jersey(jersey, mask_error)  # type: ignore[arg-type]
    if not verdict.ok:
        return ProcessingOutcome.reject(verdict)
    assert jersey is not None
    verdict = check_plain_jersey(np.asarray(cropped_rgb, dtype=np.float32), jersey)
    if not verdict.ok:
        return ProcessingOutcome.reject(verdict)
    mask_small = mask_image(jersey).resize((edge, edge), Image.Resampling.LANCZOS)

    # Both duplicate signals describe the face, not the frame.
    stage_started = time.perf_counter()
    descriptor = face_descriptor(portrait, descriptor_box(crop_head, plan.size, edge))
    portrait_hash = phash(portrait)
    hit = index.find(portrait_hash, descriptor) if index is not None else None
    _record_stage(timings, "dedupe", stage_started)
    if hit is not None:
        return ProcessingOutcome(
            rejection=QualityVerdict.reject("duplicate", hit.describe()),
            result=None,
            duplicate=hit,
        )

    stage_started = time.perf_counter()
    try:
        encoded_portrait = encode_portrait(
            portrait,
            quality=settings.image.webp_quality,
            budget_bytes=settings.image.average_portrait_bytes,
            method=settings.image.webp_method,
        )
        encoded_mask = encode_mask(
            mask_small, quality=settings.image.mask_quality, method=settings.image.webp_method
        )
    except EncodeError as error:
        _record_stage(timings, "encode", stage_started)
        return ProcessingOutcome.reject(QualityVerdict.reject(error.reason, str(error)))
    _record_stage(timings, "encode", stage_started)

    return ProcessingOutcome.accept(
        ProcessedPortrait(
            portrait_image=portrait,
            mask_image=mask_small,
            # The full-resolution RGBA source already carries this candidate's
            # alpha, so the reference reuses it instead of re-running the matte.
            reference_image=source,
            portrait_bytes=encoded_portrait.data,
            mask_bytes=encoded_mask.data,
            width=encoded_portrait.width,
            height=encoded_portrait.height,
            phash=portrait_hash,
            face_descriptor=descriptor,
            head=head,
        )
    )
