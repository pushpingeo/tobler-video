"""Voices a briefing with Kokoro-82M (Apache-2.0, runs on CPU): one MP3 per scene, from say.json.

    python scripts/tts_kokoro.py scoop-hill bm_george

Writes briefings/<brief>/audio/kokoro-<voice>/01.mp3 ... ready for scripts/timing.mjs and scripts/film.mjs.
Needs: pip install kokoro soundfile (plus torch), espeak-ng, ffmpeg. The weights download from Hugging Face on first
use, so this runs in the GitHub Action, not in the build workspace.
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro import KPipeline

brief, voice = sys.argv[1], sys.argv[2]
speed = float(sys.argv[3]) if len(sys.argv) > 3 else 1.05  # a touch quicker keeps a briefing under three minutes
say = json.loads(Path(f"briefings/{brief}/say.json").read_text())
# Kokoro's own pronunciation fixes from the lexicon (longest first, whole words).
import re
fixes = json.loads(Path("briefings/lexicon.json").read_text()).get("_engines", {}).get("kokoro", {})
for k in sorted((k for k in fixes if not k.startswith("_")), key=len, reverse=True):
    say = {sid: re.sub(rf"(?<![\w']){re.escape(k)}(?![\w'])", fixes[k], t) for sid, t in say.items()}
out = Path(f"briefings/{brief}/audio/kokoro-{voice}")
out.mkdir(parents=True, exist_ok=True)

# lang_code "b" is British English; voice names starting bm_/bf_ are British male/female.
pipe = KPipeline(lang_code="b")
RATE = 24000
gap = np.zeros(int(0.26 * RATE), dtype=np.float32)  # a short breath between sentences

for sid, text in say.items():
    parts = []
    # One sentence at a time: steadier delivery, and real pauses for the timing step to find.
    for _, _, audio in pipe(text, voice=voice, speed=speed, split_pattern=r"(?<=[.!?:])\s+"):
        parts += [np.asarray(audio, dtype=np.float32), gap]
    wav = out / f"{sid}.wav"
    sf.write(wav, np.concatenate(parts[:-1]), RATE)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-b:a", "128k", str(out / f"{sid}.mp3")], check=True)
    wav.unlink()
    print(sid, f"{sum(len(p) for p in parts[:-1]) / RATE:.1f} s")
