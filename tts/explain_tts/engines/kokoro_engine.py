"""Kokoro-82M (hexgrad/Kokoro-82M, Apache-2.0). CPU is fine: 82M params."""
from __future__ import annotations

import numpy as np
import soundfile as sf

SR = 24000


class KokoroEngine:
    name = "kokoro"

    def __init__(self) -> None:
        self._pipelines: dict[str, object] = {}

    def _pipeline(self, lang: str):
        if lang not in self._pipelines:
            from kokoro import KPipeline  # heavy import, deferred
            self._pipelines[lang] = KPipeline(lang_code=lang, repo_id="hexgrad/Kokoro-82M")
        return self._pipelines[lang]

    def synth(self, text: str, out: str, voice: str = "af_heart", speed: float = 1.0, **_):
        # First letter of the voice id is Kokoro's language code (a, b, h, e, f, i, p, j, z).
        lang = voice[:1].lower() if voice else "a"
        pipe = self._pipeline(lang)
        chunks = [audio for _, _, audio in pipe(text, voice=voice, speed=speed) if audio is not None]
        if not chunks:
            raise RuntimeError("kokoro produced no audio")
        wav = np.concatenate([np.asarray(c, dtype=np.float32) for c in chunks])
        sf.write(out, wav, SR)
        return out, len(wav) / SR, SR
