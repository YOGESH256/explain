"""JSON-lines server: one request object per stdin line, one response object per stdout line.

Everything the models print is redirected to stderr so stdout stays a clean protocol channel.
"""
from __future__ import annotations

import contextlib
import json
import os
import sys
import traceback

from . import engines


def _reply(real_stdout, obj: dict) -> None:
    real_stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    real_stdout.flush()


def handle(req: dict) -> dict:
    op = req.get("op")
    if op == "ping":
        return {"ok": True, "engines": list(engines.NAMES), "pid": os.getpid()}
    if op == "synth":
        eng = engines.get(req.get("engine", "kokoro"))
        text, out = req.get("text"), req.get("out")
        if not text or not out:
            raise ValueError("synth needs text and out")
        opts = {k: v for k, v in req.items() if k in ("voice", "speed", "description")}
        file, dur, sr = eng.synth(text, out, **opts)
        return {"ok": True, "file": file, "dur": dur, "sr": sr}
    if op == "quit":
        return {"ok": True, "bye": True}
    raise ValueError(f"unknown op {op!r}")


def main() -> int:
    real_stdout = sys.stdout
    sys.stdout = sys.stderr  # library chatter goes to stderr
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except json.JSONDecodeError as e:
            _reply(real_stdout, {"id": None, "ok": False, "error": f"bad json: {e}"})
            continue
        rid = req.get("id")
        try:
            with contextlib.redirect_stdout(sys.stderr):
                res = handle(req)
            res["id"] = rid
            _reply(real_stdout, res)
            if res.get("bye"):
                return 0
        except Exception as e:  # noqa: BLE001 - report every failure to the caller
            traceback.print_exc(file=sys.stderr)
            _reply(real_stdout, {"id": rid, "ok": False, "error": f"{type(e).__name__}: {e}"})
    return 0
