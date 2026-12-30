#!/usr/bin/env python3
"""Import fictional SFHQ faces for the generated-prospect portrait deck.

The mock portrait deck (packages/engine/src/prospect-gen/mock-deck.ts)
ships 328 metadata slots whose photos were never imported, so generated
rookies and Photo Creator rendered as monogram wells. This script fills
every slot with ONE fictional synthesized face from the SFHQ
(Synthetic Faces High Quality) dataset sample packs:

  - small-sample.zip   (SFHQ part 3 sample, 750 images)
  - small-sample-4.zip (SFHQ part 4 sample, 700 images)

mirrored at https://huggingface.co/datasets/bitmind/SyntheticFacesHQ .
The dataset is listed CC0 on Kaggle and the GitHub repo
(SelfishGene/SFHQ-dataset) is MIT; all faces are synthetic people who do
not exist. Derived 480x600 WebP crops are written to
apps/web/static/portraits/{portraitId}.webp, and a manifest of derived
appearance attributes (skin tone, hair color, nose shape, predicted age)
is generated at
apps/web/src/lib/features/portrait-creator/fictional-face-sources.ts
for Photo Creator trait filters.

Candidates are filtered to single frontal adult male faces (age/gender
estimation + MediaPipe face landmarks), then assigned heroes-first with
age-band matching and skin-tone stratification so every region/build
slice of the deck gets a diverse, decent-looking set of fictional faces.
Attributes are estimates from pixels/landmarks, used only for filtering.

Requirements (isolated venv recommended):
  pip install age-and-gender mediapipe pillow numpy

Usage:
  python scripts/import-fictional-faces.py [--probe] [--cache-dir=<dir>]
      [--force-download]

--probe classifies the whole pool and prints filter/distribution stats
without writing portraits or the manifest.
"""

import argparse
import io
import json
import os
import sys
import urllib.request
import zipfile
from collections import Counter, defaultdict

import numpy as np
from PIL import Image

USER_AGENT = "HoopRushFictionalFaceImport/1.0 (local-dev asset script)"
HF_BASE = "https://huggingface.co/datasets/bitmind/SyntheticFacesHQ/resolve/main"
SAMPLE_ZIPS = {
    "small-sample.zip": f"{HF_BASE}/small-sample.zip",
    "small-sample-4.zip": f"{HF_BASE}/small-sample-4.zip",
}
FACE_LANDMARKER_URL = (
    "https://storage.googleapis.com/mediapipe-models/face_landmarker/"
    "face_landmarker/float16/1/face_landmarker.task"
)

# ---------------------------------------------------------------------------
# Mock deck slot replication (keep in sync with
# packages/engine/src/prospect-gen/mock-deck.ts; verified by web tests
# that every manifest slot has a fictional source).
# ---------------------------------------------------------------------------
REGION_ORDER = [
    "north-american",
    "african",
    "european",
    "mediterranean",
    "latino",
    "east-asian",
    "pacific-islander",
]
REGION_COUNTS = {
    "north-american": 145,
    "african": 41,
    "european": 34,
    "mediterranean": 31,
    "latino": 35,
    "east-asian": 8,
    "pacific-islander": 6,
}
BUILD_ORDER = ["guard", "wing", "big"]
AGE_ORDER = ["rookie", "prime", "vet"]


def fnv1a32(material: str) -> int:
    h = 0x811C9DC5
    for ch in material:
        h ^= ord(ch)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def build_split(total: int) -> dict:
    guard = math_round(total * 0.39)
    wing = math_round(total * 0.27)
    return {"guard": guard, "wing": wing, "big": total - guard - wing}


def math_round(value: float) -> int:
    return int(value + 0.5)


def age_split(total: int) -> dict:
    if total <= 2:
        return {"rookie": max(0, total), "prime": 0, "vet": 0}
    rookie = max(1, min(total, math_round(total * 0.78)))
    remaining = total - rookie
    prime = math_round(remaining * 0.18) if remaining > 0 else 0
    prime = min(remaining, prime)
    return {"rookie": rookie, "prime": prime, "vet": remaining - prime}


def interleave_ages(counts: dict) -> list:
    queue = [[age, counts.get(age, 0)] for age in AGE_ORDER]
    result = []
    progressed = True
    while progressed:
        progressed = False
        for entry in queue:
            if entry[1] > 0:
                result.append(entry[0])
                entry[1] -= 1
                progressed = True
    return result


def replicate_slots() -> list:
    slots = []
    counter = 0
    for region in REGION_ORDER:
        counts = build_split(REGION_COUNTS[region])
        for build in BUILD_ORDER:
            ages = interleave_ages(age_split(counts[build]))
            for age in ages:
                counter += 1
                portrait_id = f"pp-std-{counter:03d}"
                slots.append(
                    {
                        "portraitId": portrait_id,
                        "tier": "standard",
                        "ageLook": age,
                        "regionBucket": region,
                        "buildVibe": build,
                    }
                )
    hero_counter = 0
    for region_index, region in enumerate(REGION_ORDER):
        for build in BUILD_ORDER:
            hero_counter += 1
            slots.append(
                {
                    "portraitId": f"pp-hero-{hero_counter:03d}",
                    "tier": "hero",
                    "ageLook": "rookie",
                    "regionBucket": region,
                    "buildVibe": build,
                }
            )
        hero_counter += 1
        slots.append(
            {
                "portraitId": f"pp-hero-{hero_counter:03d}",
                "tier": "hero",
                "ageLook": "prime" if region_index % 2 == 0 else "vet",
                "regionBucket": region,
                "buildVibe": BUILD_ORDER[region_index % len(BUILD_ORDER)],
            }
        )
    assert len(slots) == 328, f"replicated {len(slots)} slots, expected 328"
    return slots


# ---------------------------------------------------------------------------
# Download helpers
# ---------------------------------------------------------------------------
def download_file(url: str, dest: str, force: bool) -> str:
    if os.path.exists(dest) and os.path.getsize(dest) > 1_000_000 and not force:
        return dest
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    print(f"downloading {url} -> {dest}")
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=120) as response, open(dest, "wb") as out:
        while True:
            chunk = response.read(1024 * 256)
            if not chunk:
                break
            out.write(chunk)
    return dest


# ---------------------------------------------------------------------------
# Face classification
# ---------------------------------------------------------------------------
LM = {
    "forehead": 10,
    "chin": 152,
    "nose_tip": 1,
    "nose_bridge": 6,
    "nose_bottom": 2,
    "alar_l": 98,
    "alar_r": 327,
    "eye_l": 33,
    "eye_r": 263,
    "cheek_l": 234,
    "cheek_r": 454,
    "mouth_l": 61,
    "mouth_r": 291,
    "mouth_bottom": 17,
}


def luminance(rgb) -> float:
    return 0.299 * float(rgb[0]) + 0.587 * float(rgb[1]) + 0.114 * float(rgb[2])


def patch_median(arr: np.ndarray, cx: float, cy: float, radius: int = 14) -> np.ndarray:
    h, w = arr.shape[:2]
    x0 = max(0, int(cx - radius))
    x1 = min(w, int(cx + radius) + 1)
    y0 = max(0, int(cy - radius))
    y1 = min(h, int(cy + radius) + 1)
    patch = arr[y0:y1, x0:x1].reshape(-1, 3)
    if len(patch) == 0:
        return np.array([0.0, 0.0, 0.0])
    return np.median(patch, axis=0)


def lerp(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def classify_hair_color(strip_rgb: np.ndarray, skin_rgb: np.ndarray):
    """Classify hair from the strip above the forehead. Returns (label|None, hair_fraction)."""
    if len(strip_rgb) == 0:
        return None, 0.0
    dist_to_skin = np.sqrt(((strip_rgb - skin_rgb) ** 2).sum(axis=1))
    lum = strip_rgb @ np.array([0.299, 0.587, 0.114])
    saturation = (strip_rgb.max(axis=1) - strip_rgb.min(axis=1)) / np.maximum(strip_rgb.max(axis=1), 1)
    # Hair pixels: clearly different from skin and not near-white background.
    hair_mask = (dist_to_skin > 42) & ~((lum > 232) & (saturation < 0.10))
    fraction = float(hair_mask.mean())
    if fraction < 0.34:
        return None, fraction
    med = np.median(strip_rgb[hair_mask], axis=0)
    med_lum = luminance(med)
    med_sat = (med.max() - med.min()) / max(med.max(), 1)
    r, g, b = float(med[0]), float(med[1]), float(med[2])
    if med_sat < 0.14:
        return ("gray" if med_lum > 105 else "black"), fraction
    # Red hair is strongly warm in both channel gaps; brown hair is not.
    if r - g > 38 and g - b > 25:
        return "red", fraction
    if med_lum > 165:
        return "blonde", fraction
    if med_lum < 72:
        return "black", fraction
    if med_lum < 112:
        return "dark-brown", fraction
    return "brown", fraction


def analyze_face(image: Image.Image, landmarks) -> dict:
    """Compute metrics + crop from normalized landmarks on the full image."""
    w, h = image.size
    arr = np.asarray(image).astype(np.float64)
    pts = {name: (landmarks[idx].x, landmarks[idx].y) for name, idx in LM.items()}
    face_width = max(pts["cheek_r"][0] - pts["cheek_l"][0], 1e-6)
    face_height = max(pts["chin"][1] - pts["forehead"][1], 1e-6)

    def px(point):
        return (point[0] * w, point[1] * h)

    skin_points = [
        (pts["forehead"][0], pts["forehead"][1] + 0.045 * face_height),
        lerp(pts["cheek_l"], pts["nose_tip"], 0.38),
        lerp(pts["cheek_r"], pts["nose_tip"], 0.38),
        (pts["chin"][0], pts["chin"][1] - 0.045 * face_height),
        (pts["nose_bridge"][0], pts["nose_bridge"][1] + 0.02 * face_height),
    ]
    skin_samples = np.array([patch_median(arr, *px(p)) for p in skin_points])
    skin_rgb = np.median(skin_samples, axis=0)
    skin_luminance = float(luminance(skin_rgb))

    # Hair samples: points just outside the forehead/temple contour
    # (top and upper-side angles around the face center), which land on
    # hair for haired heads and on skin/background for bald ones.
    center_x = (pts["cheek_l"][0] + pts["cheek_r"][0]) / 2
    center_y = (pts["forehead"][1] + pts["chin"][1]) / 2
    radius_x = face_width / 2 * 1.10
    radius_y = face_height / 2 * 1.08
    hair_samples = []
    for degrees in (-90, -55, -125, -30, -150):
        theta = np.deg2rad(degrees)
        hx = center_x + np.cos(theta) * radius_x
        hy = center_y + np.sin(theta) * radius_y
        if 0.0 <= hx <= 1.0 and 0.0 <= hy <= 1.0:
            hair_samples.append(patch_median(arr, hx * w, hy * h, radius=10))
    hair_arr = np.array(hair_samples) if hair_samples else np.empty((0, 3))
    hair_color, hair_fraction = classify_hair_color(hair_arr, skin_rgb)

    nose_width_ratio = float((pts["alar_r"][0] - pts["alar_l"][0]) / face_width)
    nose_length_ratio = float((pts["nose_tip"][1] - pts["nose_bridge"][1]) / face_height)

    # Sunglasses: very dark coverage across the eye band.
    eye_y = (pts["eye_l"][1] + pts["eye_r"][1]) / 2
    band_h = 0.055 * face_height
    band_y0 = max(0, int((eye_y - band_h) * h))
    band_y1 = min(h, int((eye_y + band_h) * h))
    band_x0 = max(0, int((pts["eye_l"][0] - 0.07 * face_width) * w))
    band_x1 = min(w, int((pts["eye_r"][0] + 0.07 * face_width) * w))
    band = arr[band_y0:band_y1, band_x0:band_x1].reshape(-1, 3)
    band_lum = band @ np.array([0.299, 0.587, 0.114]) if len(band) else np.array([255.0])
    sunglasses_score = float((band_lum < 55).mean()) if len(band) else 0.0

    # Facial hair: jaw/chin band darker than cheek skin.
    jaw_y0 = int((pts["mouth_bottom"][1] + 0.02 * face_height) * h)
    jaw_y1 = max(jaw_y0 + 1, int((pts["chin"][1] - 0.015 * face_height) * h))
    jaw_x0 = int(pts["mouth_l"][0] * w)
    jaw_x1 = int(pts["mouth_r"][0] * w)
    jaw = arr[jaw_y0:jaw_y1, jaw_x0:jaw_x1].reshape(-1, 3)
    jaw_lum = float(np.median(jaw @ np.array([0.299, 0.587, 0.114]))) if len(jaw) else skin_luminance
    has_facial_hair = bool(skin_luminance - jaw_lum > 28)

    # Frontal-pose checks.
    eye_mid_x = (pts["eye_l"][0] + pts["eye_r"][0]) / 2
    symmetry_offset = abs(pts["nose_tip"][0] - eye_mid_x)
    eye_slope = abs(pts["eye_l"][1] - pts["eye_r"][1]) / face_width

    # 4:5 crop: width from face width, forehead anchored at 20% from top.
    box_w = min(face_width * w * 2.05, w, h / 1.25)
    box_h = box_w * 1.25
    cx = pts["nose_tip"][0] * w
    left = min(max(cx - box_w / 2, 0), w - box_w)
    top = min(max(pts["forehead"][1] * h - box_h * 0.20, 0), h - box_h)

    return {
        "skinLuminance": skin_luminance,
        "skinRgb": [round(float(v), 1) for v in skin_rgb],
        "hairColor": hair_color,
        "hairFraction": round(hair_fraction, 3),
        "noseWidthRatio": round(nose_width_ratio, 4),
        "noseLengthRatio": round(nose_length_ratio, 4),
        "sunglassesScore": round(sunglasses_score, 3),
        "hasFacialHair": has_facial_hair,
        "symmetryOffset": round(float(symmetry_offset), 4),
        "eyeSlope": round(float(eye_slope), 4),
        "faceWidthRatio": round(float(face_width), 4),
        "cropBox": [round(float(left)), round(float(top)), round(float(box_w)), round(float(box_h))],
    }


def build_classifiers():
    import mediapipe as mp
    from age_and_gender import AgeAndGender

    return AgeAndGender(), mp


def classify_archive(zip_path: str, cache: dict, age_model, mp) -> dict:
    """Classify every image in one zip; results cached by filename."""
    results = {}
    model_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".cache", "face_landmarker.task")
    # Landmarker options are created per-archive in main via a shared instance
    # passed through cache['_landmarker'] when available.
    landmarker = cache.get("_landmarker")
    with zipfile.ZipFile(zip_path) as zf:
        names = [i.filename for i in zf.infolist() if i.filename.lower().endswith((".jpg", ".jpeg", ".png"))]
        for index, name in enumerate(names):
            if name in cache and "_landmarker" not in name:
                results[name] = cache[name]
                continue
            try:
                data = zf.read(name)
                image = Image.open(io.BytesIO(data)).convert("RGB")
            except Exception:
                results[name] = {"error": "decode"}
                continue
            record = {}
            small = image.resize((320, 320), Image.LANCZOS)
            try:
                preds = age_model.predict(small)
            except Exception:
                preds = []
            record["faceCount"] = len(preds)
            if preds:
                record["gender"] = preds[0]["gender"]["value"]
                record["genderConfidence"] = preds[0]["gender"]["confidence"]
                record["age"] = preds[0]["age"]["value"]
                record["ageConfidence"] = preds[0]["age"]["confidence"]
            else:
                record.update({"gender": None, "genderConfidence": 0, "age": None, "ageConfidence": 0})
            record["landmarks"] = None
            if landmarker is not None:
                try:
                    probe = image.resize((384, 384), Image.LANCZOS)
                    mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.asarray(probe))
                    detected = landmarker.detect(mp_image)
                    faces = detected.face_landmarks or []
                    if faces:
                        record["landmarks"] = analyze_face(image, faces[0])
                except Exception:
                    record["landmarks"] = None
            results[name] = record
            cache[name] = record
            if index % 200 == 0:
                print(f"  classified {index}/{len(names)} in {os.path.basename(zip_path)}")
    return results


# ---------------------------------------------------------------------------
# Selection + assignment
# ---------------------------------------------------------------------------
def age_band(age) -> str:
    # Bands are widened vs. literal ages: the estimator skews older on
    # synthetic faces, and deck "rookie look" slots mostly need to read
    # as young adults in a head crop, not literal teenagers.
    if age is None:
        return "prime"
    if age <= 34:
        return "rookie"
    if age <= 46:
        return "prime"
    return "vet"


def percentile(values, q: float) -> float:
    ordered = sorted(values)
    if not ordered:
        return 0.0
    idx = min(len(ordered) - 1, max(0, int(q * len(ordered))))
    return ordered[idx]


def filter_pool(all_records: dict, *, max_age: int, min_gender_conf: int) -> list:
    pool = []
    for source_key, record in all_records.items():
        if record.get("faceCount") != 1:
            continue
        if record.get("gender") != "male":
            continue
        if (record.get("genderConfidence") or 0) < min_gender_conf:
            continue
        age = record.get("age")
        if age is None or age < 18 or age > max_age:
            continue
        lm = record.get("landmarks")
        if lm is None:
            continue
        if lm["symmetryOffset"] > 0.045 or lm["eyeSlope"] > 0.10:
            continue
        if lm["faceWidthRatio"] < 0.30:
            continue
        if lm["sunglassesScore"] > 0.50:
            continue
        quality = float(record["genderConfidence"]) + lm["faceWidthRatio"] * 40.0
        pool.append(
            {
                "sourceKey": source_key,
                "age": age,
                "ageBand": age_band(age),
                "quality": quality,
                **lm,
            }
        )
    return pool


def assign_faces(slots: list, pool: list) -> dict:
    """Heroes first, age-band matched, skin-tone round-robin within bands."""
    assigned = {}
    remaining = list(pool)

    def take(age_look: str):
        if not remaining:
            return None
        # Prefer the slot's age band; fall back to prime, then any.
        for wanted in dict.fromkeys([age_look, "prime", "rookie", "vet"]):
            for idx, candidate in enumerate(remaining):
                if candidate["ageBand"] == wanted:
                    return remaining.pop(idx)
        return remaining.pop(0)

    # Skin-tone stratification: order each age-band queue by interleaving
    # luminance quintiles so early slots don't drain one tone band.
    def stratify(candidates):
        if not candidates:
            return []
        lums = sorted(c["skinLuminance"] for c in candidates)
        cuts = [percentile(lums, q) for q in (0.2, 0.4, 0.6, 0.8)]
        groups = [[] for _ in range(5)]
        for cand in sorted(candidates, key=lambda c: -c["quality"]):
            band = sum(1 for cut in cuts if cand["skinLuminance"] > cut)
            groups[min(band, 4)].append(cand)
        ordered = []
        while any(groups):
            for group in groups:
                if group:
                    ordered.append(group.pop(0))
        return ordered

    queues = {
        band: stratify([c for c in remaining if c["ageBand"] == band])
        for band in ("rookie", "prime", "vet")
    }
    # Rebuild remaining as queue concatenation for take() fallback logic.
    remaining = queues["rookie"] + queues["prime"] + queues["vet"]

    ordered_slots = [s for s in slots if s["tier"] == "hero"] + [
        s for s in slots if s["tier"] != "hero"
    ]
    for slot in ordered_slots:
        candidate = take(slot["ageLook"])
        if candidate is not None:
            assigned[slot["portraitId"]] = candidate
    return assigned


def label_ATTRIBUTES(selected: list):
    """Assign skin-tone quintile and nose-shape labels from selected pool."""
    lums = [c["skinLuminance"] for c in selected]
    lum_cuts = [percentile(lums, q) for q in (0.2, 0.4, 0.6, 0.8)]
    tone_names = ["light", "medium", "tan", "brown", "deep"]
    widths = [c["noseWidthRatio"] for c in selected]
    lengths = [c["noseLengthRatio"] for c in selected]
    len33 = percentile(lengths, 1 / 3)
    len66 = percentile(lengths, 2 / 3)
    wid33 = percentile(widths, 1 / 3)
    wid66 = percentile(widths, 2 / 3)
    for cand in selected:
        band = sum(1 for cut in lum_cuts if cand["skinLuminance"] > cut)
        cand["skinTone"] = tone_names[min(band, 4)]
        if cand["noseLengthRatio"] >= len66:
            cand["noseShape"] = "long"
        elif cand["noseWidthRatio"] >= wid66:
            cand["noseShape"] = "wide"
        elif cand["noseLengthRatio"] <= len33 and cand["noseWidthRatio"] <= wid33:
            cand["noseShape"] = "small"
        elif cand["noseLengthRatio"] <= len33:
            cand["noseShape"] = "button"
        else:
            cand["noseShape"] = "straight"


# ---------------------------------------------------------------------------
# Output writers
# ---------------------------------------------------------------------------
def ts_escape(value: str) -> str:
    return value.replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ")


def write_manifest(path: str, assigned: dict, slots: list):
    lines = [
        "// Generated by scripts/import-fictional-faces.py — do not edit by hand.",
        "// Regenerate: bun scripts/import-fictional-faces.py (see header for requirements).",
        "//",
        "// Fictional SFHQ face source + derived appearance attributes for every",
        "// mock portrait-deck slot. Faces are synthetic people from the SFHQ",
        "// dataset sample packs (see apps/web/static/portraits/README.md); the",
        "// matching 480x600 crops live in apps/web/static/portraits/. Attributes",
        "// are estimates from pixels/landmarks used for Photo Creator filters.",
        "import type {",
        "  PortraitHairColor,",
        "  PortraitNoseShape,",
        "  PortraitSkinTone,",
        "} from '@hoop-rush/data-contracts';",
        "",
        "export interface FictionalFaceSource {",
        "  readonly sourceFile: string;",
        "  readonly skinTone: PortraitSkinTone;",
        "  readonly hairColor: PortraitHairColor | null;",
        "  readonly noseShape: PortraitNoseShape;",
        "  readonly predictedAge: number;",
        "}",
        "",
        "export const FICTIONAL_FACE_SOURCES: Readonly<Record<string, FictionalFaceSource>> = {",
    ]
    for slot in slots:
        cand = assigned.get(slot["portraitId"])
        if cand is None:
            continue
        hair = cand["hairColor"]
        hair_ts = "null" if hair is None else f"'{hair}'"
        lines.append(f"  '{slot['portraitId']}': {{")
        lines.append(f"    sourceFile: '{ts_escape(cand['sourceKey'].split(':', 1)[-1])}',")
        lines.append(f"    skinTone: '{cand['skinTone']}',")
        lines.append(f"    hairColor: {hair_ts},")
        lines.append(f"    noseShape: '{cand['noseShape']}',")
        lines.append(f"    predictedAge: {cand['age']},")
        lines.append("  },")
    lines.append("};")
    lines.append("")
    lines.append("export function fictionalFaceSourceFor(portraitId: string): FictionalFaceSource | null {")
    lines.append("  return FICTIONAL_FACE_SOURCES[portraitId] ?? null;")
    lines.append("}")
    lines.append("")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines))


def process_assigned(assigned: dict, zip_paths: dict, out_dir: str):
    """Crop + resize each assigned source image to 480x600 WebP."""
    os.makedirs(out_dir, exist_ok=True)
    # Group assigned candidates by zip for single-pass reads.
    by_zip = defaultdict(list)
    for portrait_id, cand in assigned.items():
        zip_name, _, filename = cand["sourceKey"].partition(":")
        by_zip[zip_name].append((portrait_id, cand, filename))
    total_bytes = 0
    for zip_name, items in by_zip.items():
        with zipfile.ZipFile(zip_paths[zip_name]) as zf:
            for portrait_id, cand, filename in items:
                image = Image.open(io.BytesIO(zf.read(filename))).convert("RGB")
                left, top, box_w, box_h = cand["cropBox"]
                crop = image.crop((left, top, left + box_w, top + box_h))
                resized = crop.resize((480, 600), Image.LANCZOS)
                out_path = os.path.join(out_dir, f"{portrait_id}.webp")
                resized.save(out_path, "WEBP", quality=82, method=6)
                total_bytes += os.path.getsize(out_path)
    return total_bytes


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--probe", action="store_true", help="Classify and report only")
    parser.add_argument("--cache-dir", default=os.path.join(os.environ.get("TEMP", "."), "hoop-rush-sfhq"))
    parser.add_argument("--force-download", action="store_true")
    parser.add_argument("--count", type=int, default=328)
    args = parser.parse_args()

    os.makedirs(args.cache_dir, exist_ok=True)
    model_path = os.path.join(args.cache_dir, "face_landmarker.task")
    if not os.path.exists(model_path):
        print(f"downloading face landmarker -> {model_path}")
        request = urllib.request.Request(FACE_LANDMARKER_URL, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(request, timeout=120) as response, open(model_path, "wb") as out:
            out.write(response.read())

    zip_paths = {}
    for name, url in SAMPLE_ZIPS.items():
        zip_paths[name] = download_file(url, os.path.join(args.cache_dir, name), args.force_download)

    cache_file = os.path.join(args.cache_dir, "classifications-v3.json")
    cache = {}
    if os.path.exists(cache_file):
        try:
            with open(cache_file, encoding="utf-8") as fh:
                cache = json.load(fh)
        except Exception:
            cache = {}

    age_model, mp = build_classifiers()
    options = mp.tasks.vision.FaceLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=model_path),
        running_mode=mp.tasks.vision.RunningMode.IMAGE,
        num_faces=1,
        output_face_blendshapes=False,
    )
    landmarker = mp.tasks.vision.FaceLandmarker.create_from_options(options)
    cache["_landmarker"] = landmarker

    all_records = {}
    for zip_name, zip_path in zip_paths.items():
        print(f"classifying {zip_name} ...")
        results = classify_archive(zip_path, cache, age_model, mp)
        for filename, record in results.items():
            all_records[f"{zip_name}:{filename}"] = record
        with open(cache_file, "w", encoding="utf-8") as fh:
            json.dump({k: v for k, v in cache.items() if not k.startswith("_")}, fh)
    landmarker.close()
    cache.pop("_landmarker", None)

    # Filter stages with progressive relaxation until the pool can fill slots.
    slots = replicate_slots()
    pool = []
    for max_age, min_conf in [(50, 70), (55, 60), (60, 50), (70, 40)]:
        pool = filter_pool(all_records, max_age=max_age, min_gender_conf=min_conf)
        print(f"filter age<=${max_age} genderConf>=${min_conf}: ${len(pool)} candidates")
        if len(pool) >= args.count:
            break
    if len(pool) < args.count:
        print(f"WARNING: only ${len(pool)} candidates for ${args.count} slots")
        if args.probe:
            return 1

    pool_sorted = sorted(pool, key=lambda c: -c["quality"])
    assigned = assign_faces(slots[: args.count] if args.count != 328 else slots, pool_sorted)
    selected = list(assigned.values())
    label_ATTRIBUTES(selected)

    skin_counts = Counter(c["skinTone"] for c in selected)
    nose_counts = Counter(c["noseShape"] for c in selected)
    hair_counts = Counter(str(c["hairColor"]) for c in selected)
    age_counts = Counter(c["ageBand"] for c in selected)
    print(f"selected: ${len(selected)} skin=${dict(skin_counts)} nose=${dict(nose_counts)}")
    print(f"hair=${dict(hair_counts)} ageBands=${dict(age_counts)}")
    print(f"skin luminance range: ${min(c['skinLuminance'] for c in selected):.1f}..${max(c['skinLuminance'] for c in selected):.1f}")

    if args.probe:
        print("probe complete (no files written)")
        return 0 if len(selected) >= args.count else 1

    repo_root = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
    out_dir = os.path.join(repo_root, "apps", "web", "static", "portraits")
    total = process_assigned(assigned, zip_paths, out_dir)
    manifest_path = os.path.join(
        repo_root, "apps", "web", "src", "lib", "features", "portrait-creator", "fictional-face-sources.ts"
    )
    write_manifest(manifest_path, assigned, slots)
    print(f"wrote ${len(assigned)} portraits (${total / 1e6:.1f} MB) -> ${out_dir}")
    print(f"wrote manifest -> ${manifest_path}")
    if len(assigned) < args.count:
        print(f"error: only ${len(assigned)}/${args.count} slots filled", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
