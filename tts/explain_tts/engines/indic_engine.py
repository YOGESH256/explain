"""AI4Bharat Indic Parler-TTS (ai4bharat/indic-parler-tts, Apache-2.0). ~3.75 GB of weights on first use."""
from __future__ import annotations

import os
import re

import numpy as np
import soundfile as sf

REPO = "ai4bharat/indic-parler-tts"

# Recommended speakers from the model card, by language code and gender.
SPEAKERS: dict[str, dict[str, str]] = {
    "hi": {"male": "Rohit", "female": "Divya"},
    "mr": {"male": "Sanjay", "female": "Sunita"},
    "ta": {"female": "Jaya"},
    "bn": {"male": "Arjun", "female": "Aditi"},
    "gu": {"male": "Yash", "female": "Neha"},
    "kn": {"male": "Suresh", "female": "Anu"},
    "ml": {"male": "Harish", "female": "Anjali"},
    "te": {"male": "Prakash", "female": "Lalitha"},
    "en": {"male": "Thoma", "female": "Mary"},
}
# Every named speaker on the model card (69 voices, 18 languages).
_KNOWN = {n for g in SPEAKERS.values() for n in g.values()} | set("""
Amit Sita Poonam Rakesh Arjun Aditi Tapan Rashmi Arnav Riya Bikram Maya Kalpana Bhanu Champa Karan
Thoma Mary Swapna Dinesh Meera Jatin Aakash Sneha Kabir Tisha Chingkhei Thoiba Priya Tarun Gauri Nisha
Raghav Kavya Ravi Vikas Yash Neha Rohit Divya Aman Rani Suresh Anu Chetan Vidya Anjali Anju Harish
Laishram Ranjit Sanjay Sunita Nikhil Radha Varun Isha Amrita Manas Debjani Divjot Gurpreet Aryan
Kavitha Jaya Prakash Lalitha Kiran
""".split())

STYLE = "delivers a clear, natural speech at a moderate pace and pitch, with very clear audio: the recording is of very high quality, the voice sounds close up and there is no background noise."


def describe(voice: str) -> str:
    """`hi-IN-female` | `ta-IN-male` | `Divya` -> Parler description prompt."""
    m = re.fullmatch(r"([a-z]{2})(?:-[A-Za-z]{2})?-(male|female)", voice)
    if m:
        lang, gender = m.group(1), m.group(2)
        name = SPEAKERS.get(lang, {}).get(gender)
        if name:
            return f"{name}'s voice {STYLE}"
        return f"A {gender} speaker {STYLE}"
    if voice in _KNOWN or re.fullmatch(r"[A-Z][a-z]+", voice):
        return f"{voice}'s voice {STYLE}"
    raise ValueError(f"indic voice {voice!r}: use <lang>-<REGION>-<male|female> (e.g. hi-IN-female) or a speaker name (e.g. Divya)")


class IndicEngine:
    name = "indic"

    def __init__(self) -> None:
        self._model = None

    def _load(self):
        if self._model is None:
            import torch
            from parler_tts import ParlerTTSForConditionalGeneration
            from transformers import AutoTokenizer

            want = os.environ.get("EXPLAIN_TTS_DEVICE", "cpu")
            device = "mps" if want == "mps" and torch.backends.mps.is_available() else "cpu"
            model = ParlerTTSForConditionalGeneration.from_pretrained(REPO).to(device)
            tok = AutoTokenizer.from_pretrained(REPO)
            desc_tok = AutoTokenizer.from_pretrained(model.config.text_encoder._name_or_path)
            self._model = (model, tok, desc_tok, device)
        return self._model

    def synth(self, text: str, out: str, voice: str = "hi-IN-female", description: str | None = None, **_):
        import torch

        desc = description or describe(voice)
        model, tok, desc_tok, device = self._load()
        d = desc_tok(desc, return_tensors="pt").to(device)
        p = tok(text, return_tensors="pt").to(device)
        with torch.no_grad():
            gen = model.generate(
                input_ids=d.input_ids, attention_mask=d.attention_mask,
                prompt_input_ids=p.input_ids, prompt_attention_mask=p.attention_mask,
            )
        wav = gen.cpu().numpy().squeeze().astype(np.float32)
        sr = int(model.config.sampling_rate)
        sf.write(out, wav, sr)
        return out, len(wav) / sr, sr
