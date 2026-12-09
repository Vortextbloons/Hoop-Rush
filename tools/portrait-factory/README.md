# Portrait Factory

Local-only utility that generates, processes, validates, and publishes fictional
basketball player portraits for Hoop Rush. See `spec/Image/Spec_A.md` for the
requirements and `spec/Image/Spec_B.md` for the runtime consumer.

The factory never runs in the game and does not import from `apps/web` or
`packages/*`. The game reads only the exported manifest and published assets.

## Layout

| Path | Owns |
| --- | --- |
| `portrait_factory/settings.py` | `config/factory.toml` parsing, build paths, version constants |
| `portrait_factory/appearance/` | taxonomy parsing, diversity-aware sampling, prompt template |
| `portrait_factory/backends/` | generation backends (`fake` for dev, `sdcpp` for GPU) |
| `portrait_factory/imaging/` | matte, alignment, jersey mask, team recolour, hashing, dedupe, quality, encoding |
| `portrait_factory/production/` | planner, pipeline, concurrent runner, repository, cleanup, assets |
| `portrait_factory/reports/` | status/diversity/storage, validation, contact sheets, coverage tree, manifest export |
| `portrait_factory/backends/presets.py` | model presets with speed, realism, and license gating |
| `portrait_factory/imaging/subject_matte.py` | ONNX learned matte (DirectML/CPU) behind the matte protocol |
| `portrait_factory/diagnostics.py` | `doctor`: GPU, backend, matte, and license verification |
| `data/appearance.json` | appearance categories, weights, minimum shares, incompatibility rules |
| `config/factory.toml` | targets, image budgets, quality thresholds, backend selection |
| `tests/` | unit tests for every layer that owns a rule |
| `run_tests.py` | test runner honoring the repository's `test:quick` exclusions |

`build/` (default `.build/`) holds the SQLite production database, temporary raw
images, published assets, retained references, and reports. It is disposable
except for the database and published assets.

## Workflow

```powershell
python -m venv .venv-portraits
.venv-portraits\Scripts\Activate.ps1
pip install -e tools/portrait-factory

python -m portrait_factory doctor
python -m portrait_factory models
python -m portrait_factory plan --target 200
python -m portrait_factory produce --limit 50 --preset sdxl-lightning-2step
python -m portrait_factory status
python -m portrait_factory coverage-tree
python -m portrait_factory sheet --masks
python -m portrait_factory validate
python -m portrait_factory remask
python -m portrait_factory reindex
python -m portrait_factory publish
python -m portrait_factory export
```

`remask` rebuilds published jersey masks from the published portraits, so a
change to mask extraction does not cost a full GPU regeneration. New art still
flows through `produce`.

`reindex` rebuilds the stored face descriptors from the published portraits.
Duplicate detection trusts two signals, and the descriptor used to be taken over
the whole frame; rewriting the stored values lets a fixed derivation apply to
portraits accepted before the fix. The perceptual hash is left alone because it
is computed before WebP encoding.

`publish` mirrors the library into `apps/web/static/portraits/<version>/`
with the manifest beside it; `produce` runs it automatically at the end of a run.

Tests run without a GPU: `bun run --filter @hoop-rush/portrait-factory test:run`,
or `python run_tests.py` from this directory. `test:quick` honors the root
exclusion manifest.

### Coverage folders

`coverage-tree` mirrors every accepted portrait into
`library/coverage/<category>/<variation>/`, using hard links where the filesystem
supports them. The count of files in a folder *is* that variation's coverage, so
`du -sh .build/library/coverage/*` or a file browser answers "what is
under-represented" without the database. The tree is a development view; the
manifest and the game resolve only the sharded `library/portraits/` paths.

### Backends

`config/factory.toml` defaults to `sdcpp-server`, the production path: a resident
`sd-server` process answering in **~1.2 s/image** at **~52% acceptance**.

```powershell
# start once; keeps the checkpoint resident
sd-server.exe -m sdxl_lightning_4step.safetensors --listen-port 1234 --model-dir models

# then produce
python -m portrait_factory produce --limit 100
```

`runner.generation_workers` (default 2) runs that many sd-server instances in
parallel on consecutive ports (1234, 1235, ...), each with the checkpoint
resident (~4.9 GB VRAM apiece). `preview` starts every instance for you; for
`produce`, start each instance yourself on its port before running. One
instance still renders its share sequentially with explicit seeds — the
parallelism is across instances, never concurrent calls into one instance.

Measured working recipe (RX 9060 XT, Vulkan):

| Setting | Value | Why |
|---|---|---|
| Model | `RealVisXL_V5.0_Lightning_fp16.safetensors` (6.46 GB) | Photoreal SDXL + Lightning distillation in one checkpoint; **90% acceptance** |
| Steps / CFG | 4 / 1.0 | Tested; author's 5-step DPM++ SDE is slower with no gain for faces |
| Sampler | `Euler` | `euler_a` degrades Lightning; `dpm++sde` fails (sd.cpp name is `dpm++2m_sde`) |
| Resolution | 512 | 1024 is 4x slower and does not survive the 192px downscale |
| Throughput | ~1.4 s/img, 43 img/min | 4.9 GB VRAM, 5.5 KB published per player |

At 90% acceptance, 20,000 portraits is ~8.6 hours of GPU time.

Fallbacks: `backend = "sdcpp"` (one CLI process per image) is identical in
quality but ~5.3 s/image. `backend = "fake"` is deterministic procedural art for
pipeline work and is never published.

`python -m portrait_factory models` lists presets with license gating.
Select a production backend only after `doctor` and `benchmark` pass.

| Preset | Steps | Speed | Realism | Shippable |
| --- | --- | --- | --- | --- |
| `sdxs-512-dreamshaper` | 1 | fastest | medium | yes (Apache-2.0) |
| `sdxl-lightning-2step` | 2 | fast | high | yes (openrail++) |
| `sdxl-lightning-4step` | 4 | fast | high | yes (openrail++) |
| **`realvisxl-lightning-4step`** | **4** | **fast** | **highest** | **yes (OpenRAIL++-M)** |
| `sdxl-turbo` | 1 | fastest | medium | **no** (non-commercial) |

See `docs/benchmark-results.md` for the full measurement log, including three
earlier conclusions that were later proven wrong.

### sd.cpp invocation details that are not obvious

- `-b/--batch-count` is **not** a seed list: it renders N images from one
  `--seed`, deriving the rest internally. Do not map batch positions to planned
  seeds.
- The full checkpoint needs no LoRA tag. For a base model + LoRA, LoRAs activate
  from the prompt (`<lora:name:1>`), and the default `immediately` apply mode
  fails on the Lightning LoRA — pass `--lora-apply-mode at_runtime`.
- `--diffusion-fa` is deprecated; use `--flash-attn off,diffusion=on` or omit it.

## Where the images are

Everything published lives under `tools/portrait-factory/.build/`, which is
git-ignored and disposable except for the database and published assets:

```
.build/
  factory.db                                   production records, ids, rejections
  library/
    portraits/0000/portrait_000001.webp        published 192x192 RGBA portrait
    masks/0000/portrait_000001_jersey.webp     jersey coverage mask
    coverage/<category>/<variation>/           one folder per variation
    portraits-manifest.json                    runtime manifest
  references/                                  ~50 retained full-res portraits
  reports/
    gallery.html                               browsable gallery + jersey recolour
    contact-sheet.png                          grid with masks
```

### Where the game reads them

`produce` mirrors the finished library into the served directory when a run
ends, and `publish` does it on demand:

```powershell
python -m portrait_factory produce --limit 610     # ~500 accepted, publishes at the end
python -m portrait_factory produce --limit 610 --no-publish
python -m portrait_factory publish                 # re-sync any time
```

`publish.destination` in `config/factory.toml` sets the target, with
`versions.library_version` appended:

```
apps/web/static/portraits/v1/
  portraits/0000/portrait_000001.webp
  masks/0000/portrait_000001_jersey.webp
  portraits-manifest.json          entries resolve relative to this file
```

`static/portraits/` sits beside `static/data/`, which stays reserved for the
CLI-imported dataset that `hoop-rush data validate` checks.

Copies compare bytes and skip matches, so publishing after a short run writes
only the new files. Bumping `library_version` starts a clean directory instead
of mixing generations. Publishing does not commit anything — that stays a
deliberate step, because the assets end up in the Pages build.

### Viewing them

```powershell
python -m portrait_factory gallery         # -> .build/reports/gallery.html
python -m portrait_factory sheet --masks   # -> .build/reports/contact-sheet.png
python -m portrait_factory coverage-tree   # per-variation folders
```

`gallery.html` is self-contained (images embedded as data URIs), so just
double-click it — no server needed. It has two views: **faces + masks**, showing
each portrait beside its jersey mask so mask quality is directly judgeable, and
**jersey recolour**, applying eight franchise palettes through the mask live.

Coverage folders answer "what is under-represented" straight from a file browser:
the number of files in `coverage/hairstyle/buzz-cut/` *is* that variation's
coverage.

## Production behavior

- Raising `target_portraits` appends work; it never re-keys or resets the library.
- Portrait ids are permanent and monotonically assigned (`portrait_000001`).
- Raw generation images stay in memory through the bounded hand-off queue; nothing is written to disk per candidate.
- Run stats report per-stage processing seconds (`matte`, `detect`, `dedupe`, `encode`, `publish`, summed across processing workers) next to generation seconds, so a CPU-bound run is visible instead of guessing.
- Rejections are recorded with a reason before their files are removed.
- Paused or interrupted runs return in-flight candidates to `pending`.
- Published assets are validated by `validate` before `export`.
- `doctor` proves the GPU, backend, and matte path before a long run starts.
- Duplicate detection combines a perceptual hash with a face descriptor taken
  over the head crop. The hash rejects structural near-copies; the descriptor
  catches restyled lookalikes. A threshold that also rejected different faces
  cost about half of every batch: on 80 candidates with `max_phash_distance = 4`
  and the head descriptor, 75% were accepted and 10% were duplicates, against
  44% and 46% before.

## Background matting

`subject_matte` runs a U²-Net salient-object model through ONNX Runtime, using
DirectML when present and CPU otherwise. It is combined with the colour matte:
the learned model recovers hair and shoulder edges, and the colour matte clears
any backdrop the model keeps. If the model file is missing or fails, the colour
matte is used and the pipeline keeps running — a missing model is a quality
regression, never a crash.

Override the model path with `backend.matte_model` or `PORTRAIT_MATTE_MODEL`.
Install the runtime with `pip install -e "tools/portrait-factory[onnx]"`.
