"""Engine registry for the sidecar. Each engine is a class with `synth(text, out, voice, **opts) -> (file, dur, sr)`."""
from __future__ import annotations

_CACHE: dict[str, object] = {}

NAMES = ("kokoro", "indic")


def get(name: str):
    if name not in NAMES:
        raise ValueError(f"unknown engine {name!r}; sidecar engines: {', '.join(NAMES)}")
    if name not in _CACHE:
        if name == "kokoro":
            from .kokoro_engine import KokoroEngine
            _CACHE[name] = KokoroEngine()
        elif name == "indic":
            from .indic_engine import IndicEngine
            _CACHE[name] = IndicEngine()
    return _CACHE[name]
