"""Makes the opening and closing stings: short, soft, original (synthesised here, so no licence to track).

    python3 scripts/sting.py          -> audio/sting-open.wav, audio/sting-close.wav

A felt-piano-like tone (harmonics that die away faster the higher they are, a soft attack, a little detune) over a
quiet pad, with a small room reverb. Opening: a rising fifth into a D major chord. Closing: the same falling home.
Deliberately understated: it should feel like a title card, not a jingle.
"""
import wave
from pathlib import Path

import numpy as np

RATE = 48000
NOTE = {"D3": 146.83, "A3": 220.00, "D4": 293.66, "F#4": 369.99, "A4": 440.00, "D5": 587.33}


def tone(freq, dur, vel=1.0, tau=1.4):
    t = np.arange(int(dur * RATE)) / RATE
    out = np.zeros_like(t)
    for k in range(1, 7):
        f = freq * k * (1 + 0.0004 * k * k)  # a touch of stiffness, like a real string
        amp = vel / k ** 1.7
        out += amp * np.sin(2 * np.pi * f * t + 0.3 * k) * np.exp(-t / (tau / k ** 0.75))
    attack = np.clip(t / 0.018, 0, 1) ** 2  # felt hammer, not a click
    release = np.clip((dur - t) / 0.25, 0, 1) ** 2  # never stop dead
    return out * attack * release


def pad(freqs, dur, rise=0.9, fall=1.2, level=0.10):
    t = np.arange(int(dur * RATE)) / RATE
    env = np.clip(t / rise, 0, 1) * np.clip((dur - t) / fall, 0, 1)
    out = sum(np.sin(2 * np.pi * f * t) + np.sin(2 * np.pi * f * 1.003 * t + 1.0) for f in freqs)
    return level * env * out / len(freqs)


def place(buf, sig, at):
    i = int(at * RATE)
    buf[i:i + len(sig)] += sig[: len(buf) - i]


def lowpass(x, cutoff=3800):
    a = np.exp(-2 * np.pi * cutoff / RATE)
    y = np.empty_like(x)
    acc = 0.0
    for i, v in enumerate(x):
        acc = (1 - a) * v + a * acc
        y[i] = acc
    return y


def reverb(x, wet=0.22):
    """A small Schroeder room: four combs in parallel, two all-passes in series."""
    out = np.zeros(len(x) + RATE)
    src = np.concatenate([x, np.zeros(RATE)])
    for d, g in [(1557, 0.80), (1617, 0.79), (1491, 0.78), (1422, 0.77)]:
        y = src.copy()
        for i in range(d, len(y)):
            y[i] += g * y[i - d]
        out += y / 4
    for d, g in [(225, 0.5), (556, 0.5)]:
        y = np.zeros_like(out)
        for i in range(len(out)):
            y[i] = -g * out[i] + (out[i - d] if i >= d else 0) + g * (y[i - d] if i >= d else 0)
        out = y
    return (1 - wet) * src + wet * out


def save(x, name, tail_fade=0.6):
    x = x / np.max(np.abs(x)) * 10 ** (-3 / 20)  # peak at -3 dBFS
    n = int(tail_fade * RATE)
    x[-n:] *= np.linspace(1, 0, n) ** 2
    Path("audio").mkdir(exist_ok=True)
    with wave.open(f"audio/{name}", "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(RATE)
        w.writeframes((x * 32767).astype("<i2").tobytes())
    print(name, f"{len(x) / RATE:.2f} s")


# Opening: D4, A4, then the chord blooms. About 2.2 s.
buf = np.zeros(int(4.0 * RATE))
place(buf, tone(NOTE["D4"], 2.2, 0.8), 0.05)
place(buf, tone(NOTE["A4"], 2.0, 0.7), 0.30)
for n, v in [("D3", 0.5), ("F#4", 0.45), ("D5", 0.4)]:
    place(buf, tone(NOTE[n], 1.9, v, tau=1.8), 0.58)
place(buf, pad([NOTE["D4"], NOTE["A4"]], 2.3, rise=0.5, fall=1.0), 0.0)
save(reverb(lowpass(buf))[: int(2.6 * RATE)], "sting-open.wav")

# Closing: the chord, then A4 falling to D4, held. About 3.4 s.
buf = np.zeros(int(5.0 * RATE))
for n, v in [("D3", 0.5), ("A3", 0.4), ("F#4", 0.45), ("A4", 0.5)]:
    place(buf, tone(NOTE[n], 2.4, v, tau=1.6), 0.05)
place(buf, tone(NOTE["D4"], 3.0, 0.75, tau=2.0), 0.75)
place(buf, pad([NOTE["D3"], NOTE["A3"], NOTE["D4"]], 3.4, rise=0.6, fall=1.6), 0.0)
save(reverb(lowpass(buf))[: int(3.8 * RATE)], "sting-close.wav", tail_fade=1.2)
