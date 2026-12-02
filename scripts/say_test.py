"""Reads short test lines with Kokoro, each voice, into one MP3 per voice with a beep between lines, so a person can
compare spellings of a tricky word by ear. Lines come from a file, one per line.

    python scripts/say_test.py tests/say-lines.txt bf_lily bm_daniel
"""
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro import KPipeline

lines = [l.strip() for l in Path(sys.argv[1]).read_text().splitlines() if l.strip() and not l.startswith("#")]
pipe, RATE = KPipeline(lang_code="b"), 24000
t = np.arange(int(0.12 * RATE)) / RATE
beep = np.concatenate([np.zeros(int(0.35 * RATE)), 0.15 * np.sin(2 * np.pi * 880 * t), np.zeros(int(0.35 * RATE))]).astype(np.float32)
Path("out").mkdir(exist_ok=True)
for voice in sys.argv[2:]:
    parts = []
    for line in lines:
        for _, _, audio in pipe(line, voice=voice, speed=1.05):
            parts.append(np.asarray(audio, dtype=np.float32))
        parts.append(beep)
    wav = f"out/say-test-{voice}.wav"
    sf.write(wav, np.concatenate(parts), RATE)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-b:a", "128k", wav.replace(".wav", ".mp3")], check=True)
    print("wrote", wav.replace(".wav", ".mp3"))
