"""One candidate's journey from raw image to published asset.

`process_candidate` is a pure-ish function over an image plus settings: it
returns either a rejection reason or the bytes to publish. It writes nothing;
the runner owns persistence and file layout so a failed stage never leaves a
half-published portrait behind.
"""

from __future__ import annotations

from dataclasses import dataclass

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
    check_jersey,
    check_sharpness,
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


def _prepare_reference(raw: Image.Image, settings: FactorySettings, matte) -> Image.Image:
    """Full-resolution RGBA reference kept for a small sample of portraits."""
    alpha = matte.alpha(raw)
    return apply_alpha(raw, alpha)


def process_candidate(
    raw: Image.Image,
    settings: FactorySettings,
    *,
    index: DuplicateIndex | None = None,
    matte=None,
) -> ProcessingOutcome:
    """Run alignment, matting, masking, encoding, and duplicate checks."""
    quality = settings.quality
    active_matte = matte if matte is not None else MATTE

    verdict = check_sharpness(raw, quality.min_sharpness)
    if not verdict.ok:
        return ProcessingOutcome.reject(verdict)

    alpha = active_matte.alpha(raw)
    fraction = subject_fraction(alpha)
    verdict = check_subject_fraction(
        fraction, quality.min_subject_fraction, quality.max_subject_fraction
    )
    if not verdict.ok:
        return ProcessingOutcome.reject(verdict)

    try:
        head = DETECTOR.detect(alpha)
    except HeadGeometryError as error:
        return ProcessingOutcome.reject(QualityVerdict.reject("no_head_detected", str(error)))

    verdict = check_framing(head, alpha, raw.width)
    if not verdict.ok:
        return ProcessingOutcome.reject(verdict)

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
    mask_small = mask_image(jersey).resize((edge, edge), Image.Resampling.LANCZOS)

    descriptor = face_descriptor(portrait, (0, 0, edge, edge))
    portrait_hash = phash(portrait)
    if index is not None:
        hit = index.find(portrait_hash, descriptor)
        if hit is not None:
            return ProcessingOutcome(
                rejection=QualityVerdict.reject("duplicate", hit.describe()),
                result=None,
                duplicate=hit,
            )

    try:
        encoded_portrait = encode_portrait(
            portrait,
            quality=settings.image.webp_quality,
            budget_bytes=settings.image.average_portrait_bytes,
            method=settings.image.webp_method,
        )
        encoded_mask = encode_mask(mask_small, quality=settings.image.mask_quality)
    except EncodeError as error:
        return ProcessingOutcome.reject(QualityVerdict.reject(error.reason, str(error)))

    reference = _prepare_reference(raw, settings, active_matte)

    return ProcessingOutcome.accept(
        ProcessedPortrait(
            portrait_image=portrait,
            mask_image=mask_small,
            reference_image=reference,
            portrait_bytes=encoded_portrait.data,
            mask_bytes=encoded_mask.data,
            width=encoded_portrait.width,
            height=encoded_portrait.height,
            phash=portrait_hash,
            face_descriptor=descriptor,
            head=head,
        )
    )
