# Fictional portrait deck photos

Every `pp-std-*.webp` / `pp-hero-*.webp` in this directory is a
**fictional synthetic person** — no real players — derived from the
[SFHQ (Synthetic Faces High Quality)](https://github.com/SelfishGene/SFHQ-dataset)
dataset sample packs (SFHQ part 3 + part 4 samples, mirrored at
<https://huggingface.co/datasets/bitmind/SyntheticFacesHQ>).

License: the SFHQ dataset is listed CC0 (public domain) on Kaggle and
its GitHub repository is MIT-licensed (Copyright (c) 2022 David
Beniaguev). These crops are redistributed under CC0; credit to David
Beniaguev / SelfishGene is appreciated.

Processing (see `scripts/import-fictional-faces.py`): sample faces were
filtered to single frontal adult faces, center-cropped from the
1024×1024 sources to a 480×600 WebP per deck slot. Derived appearance
attributes (skin tone, hair color, nose shape, predicted age) live in
`src/lib/features/portrait-creator/fictional-face-sources.ts` and are
estimates used only for Photo Creator filtering.

Regenerate with:

```
bun scripts/import-fictional-faces.py
```

(requirements: `pip install age-and-gender mediapipe pillow numpy` in an
isolated venv; packs and classification caches land in `%TEMP%/hoop-rush-sfhq`.)
