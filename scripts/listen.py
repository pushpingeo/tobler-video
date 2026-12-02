"""Listens to a voice's clips and compares what was said with the script, before any filming.

    python scripts/listen.py scoop-hill kokoro-bf_lily

Transcribes each clip with Whisper (faster-whisper, small.en, on CPU) and checks two things:
  1. Numbers: every number heard must be the number in the script, in order. Any difference fails the run.
  2. Words: the rest is compared word by word and differences are listed for a person to check (a misread
     acronym usually shows up here). These don't fail the run, because speech-to-text mishears too.
Writes briefings/<brief>/listen-<voice>.md and exits 1 if a number is wrong.
"""
import difflib
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel
from text_to_num import alpha2digit

brief, voice = sys.argv[1], sys.argv[2]
say = json.loads(Path(f"briefings/{brief}/say.json").read_text())
model = WhisperModel("small.en", device="cpu", compute_type="int8")


def norm(t):
    t = re.sub(r"\[([^\]]+)\]\(/[^)]*/\)", r"\1", t)  # Kokoro phoneme syntax: compare the word, not the phonemes
    t = t.lower().replace("’", "'")
    t = re.sub(r"\bess\b", "s", t)
    t = re.sub(r"\beye\b", "i", t)
    # Spelled-out letters, however they come back: "triple S I", "triple SSI", "S.S.S.I." -> "sssi"
    t = re.sub(r"\btriple\s*s{1,3}\s*\.?\s*i\b", "sssi", t)
    t = re.sub(r"\b(?:[a-z]\.\s*){2,}", lambda m: re.sub(r"[.\s]", "", m.group(0)) + " ", t)
    t = re.sub(r"\b([b-hj-z])\s+(?=[b-z]\b)", r"\1", t)  # "s a c" stays apart from words, "s i" -> "si"
    t = alpha2digit(t, "en")  # "twenty-six" -> "26", so both sides compare as digits
    t = re.sub(r"\b(\d+) and a half\b", lambda m: f"{m.group(1)}.5", t)
    t = re.sub(r"(?<=\d),(?=\d{3})", "", t)
    t = re.sub(r"\b(kilo)?meters?\b", lambda m: m.group(0).replace("meter", "metre"), t)  # US spellings from Whisper
    t = re.sub(r"[^a-z0-9.' ]", " ", t)
    t = re.sub(r"\.(?!\d)", " ", t)
    return t.split()


def pcm16k(path):
    """Decode with ffmpeg to 16 kHz mono float, so no audio library version can get in the way."""
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", "16000", "-"], check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def numbers(words):
    return [w for w in words if re.fullmatch(r"\d+(\.\d+)?", w)]


report, failed = [f"# Listening check: {brief}, {voice}\n"], False
for sid, text in say.items():
    segs, _ = model.transcribe(pcm16k(f"briefings/{brief}/audio/{voice}/{sid}.mp3"), language="en", beam_size=5)
    heard = " ".join(s.text.strip() for s in segs)
    exp, got = norm(text), norm(heard)
    # Homophones: where the script has a number, "for"/"to"/"won" in the same spot is that number heard.
    HOMO = {"4": {"for", "fore"}, "2": {"to", "too"}, "1": {"won"}, "8": {"ate"}}
    for op, a1, a2, b1, b2 in difflib.SequenceMatcher(a=exp, b=got, autojunk=False).get_opcodes():
        if op == "replace" and a2 - a1 == b2 - b1:
            for k in range(a2 - a1):
                if got[b1 + k] in HOMO.get(exp[a1 + k], ()):
                    got[b1 + k] = exp[a1 + k]
    ne, ng = numbers(exp), numbers(got)
    ok_nums = ne == ng
    failed |= not ok_nums
    sm = difflib.SequenceMatcher(a=exp, b=got, autojunk=False)
    diffs = [(" ".join(exp[a1:a2]), " ".join(got[b1:b2])) for op, a1, a2, b1, b2 in sm.get_opcodes() if op != "equal"]
    match = sm.ratio()
    print(f"{sid}: words {match:.0%}, numbers {'ok' if ok_nums else 'WRONG'} {ne if not ok_nums else ''} {ng if not ok_nums else ''}")
    report.append(f"## {sid}  words {match:.0%} · numbers {'ok' if ok_nums else '**WRONG**'}\n")
    if not ok_nums:
        report.append(f"- script numbers: {ne}\n- heard numbers: {ng}\n")
    for a, b in diffs:
        report.append(f"- script: `{a or '—'}` · heard: `{b or '—'}`")
    report.append(f"\n> {heard}\n")
Path(f"briefings/{brief}/listen-{voice}.md").write_text("\n".join(report) + "\n")
sys.exit(1 if failed else 0)
