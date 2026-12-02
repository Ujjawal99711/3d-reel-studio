"""Epic storm score, all synthesised in Python."""
import numpy as np, wave, math
SR = 44100; T = 15.5; N = int(T * SR); r = np.random.default_rng(2); tt = np.arange(N) / SR
def env(n, a, rr): x = np.arange(n) / SR; return np.minimum(1, x / max(a, 1e-4)) * np.exp(-x * rr)
def sine(f, d, a=0.003, rr=8): n = int(d * SR); return np.sin(2 * np.pi * f * np.arange(n) / SR) * env(n, a, rr)
def noise(d, a, rr): n = int(d * SR); return r.normal(0, 1, n) * env(n, a, rr)
def lp(x, k): return np.convolve(x, np.ones(k) / k, 'same')
def add(b, x, t0, g):
    i0 = int(t0 * SR)
    if 0 <= i0 < N: j = min(N, i0 + len(x)); b[i0:j] += x[:j - i0] * g
out = np.zeros(N)
# wind: slow-moving filtered noise
wind = lp(r.normal(0, 1, N), 60) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.13 * tt) ** 2); out += wind * 0.5
# drone + low strings
out += 0.12 * np.sin(2 * np.pi * 55 * tt) + 0.08 * np.sin(2 * np.pi * 82.4 * tt) * np.clip(tt / 6, 0, 1)
# war drums: build through the circle, hit hard on the attack
for k, t0 in enumerate(np.arange(2.2, 9.0, 0.75)):
    n = int(0.6 * SR); x = np.arange(n) / SR; drum = np.sin(2 * np.pi * (60 + 80 * np.exp(-x * 20)) * x) * np.exp(-x * 6); add(out, drum, t0, 0.35 + 0.05 * k)
for t0 in (3.2, 5.8, 9.4, 12.2):
    n = int(1.2 * SR); x = np.arange(n) / SR; boom = np.sin(2 * np.pi * (40 + 60 * np.exp(-x * 10)) * x) * np.exp(-x * 2.5); add(out, boom, t0, 1.0)
# thunder on each lightning
for t0 in (0.35, 6.0, 13.6):
    n = int(2.5 * SR); th = lp(r.normal(0, 1, n), 30) * np.exp(-np.arange(n) / SR * 1.4) * (1 + 0.6 * np.sin(np.arange(n) / SR * 13)); add(out, th, t0 + 0.15, 1.6)
    add(out, np.concatenate([[0], np.diff(noise(0.15, 0.001, 25))]) * 2, t0, 0.5)
# wing flaps: soft whumps, louder when the dragon is close
for t0 in np.arange(0.2, 15, 0.84):
    near = 0.35 if t0 < 3.2 else (0.15 if t0 < 4.4 else (0.6 if t0 < 5.8 else (1.0 if t0 < 12.2 else 0.6 - 0.4 * (t0 - 12.2) / 3.3)))
    add(out, lp(noise(0.25, 0.04, 9), 40), t0, 1.3 * near)
# roar as it rears up
n = int(1.4 * SR); x = np.arange(n) / SR; f0 = 90 + 40 * np.sin(x * 3) ; growl = (2 * ((np.cumsum(f0) / SR) % 1) - 1) * (1 + 0.5 * np.sin(2 * np.pi * 28 * x)) * np.minimum(1, x / 0.15) * np.exp(-x * 1.2)
add(out, lp(growl, 6), 7.25, 0.4)
# fire breath: roaring filtered noise
n = int((11.9 - 9.4) * SR + 0.6 * SR); x = np.arange(n) / SR; fire = lp(r.normal(0, 1, n), 8) * np.minimum(1, x / 0.08) * np.where(x < 2.5, 1, np.exp(-(x - 2.5) * 6)) * (1 + 0.3 * np.sin(x * 37))
add(out, fire, 9.4, 0.9)
# shield clang + sizzle where it hits
clang = sum(np.sin(2 * np.pi * f * np.arange(int(1.5 * SR)) / SR) * env(int(1.5 * SR), 0.001, d) for f, d in ((523, 3), (1187, 4), (1790, 5), (2730, 7))) / 4
add(out, clang, 9.62, 0.7)
add(out, np.concatenate([[0], np.diff(noise(2.2, 0.05, 0.6))]) * 1.5, 9.65, 0.25)
# sword ring as the knight raises it
add(out, sine(1975, 1.4, 0.002, 2.5), 13.3, 0.18); add(out, sine(2960, 1.0, 0.002, 3.5), 13.3, 0.09)
out[:int(0.6 * SR)] *= np.linspace(0, 1, int(0.6 * SR)); out[-int(0.7 * SR):] *= np.linspace(1, 0, int(0.7 * SR))
out = out / (np.abs(out).max() + 1e-6) * 0.95
with wave.open('audio.wav', 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((out * 32767).astype(np.int16).tobytes())
