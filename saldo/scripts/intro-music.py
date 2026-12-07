# Bakgrundsmusik till introfilmen, syntetiserad med numpy (inga upphovsrätter).
# Glad poppig känsla: 112 bpm, D-dur (D–A–Bm–G), pluckat bas, arpeggio och mjukt trumkomp.
# Trummorna kommer in efter öppningen och tystnar när logotypen landar; då ringer ett ackord ut.
# Användning: python3 intro-music.py ut.wav [längd i s] [tid för logotypens klockslag i s]
import sys, wave, numpy as np
sr = 44100
T = float(sys.argv[2]) if len(sys.argv) > 2 else 73.5
HIT = float(sys.argv[3]) if len(sys.argv) > 3 else T - 5
N = int(sr * T); rng = np.random.default_rng(11)
L = np.zeros(N); R = np.zeros(N)
mid = lambda m: 440 * 2 ** ((m - 69) / 12)
bpm = 112; beat = 60 / bpm; bar = 4 * beat
prog = [[50, 57, 62, 66, 69], [45, 57, 61, 64, 69], [47, 54, 59, 62, 66], [43, 55, 59, 62, 67]]  # D, A, Bm, G

def add(start, sig, pan=0.0, gain=1.0):
    a = int(start * sr)
    if a >= N or a + len(sig) <= 0: return
    s = sig[: N - a] * gain
    L[a:a + len(s)] += s * np.sqrt((1 - pan) / 2); R[a:a + len(s)] += s * np.sqrt((1 + pan) / 2)

def tt(dur): return np.arange(int(dur * sr)) / sr

def pluck(f, dur, bright=6, decay=5.0):
    t = tt(dur)
    s = sum(np.sin(2 * np.pi * f * n * t) / n * np.exp(-t * decay * (1 + n / bright)) for n in range(1, 9))
    return s * np.minimum(1, t / 0.003)

def pad(f, dur):
    t = tt(dur)
    s = sum(np.sin(2 * np.pi * f * n * t + n) / n ** 1.8 for n in range(1, 5))
    return s * np.minimum(1, t / 0.4) * np.clip((dur - t) / 0.6, 0, 1)

def kick():
    t = tt(0.35); f = 50 + 90 * np.exp(-t * 30)
    return np.sin(2 * np.pi * np.cumsum(f) / sr) * np.exp(-t * 9)

def noise(dur): return rng.standard_normal(int(dur * sr))

def hat(dur=0.06):
    n = noise(dur); n = np.diff(np.diff(n, prepend=0), prepend=0)
    return n * np.exp(-tt(dur) * 70) / 4

def clap():
    n = noise(0.18); n = np.diff(n, prepend=0)
    t = tt(0.18); e = np.exp(-t * 22) + 0.6 * np.exp(-np.abs(t - 0.012) * 400)
    return n * e / 2.5

DRUMS_IN = 5.5   # efter öppningen
bars = int(np.ceil(T / bar))
for b in range(bars):
    st = b * bar
    if st >= T: break
    end_part = st >= HIT - 0.01
    c = prog[0] if end_part else prog[b % 4]
    # pad (lugn i botten), kortare innan klockslaget
    plen = min(bar + 0.6, HIT - st + 0.3) if st < HIT else 0
    if plen > 0:
        for m in c[1:]:
            add(st, pad(mid(m), plen), rng.uniform(-0.5, 0.5), 0.025)
    if st >= HIT: continue
    drums = st >= DRUMS_IN - 0.01
    for k in range(8):  # åttondelar
        x = st + k * beat / 2
        if x >= HIT - 0.02: break
        # bas: grundton, oktav på upptakten
        bm = c[0] - 12 + (12 if k % 2 else 0)
        add(x, pluck(mid(bm), 0.4, bright=3, decay=7), 0, 0.17 if drums else 0.09)
        # arpeggio i sextondelar
        for h in range(2):
            y = x + h * beat / 4
            if y >= HIT - 0.02: break
            notes = [m + 12 for m in c[1:]]
            m = notes[[0, 2, 1, 3, 2, 1, 3, 0][(2 * k + h) % 8] % len(notes)]
            add(y, pluck(mid(m), 0.35, bright=4, decay=9), 0.45 if (2 * k + h) % 2 else -0.45, 0.035 * (0.75 + 0.25 * rng.random()))
        if drums:
            if k % 2 == 0: add(x, kick(), 0, 0.42)
            if k in (2, 6): add(x, clap(), 0.1, 0.16)
            add(x, hat(), 0.3, 0.09 if k % 2 else 0.045)
            if k % 2: add(x + beat / 4, hat(0.04), 0.35, 0.03)
# uppbyggnad (brus som stiger) in i trummorna och in i logotypen
for at_, ln in ((DRUMS_IN - 1.6, 1.6), (HIT - 1.8, 1.8)):
    t = tt(ln); n = noise(ln); n = np.diff(n, prepend=0)
    add(at_, n * (t / ln) ** 2.5 / 6, 0, 1.0)
# klockslag när logotypen landar: ljust D-dur-ackord och djup bas
for j, m in enumerate([62, 66, 69, 74, 78, 81]):
    f = mid(m); t = tt(6)
    s = (np.sin(2 * np.pi * f * t) + 0.4 * np.sin(4 * np.pi * f * t) * np.exp(-t * 3)) * np.exp(-t * 0.9) * np.minimum(1, t / 0.003)
    add(HIT + j * 0.03, s, (j - 2.5) / 4, 0.06)
add(HIT, kick(), 0, 0.5)
t = tt(4); add(HIT, np.sin(2 * np.pi * mid(38) * t) * np.exp(-t * 1.0) * np.minimum(1, t / 0.01), 0, 0.22)
# rymd
def verb(x):
    y = x.copy()
    for dl, g in ((0.089, 0.22), (0.143, 0.17), (0.217, 0.12), (0.311, 0.08)):
        n = int(dl * sr); y[n:] += g * x[:-n]
    return y
L2 = verb(L); R2 = verb(R)
fade = np.ones(N); fi = int(0.8 * sr); fo = int(2.5 * sr)
fade[:fi] = np.linspace(0, 1, fi) ** 2; fade[-fo:] = np.linspace(1, 0, fo) ** 1.5
out = np.stack([L2 * fade, R2 * fade], 1); out /= np.abs(out).max() * 1.12
w = wave.open(sys.argv[1], 'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(sr)
w.writeframes((out * 32767).astype(np.int16).tobytes()); w.close()
