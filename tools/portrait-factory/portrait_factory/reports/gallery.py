"""Build a self-contained HTML gallery of published portraits.

Shows every accepted portrait alongside its jersey mask, plus a live jersey
recolour demo so mask quality can be judged the way the game will use it.

The page embeds images as data URIs, so it opens by double-click with no server.
"""

from __future__ import annotations

import base64
import io
import json
from pathlib import Path

from PIL import Image

from ..production import assets
from ..production.repository import ProductionRepository
from ..settings import FactorySettings
from ..store import Database

# Darkest a fabric shadow may become, as a fraction of full team colour.
# Measured: raw jersey shadows reach luminance 27-47 of 255, and multiplying the
# team colour by that produced solid black blobs on collars.
SHADOW_FLOOR = 0.55
# Collar and armhole trim is dark and neutral, measured at RGB(33,34,27) with
# chroma 0.02 against fabric's 0.05-0.14. Trim keeps its original colour.
TRIM_MAX_LUMINANCE = 0.34
TRIM_MAX_CHROMA = 0.20
# Mask coverage ramp. Below the low mark is background or skin, above the high
# mark is confidently fabric. Smoothstep between them keeps the neckline edge
# smooth; a hard threshold produced a visible staircase.
MASK_SOFT_LO = 0.45
MASK_SOFT_HI = 0.80

# Representative franchise colour pairs (primary, secondary).
TEAMS: tuple[tuple[str, tuple[int, int, int] | None], ...] = (
    ("Neutral", None),
    ("Lakers", (85, 37, 130)),
    ("Celtics", (0, 122, 51)),
    ("Warriors", (29, 66, 138)),
    ("Bulls", (206, 17, 65)),
    ("Knicks", (0, 107, 182)),
    ("Heat", (152, 0, 46)),
    ("Nuggets", (13, 34, 64)),
)


def _data_uri(image: Image.Image, fmt: str = "PNG") -> str:
    buffer = io.BytesIO()
    image.save(buffer, format=fmt)
    encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
    mime = "image/png" if fmt == "PNG" else "image/webp"
    return f"data:{mime};base64,{encoded}"


def _keep_main_region(weight: np.ndarray) -> np.ndarray:
    """Zero out mask islands not connected to the largest fabric region.

    A stray speck of mask on a chin or cheek picks up team colour and reads as a
    coloured dot on skin. The jersey is one connected region, so anything not
    reachable from the largest component is a false positive and is dropped.
    """
    import numpy as np

    solid = weight > 0.5
    if not solid.any():
        return weight

    labels = np.zeros(solid.shape, dtype=np.int32)
    current = 0
    for start_y, start_x in zip(*np.nonzero(solid)):
        if labels[start_y, start_x] != 0:
            continue
        current += 1
        stack = [(int(start_y), int(start_x))]
        labels[start_y, start_x] = current
        while stack:
            y, x = stack.pop()
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < solid.shape[0] and 0 <= nx < solid.shape[1]:
                        if solid[ny, nx] and labels[ny, nx] == 0:
                            labels[ny, nx] = current
                            stack.append((ny, nx))
    if current <= 1:
        return weight
    sizes = np.bincount(labels.ravel())
    sizes[0] = 0
    largest = int(sizes.argmax())
    return np.where(labels == largest, weight, 0.0)


def _recolour(portrait: Image.Image, mask: Image.Image, colour: tuple[int, int, int]) -> Image.Image:
    """Apply team colour through the mask, preserving fabric shading and trim.

    Three corrections, each from a measured failure on published output:

    1. The mask edge is thresholded, not feathered. A sleeveless jersey exposes
       bare skin between the straps, so a soft blend tinted necks across every
       franchise colour.

    2. Shading is normalised to the jersey's own range and floored, because
       fabric shadows reach luminance 27-47 and a straight multiply kept them
       near-black.

    3. Neutral dark pixels are *trim*, not fabric, and keep their original
       colour. Collar and armhole trim measured at RGB(33,34,27) — dark with no
       chroma. Recolouring it turned collars solid team colour, which is the
       "green bleeding onto the neck" artifact. Real trim is deliberately not
       tinted: it would be wrong to paint a black collar purple.
    """
    import numpy as np

    pixels = np.asarray(portrait.convert("RGBA"), dtype=np.float32)
    coverage = np.asarray(mask.convert("L"), dtype=np.float32) / 255.0
    rgb = pixels[..., :3]
    if not (coverage > 0.5).any():
        return portrait

    # Sharpen rather than binarise. A hard threshold gave a visible staircase on
    # the neckline; a steep ramp keeps fabric coverage smooth while still
    # excluding skin that the mask only partially covers.
    weight = np.clip((coverage - MASK_SOFT_LO) / (MASK_SOFT_HI - MASK_SOFT_LO), 0.0, 1.0)
    weight = weight * weight * (3.0 - 2.0 * weight)
    weight = _keep_main_region(weight)

    luminance = (0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]) / 255.0
    base = np.array(colour, dtype=np.float32) / 255.0

    # Trim: dark and near-neutral. Chroma is the discriminator, since shadowed
    # white fabric stays slightly cool while printed black trim is neutral.
    maximum = rgb.max(axis=2) / 255.0
    minimum = rgb.min(axis=2) / 255.0
    chroma = np.where(maximum > 0, (maximum - minimum) / np.maximum(maximum, 1e-6), 0.0)
    trim = ((luminance < TRIM_MAX_LUMINANCE) & (chroma < TRIM_MAX_CHROMA)).astype(np.float32)
    fabric = weight * (1.0 - trim)

    region = fabric > 0.5
    if not region.any():
        return portrait

    low = float(np.percentile(luminance[region], 3))
    high = float(np.percentile(luminance[region], 97))
    span = max(0.08, high - low)
    normalised = np.clip((luminance - low) / span, 0.0, 1.0)
    shade = SHADOW_FLOOR + (1.0 - SHADOW_FLOOR) * normalised

    tinted = np.clip(base[None, None, :] * shade[..., None], 0.0, 1.0) * 255.0

    detail = np.clip((luminance - 0.5) * 0.22, -0.06, 0.06)[..., None]
    tinted = np.clip(tinted * (1.0 + detail), 0.0, 255.0)

    blended = rgb * (1 - fabric[..., None]) + tinted * fabric[..., None]
    combined = np.concatenate([blended, pixels[..., 3:]], axis=2)
    return Image.fromarray(np.clip(combined, 0, 255).astype(np.uint8), "RGBA")


def build_gallery(
    database: Database,
    repository: ProductionRepository,
    settings: FactorySettings,
    output: Path,
    *,
    limit: int = 120,
) -> Path:
    with database.open() as connection:
        rows = repository.all_published(connection)[:limit]

    entries: list[dict[str, object]] = []
    for row in rows:
        portrait_file = assets.resolve_published(settings, str(row["portrait_path"]))
        mask_file = assets.resolve_published(settings, str(row["mask_path"]))
        if not (portrait_file.is_file() and mask_file.is_file()):
            continue
        with Image.open(portrait_file) as opened:
            portrait = opened.convert("RGBA").copy()
        with Image.open(mask_file) as opened:
            mask = opened.convert("L").copy()

        appearance = json.loads(str(row["appearance_json"]))
        variants = []
        for name, colour in TEAMS:
            image = portrait if colour is None else _recolour(portrait, mask, colour)
            variants.append({"team": name, "src": _data_uri(image.resize((192, 192), Image.LANCZOS))})

        entries.append(
            {
                "id": str(row["portrait_id"]),
                "bytes": int(row["portrait_bytes"]) + int(row["mask_bytes"]),
                "appearance": appearance,
                "portrait": _data_uri(portrait),
                "mask": _data_uri(mask),
                "variants": variants,
            }
        )

    html = _render(entries)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(html, encoding="utf-8")
    return output


def _render(entries: list[dict[str, object]]) -> str:
    payload = json.dumps(entries)
    teams = [name for name, _ in TEAMS]
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Hoop Rush — portrait gallery</title>
<style>
  :root {{ color-scheme: dark; }}
  * {{ box-sizing: border-box; }}
  body {{ margin:0; background:#111214; color:#e7e9ee;
         font:14px/1.5 ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif; }}
  header {{ padding:20px 24px; border-bottom:1px solid #24262c; position:sticky; top:0;
            background:#111214f2; backdrop-filter:blur(8px); z-index:5; }}
  h1 {{ margin:0 0 4px; font-size:17px; letter-spacing:-.01em; }}
  .sub {{ color:#98a0b0; font-size:13px; }}
  .controls {{ display:flex; gap:8px; flex-wrap:wrap; margin-top:14px; }}
  button {{ background:#1c1e24; color:#dfe3ea; border:1px solid #2b2e37; border-radius:7px;
            padding:6px 12px; font-size:12.5px; cursor:pointer; }}
  button:hover {{ background:#24272f; border-color:#3a3e49; }}
  button[aria-pressed="true"] {{ background:#2c4a86; border-color:#3d63ad; color:#fff; }}
  main {{ padding:20px 24px 64px; }}
  .grid {{ display:grid; gap:12px;
           grid-template-columns:repeat(auto-fill,minmax(190px,1fr)); }}
  figure {{ margin:0; background:#181a1f; border:1px solid #24262c; border-radius:10px;
            overflow:hidden; }}
  .frame {{ display:grid; grid-template-columns:1fr 1fr; background:
            repeating-conic-gradient(#2a2d34 0% 25%, #22252b 0% 50%) 50%/16px 16px; }}
  .frame img {{ width:100%; display:block; }}
  figcaption {{ padding:8px 10px; font-size:11.5px; color:#98a0b0;
                display:flex; justify-content:space-between; gap:8px; }}
  .id {{ color:#e7e9ee; font-variant-numeric:tabular-nums; }}
  .masklabel {{ font-size:10.5px; color:#6f7789; padding:0 10px 8px; }}
  .empty {{ color:#98a0b0; padding:40px 0; }}
</style></head><body>
<header>
  <h1>Hoop Rush portrait gallery</h1>
  <div class="sub" id="count"></div>
  <div class="controls">
    <button id="view-faces" aria-pressed="true">Faces + masks</button>
    <button id="view-jerseys">Jersey recolour</button>
    <span id="teamrow" style="display:none;gap:8px;flex-wrap:wrap;"></span>
  </div>
</header>
<main><div class="grid" id="grid"></div></main>
<script>
const DATA = {payload};
const TEAMS = {json.dumps(teams)};
let mode = 'faces';
let team = 'Neutral';

const grid = document.getElementById('grid');
const teamRow = document.getElementById('teamrow');
document.getElementById('count').textContent =
  DATA.length + ' accepted portraits · ' +
  (DATA.length ? Math.round(DATA.reduce((a,e)=>a+e.bytes,0)/DATA.length) + ' bytes each' : 'none yet');

TEAMS.forEach((name) => {{
  const b = document.createElement('button');
  b.textContent = name;
  b.dataset.team = name;
  b.setAttribute('aria-pressed', name === team ? 'true' : 'false');
  b.onclick = () => {{
    team = name;
    teamRow.querySelectorAll('button').forEach((x) =>
      x.setAttribute('aria-pressed', x.dataset.team === team ? 'true' : 'false'));
    render();
  }};
  teamRow.appendChild(b);
}});

function render() {{
  grid.innerHTML = '';
  if (!DATA.length) {{
    grid.innerHTML = '<p class="empty">No published portraits. Run <code>produce</code> first.</p>';
    return;
  }}
  for (const entry of DATA) {{
    const fig = document.createElement('figure');
    if (mode === 'faces') {{
      fig.innerHTML =
        '<div class="frame"><img loading="lazy" alt="" src="' + entry.portrait +
        '"><img loading="lazy" alt="" src="' + entry.mask + '"></div>' +
        '<figcaption><span class="id">' + entry.id + '</span>' +
        '<span>' + entry.bytes + ' B</span></figcaption>' +
        '<div class="masklabel">left: portrait · right: jersey mask</div>';
    }} else {{
      const v = entry.variants.find((x) => x.team === team) || entry.variants[0];
      fig.innerHTML =
        '<div class="frame" style="grid-template-columns:1fr"><img loading="lazy" alt="" src="' +
        v.src + '"></div>' +
        '<figcaption><span class="id">' + entry.id + '</span>' +
        '<span>' + v.team + '</span></figcaption>';
    }}
    grid.appendChild(fig);
  }}
}}

document.getElementById('view-faces').onclick = (e) => {{
  mode = 'faces';
  teamRow.style.display = 'none';
  e.target.setAttribute('aria-pressed','true');
  document.getElementById('view-jerseys').setAttribute('aria-pressed','false');
  render();
}};
document.getElementById('view-jerseys').onclick = (e) => {{
  mode = 'jerseys';
  teamRow.style.display = 'inline-flex';
  e.target.setAttribute('aria-pressed','true');
  document.getElementById('view-faces').setAttribute('aria-pressed','false');
  render();
}};
render();
</script></body></html>
"""
