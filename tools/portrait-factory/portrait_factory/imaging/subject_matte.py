"""Learned subject matting via ONNX (U²-Net or a compatible salient-object model).

Runs on DirectML when available and falls back to the CPU provider, then to the
colour-based matte. The factory must never fail because a model is missing: the
background is enforced in post-processing, so a weaker matte is a quality
regression rather than a crash.
"""

from __future__ import annotations

import os
from pathlib import Path

import numpy as np
from PIL import Image

from .matte import BorderColorMatte, SubjectMatte

# U2-Net's fixed input size. Models with a dynamic input axis accept anything,
# but 320 keeps timing predictable.
U2NET_INPUT = 320
DEFAULT_MODEL_PATH = Path.home() / ".u2net" / "u2net.onnx"


class SubjectMatteUnavailable(RuntimeError):
    """Raised when the ONNX runtime or model file cannot be loaded."""


class OnnxSubjectMatte:
    """Salient-object alpha from an ONNX model, refined by the colour matte.

    The model supplies the coarse subject silhouette; the colour matte trims the
    backdrop remaining inside it and cleans the alpha edge. That combination is
    more reliable than either alone on a subject that fills most of the frame.
    """

    name = "onnx-u2net-v1"

    def __init__(
        self,
        model_path: Path | str | None = None,
        *,
        prefer_gpu: bool = True,
        input_size: int = U2NET_INPUT,
        threshold: float = 0.35,
    ) -> None:
        path = Path(model_path or os.environ.get("PORTRAIT_MATTE_MODEL") or DEFAULT_MODEL_PATH)
        if not path.is_file():
            raise SubjectMatteUnavailable(f"subject matte model not found: {path}")

        try:
            import onnxruntime as ort
        except ImportError as error:  # pragma: no cover - optional dependency
            raise SubjectMatteUnavailable(
                "onnxruntime is not installed; install the `onnx` extra"
            ) from error

        available = ort.get_available_providers()
        providers: list[str] = []
        if prefer_gpu:
            for candidate in ("DmlExecutionProvider", "CUDAExecutionProvider", "ROCMExecutionProvider"):
                if candidate in available:
                    providers.append(candidate)
        providers.append("CPUExecutionProvider")

        options = ort.SessionOptions()
        # Single-threaded graph optimisation is enough for a 320px forward pass
        # and avoids competing with the processing pool.
        options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        self._session = ort.InferenceSession(str(path), sess_options=options, providers=providers)
        self._input_name = self._session.get_inputs()[0].name
        self.input_size = input_size
        self.threshold = threshold
        self.provider = self._session.get_providers()[0]
        self._fallback = BorderColorMatte()
        # DirectML sessions are not reliably safe for concurrent Run calls from
        # the processing pool, so forward passes are serialized.
        import threading

        self._lock = threading.Lock()

    def _forward(self, image: Image.Image) -> np.ndarray:
        resized = image.convert("RGB").resize(
            (self.input_size, self.input_size), Image.Resampling.BILINEAR
        )
        array = np.asarray(resized, dtype=np.float32) / 255.0
        mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
        std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
        normalised = (array - mean) / std
        tensor = np.transpose(normalised, (2, 0, 1))[None, ...]
        with self._lock:
            outputs = self._session.run(None, {self._input_name: tensor})
        # U2-Net returns the fused map first, then side outputs.
        prediction = outputs[0][0, 0]
        low, high = float(prediction.min()), float(prediction.max())
        if high > low:
            prediction = (prediction - low) / (high - low)
        return prediction

    def alpha(self, image: Image.Image) -> np.ndarray:
        try:
            prediction = self._forward(image)
        except Exception:  # noqa: BLE001 - never fail a candidate over a model
            return self._fallback.alpha(image)

        mask = Image.fromarray((prediction * 255).astype(np.uint8), mode="L")
        mask = mask.resize(image.size, Image.Resampling.BILINEAR)
        learned = np.asarray(mask, dtype=np.float32) / 255.0
        learned = np.clip((learned - self.threshold) / (1.0 - self.threshold), 0.0, 1.0)

        refined = self._fallback.alpha(image)
        if float((learned > 0.5).mean()) < 0.02:
            # Model returned almost nothing; trust the colour matte alone.
            return refined
        # Union: the flat enforced backdrop makes the colour matte free of false
        # positives, so combining keeps model-recovered hair and shoulder edges
        # while the colour matte still clears any backdrop the model retained.
        combined = np.maximum(learned, refined)
        combined[refined < 0.02] = 0.0
        return combined


def build_subject_matte(
    model_path: Path | str | None = None,
    *,
    prefer_gpu: bool = True,
) -> SubjectMatte:
    """Best available matte, falling back to the colour matte."""
    try:
        return OnnxSubjectMatte(model_path, prefer_gpu=prefer_gpu)
    except SubjectMatteUnavailable:
        return BorderColorMatte()
