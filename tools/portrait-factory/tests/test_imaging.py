"""Imaging rules: matte, alignment, jersey masking, hashing, encoding."""

from __future__ import annotations

import numpy as np
from PIL import Image, ImageDraw

from portrait_factory.imaging.align import (
    HEAD_CENTER_Y_RATIO,
    HEAD_WIDTH_RATIO,
    HeadGeometryError,
    SilhouetteHeadDetector,
    plan_crop,
)
from portrait_factory.imaging.encode import EncodeError, encode_mask, encode_portrait
from portrait_factory.imaging.hashing import (
    descriptor_similarity,
    face_descriptor,
    phash,
    phash_distance,
)
from portrait_factory.imaging.jersey import (
    JerseyMaskError,
    extract_jersey_mask,
    keep_fabric_regions,
    mask_image,
    validate_jersey_mask,
)
from portrait_factory.imaging.matte import BorderColorMatte, apply_alpha, subject_fraction
from portrait_factory.imaging.recolour import recolour
from portrait_factory.imaging.quality import (
    check_framing,
    check_sharpness,
    check_subject_fraction,
    sharpness,
)

from .support import FactoryTestCase

BACKDROP = (198, 198, 200)


def portrait_fixture(width: int = 512, *, seed_offset: int = 0) -> Image.Image:
    """Head-and-shoulders fixture on the enforced flat backdrop.

    Colours are deliberately not pure greys: the pipeline rejects monochrome
    frames, and a synthetic fixture must exercise the same colour path as a
    generated photograph.
    """
    image = Image.new("RGB", (width, width), BACKDROP)
    draw = ImageDraw.Draw(image)
    unit = width / 100.0
    cx = width / 2 + seed_offset * unit
    head_w = 26 * unit
    top = 14 * unit
    head_h = 34 * unit
    bottom = top + head_h
    draw.polygon(
        [
            (width * 0.05, width),
            (width * 0.18, bottom + 6 * unit),
            (width * 0.82, bottom + 6 * unit),
            (width * 0.95, width),
        ],
        fill=(242, 240, 236),
    )
    draw.ellipse([cx - head_w / 2, top, cx + head_w / 2, bottom], fill=(186, 128, 88))
    draw.chord([cx - head_w / 2, top, cx + head_w / 2, bottom], 180, 360, fill=(64, 40, 26))
    # Cheek warmth and a lit forehead, so the fixture carries real chroma the
    # way a photograph does instead of reading as a flat monochrome illustration.
    draw.ellipse(
        [cx - head_w * 0.30, top + head_h * 0.52, cx - head_w * 0.08, top + head_h * 0.72],
        fill=(198, 132, 96),
    )
    draw.ellipse(
        [cx + head_w * 0.08, top + head_h * 0.52, cx + head_w * 0.30, top + head_h * 0.72],
        fill=(198, 132, 96),
    )
    draw.ellipse(
        [cx - head_w * 0.22, top + head_h * 0.14, cx + head_w * 0.22, top + head_h * 0.30],
        fill=(206, 148, 112),
    )
    for direction in (-1, 1):
        eye_x = cx + direction * head_w * 0.18
        eye_y = top + head_h * 0.55
        draw.ellipse([eye_x - 3, eye_y - 3, eye_x + 3, eye_y + 3], fill=(28, 22, 20))
    draw.line(
        [(cx - 6, top + head_h * 0.78), (cx + 6, top + head_h * 0.78)],
        fill=(122, 62, 58),
        width=2,
    )
    return image


class MatteTests(FactoryTestCase):
    def test_matte_separates_subject_from_flat_backdrop(self) -> None:
        image = portrait_fixture()
        alpha = BorderColorMatte().alpha(image)
        fraction = subject_fraction(alpha)
        self.assertGreater(fraction, 0.30)
        self.assertLess(fraction, 0.90)
        # Corners are backdrop.
        self.assertLess(float(alpha[0, 0]), 0.05)
        # Face centre is subject.
        self.assertGreater(float(alpha[image.height // 3, image.width // 2]), 0.9)

    def test_apply_alpha_preserves_rgb(self) -> None:
        image = portrait_fixture()
        rgba = apply_alpha(image, BorderColorMatte().alpha(image))
        original = np.asarray(image)[100, 100]
        self.assertTrue(np.array_equal(np.asarray(rgba)[100, 100, :3], original))


class AlignmentTests(FactoryTestCase):
    def test_detects_head_and_ignores_shoulders(self) -> None:
        alpha = BorderColorMatte().alpha(portrait_fixture())
        head = SilhouetteHeadDetector().detect(alpha)
        self.assertLess(head.width, alpha.shape[1] * 0.5)
        self.assertLess(head.center[1], alpha.shape[0] * 0.65)

    def test_crop_normalizes_head_size_and_position(self) -> None:
        alpha = BorderColorMatte().alpha(portrait_fixture(seed_offset=6))
        head = SilhouetteHeadDetector().detect(alpha)
        plan = plan_crop(head, alpha.shape[1], alpha.shape[0])
        relative_width = head.width / plan.size
        self.assertAlmostEqual(relative_width, HEAD_WIDTH_RATIO, delta=0.04)
        head_center_y = (head.y + head.height / 2 - plan.top) / plan.size
        self.assertAlmostEqual(head_center_y, HEAD_CENTER_Y_RATIO, delta=0.08)

    def test_rejects_empty_mask(self) -> None:
        with self.assertRaises(HeadGeometryError):
            SilhouetteHeadDetector().detect(np.zeros((64, 64), dtype=np.float32))

    def test_plan_crop_stays_inside_source(self) -> None:
        alpha = BorderColorMatte().alpha(portrait_fixture())
        head = SilhouetteHeadDetector().detect(alpha)
        plan = plan_crop(head, alpha.shape[1], alpha.shape[0])
        self.assertGreaterEqual(plan.left, 0)
        self.assertGreaterEqual(plan.top, 0)
        self.assertLessEqual(plan.left + plan.size, alpha.shape[1])
        self.assertLessEqual(plan.top + plan.size, alpha.shape[0])


class JerseyTests(FactoryTestCase):
    def test_mask_covers_jersey_but_not_face(self) -> None:
        image = portrait_fixture()
        alpha = BorderColorMatte().alpha(image)
        head = SilhouetteHeadDetector().detect(alpha)
        mask = extract_jersey_mask(image.convert("RGBA"), alpha, head)
        validate_jersey_mask(mask)
        coverage = mask.coverage
        self.assertLess(float(coverage[: head.bottom - 5, :].mean()), 0.05)
        self.assertGreater(float(coverage[head.bottom + 40 :, :].max()), 0.8)

    def test_empty_mask_is_rejected(self) -> None:
        image = portrait_fixture()
        alpha = BorderColorMatte().alpha(image)
        head = SilhouetteHeadDetector().detect(alpha)
        mask = extract_jersey_mask(image.convert("RGBA"), alpha, head)
        blank = type(mask)(
            coverage=np.zeros_like(mask.coverage),
            chin_row=mask.chin_row,
            skin_suppressed=0.0,
        )
        with self.assertRaises(JerseyMaskError):
            validate_jersey_mask(blank)

    def test_mask_image_is_single_channel_matching_source_size(self) -> None:
        image = portrait_fixture()
        alpha = BorderColorMatte().alpha(image)
        head = SilhouetteHeadDetector().detect(alpha)
        mask = extract_jersey_mask(image.convert("RGBA"), alpha, head)
        rendered = mask_image(mask)
        self.assertEqual(rendered.mode, "L")
        self.assertEqual(rendered.size, image.size)

    def test_wide_neckline_keeps_both_straps_and_drops_a_speck(self) -> None:
        # A deep neckline splits the garment in two; keeping only the largest
        # region left one strap of a real jersey untinted.
        coverage = np.zeros((256, 256), dtype=np.float32)
        coverage[150:250, 40:110] = 1.0
        coverage[150:250, 146:216] = 1.0
        coverage[120:126, 120:126] = 1.0

        kept = keep_fabric_regions(coverage)

        self.assertGreater(float(kept[200, 75]), 0.9)
        self.assertGreater(float(kept[200, 180]), 0.9)
        self.assertLess(float(kept[123, 123]), 0.1)


class RecolourTests(FactoryTestCase):
    def test_both_straps_of_a_wide_neckline_take_team_colour(self) -> None:
        # 192px portrait: white fabric straps either side of a deep bare neckline.
        image = Image.new("RGBA", (192, 192), (0, 0, 0, 0))
        draw = ImageDraw.Draw(image)
        draw.rectangle([20, 120, 80, 191], fill=(238, 236, 232, 255))
        draw.rectangle([112, 120, 172, 191], fill=(238, 236, 232, 255))
        mask = Image.new("L", (192, 192), 0)
        mask_draw = ImageDraw.Draw(mask)
        mask_draw.rectangle([20, 120, 80, 191], fill=255)
        mask_draw.rectangle([112, 120, 172, 191], fill=255)

        tinted = recolour(image, mask, (206, 17, 65))
        pixels = np.asarray(tinted.convert("RGB"))
        for x in (50, 142):
            red, green, blue = (int(value) for value in pixels[170, x])
            self.assertGreater(red, green + 40, f"strap at x={x} kept its original colour")
            self.assertGreater(red, blue + 40, f"strap at x={x} kept its original colour")

    def test_empty_mask_leaves_the_portrait_untouched(self) -> None:
        image = Image.new("RGBA", (64, 64), (238, 236, 232, 255))
        blank = Image.new("L", (64, 64), 0)
        self.assertEqual(recolour(image, blank, (206, 17, 65)).tobytes(), image.tobytes())


class HashingTests(FactoryTestCase):
    def test_identical_images_are_distance_zero(self) -> None:
        image = portrait_fixture()
        self.assertEqual(phash_distance(phash(image), phash(image)), 0)

    def test_different_portraits_differ(self) -> None:
        a = portrait_fixture(seed_offset=-8)
        b = portrait_fixture(seed_offset=8)
        self.assertGreater(phash_distance(phash(a), phash(b)), 2)

    def test_descriptor_similarity_bounds(self) -> None:
        image = portrait_fixture()
        descriptor = face_descriptor(image, (0, 0, image.width, image.height))
        self.assertAlmostEqual(descriptor_similarity(descriptor, descriptor), 1.0, places=3)


class EncodingTests(FactoryTestCase):
    def test_portrait_encodes_within_budget(self) -> None:
        rgba = apply_alpha(portrait_fixture(), BorderColorMatte().alpha(portrait_fixture()))
        encoded = encode_portrait(
            rgba.resize((192, 192)), quality=58, budget_bytes=6000
        )
        self.assertLessEqual(encoded.byte_size, 6000)
        self.assertEqual((encoded.width, encoded.height), (192, 192))
        # WebP container magic.
        self.assertEqual(encoded.data[8:12], b"WEBP")

    def test_impossible_budget_is_rejected_rather_than_published(self) -> None:
        rgba = apply_alpha(portrait_fixture(), BorderColorMatte().alpha(portrait_fixture()))
        with self.assertRaises(EncodeError):
            encode_portrait(rgba.resize((192, 192)), quality=58, budget_bytes=200)

    def test_mask_encodes_as_webp(self) -> None:
        image = portrait_fixture()
        alpha = BorderColorMatte().alpha(image)
        head = SilhouetteHeadDetector().detect(alpha)
        mask = mask_image(extract_jersey_mask(image.convert("RGBA"), alpha, head))
        encoded = encode_mask(mask.resize((192, 192)), quality=62)
        self.assertEqual(encoded.data[8:12], b"WEBP")


class QualityTests(FactoryTestCase):
    def test_flat_image_reads_as_blurry(self) -> None:
        flat = Image.new("RGB", (256, 256), (128, 128, 128))
        self.assertLess(sharpness(flat), 1.0)
        self.assertFalse(check_sharpness(flat, 45.0).ok)

    def test_detailed_image_passes_sharpness(self) -> None:
        self.assertTrue(check_sharpness(portrait_fixture(), 45.0).ok)

    def test_subject_fraction_bounds(self) -> None:
        self.assertEqual(check_subject_fraction(0.0, 0.18, 0.92).reason, "no_subject")
        self.assertEqual(check_subject_fraction(0.05, 0.18, 0.92).reason, "subject_too_small")
        self.assertEqual(check_subject_fraction(0.98, 0.18, 0.92).reason, "subject_too_large")
        self.assertTrue(check_subject_fraction(0.5, 0.18, 0.92).ok)

    def test_head_touching_top_edge_is_cropped_hairstyle(self) -> None:
        from portrait_factory.imaging.align import HeadBox

        alpha = np.ones((256, 256), dtype=np.float32)
        verdict = check_framing(HeadBox(x=90, y=0, width=80, height=90), alpha, 256)
        self.assertEqual(verdict.reason, "cropped_hairstyle")
