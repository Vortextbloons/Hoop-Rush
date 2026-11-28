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
| `portrait_factory/imaging/` | matte, alignment, jersey mask, hashing, dedupe, quality, encoding |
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
python -m portrait_factory export
```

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

`config/factory.toml` defaults to `backend = "fake"`, a deterministic procedural
backend used to validate the pipeline without a GPU. It is never published to
the game.

The GPU backend shells out to a local `stable-diffusion.cpp` binary built with
the Vulkan backend:

```toml
[backend]
backend = "sdcpp"
preset = "sdxl-lightning-2step"
sdcpp_binary = "C:/tools/stable-diffusion.cpp/sd.exe"
sdcpp_model = "C:/models/sdxl-lightning-2step.safetensors"
```

The `preset` supplies sampler steps and CFG and records the license decision.
`python -m portrait_factory models` lists every preset with its measured speed
class, realism class, and whether it may legally ship.

| Preset | Steps | Speed | Realism | Shippable |
| --- | --- | --- | --- | --- |
| `sdxs-512-dreamshaper` | 1 | fastest | medium | yes (Apache-2.0) |
| `sdxl-lightning-2step` | 2 | fast | high | yes (openrail++) |
| `sdxl-lightning-4step` | 4 | balanced | high | yes (openrail++) |
| `realvisxl-lightning-4step` | 4 | balanced | highest | yes (openrail++) |
| `sdxl-turbo` | 1 | fastest | medium | **no** (non-commercial) |

**Measured on the target RX 9060 XT (see `docs/benchmark-results.md`):**

- Vulkan 4-step: **1.61 s/image, 37 images/min**, 4.9 GB VRAM.
- ROCm 10.1 4-step: 3.26 s/image. **Vulkan is ~2x faster** and needs no HIP SDK.
- 2 steps produces scanline artifacts on both backends. **Use 4 steps.**

Start with `sdxl-lightning-4step`. It is the fastest preset that produces clean
faces on measured hardware, and it is license-clean for a shipped library.

### sd.cpp invocation details that are not obvious

- LoRAs are activated from the prompt, not a flag: prefix with
  `<lora:sdxl_lightning_2step_lora:1>` and pass `--lora-model-dir`.
- The default `immediately` LoRA apply mode **fails** on these weights
  (`LoRA graph execution failed`). Pass `--lora-apply-mode at_runtime`.
- `--diffusion-fa` is deprecated; use `--flash-attn off,diffusion=on` or omit it.

## Production behavior

- Raising `target_portraits` appends work; it never re-keys or resets the library.
- Portrait ids are permanent and monotonically assigned (`portrait_000001`).
- Raw generation files are deleted as each candidate finishes.
- Rejections are recorded with a reason before their files are removed.
- Paused or interrupted runs return in-flight candidates to `pending`.
- Published assets are validated by `validate` before `export`.
- `doctor` proves the GPU, backend, and matte path before a long run starts.

## Background matting

`subject_matte` runs a U²-Net salient-object model through ONNX Runtime, using
DirectML when present and CPU otherwise. It is combined with the colour matte:
the learned model recovers hair and shoulder edges, and the colour matte clears
any backdrop the model keeps. If the model file is missing or fails, the colour
matte is used and the pipeline keeps running — a missing model is a quality
regression, never a crash.

Override the model path with `backend.matte_model` or `PORTRAIT_MATTE_MODEL`.
Install the runtime with `pip install -e "tools/portrait-factory[onnx]"`.
