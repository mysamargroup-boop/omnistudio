"""Analysis pass: exact cut points in the RAW clips + song structure (energy, beats, lyric timing)."""
import sys, json, glob, os
import cv2, numpy as np, librosa

ROOT = r"D:\Plan\Samar_Studio_Instagram_Project\video_pipeline"
WORK = os.path.join(ROOT, r"generated_videos\wedding_reels\bridal_saree_reel\work")
out = {}

# --- cuts via frame difference ---
for p in sorted(glob.glob(os.path.join(ROOT, "RAW", "*.mp4"))):
    cap = cv2.VideoCapture(p); prev = None; d = []
    while True:
        ok, f = cap.read()
        if not ok: break
        g = cv2.resize(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), (90, 160)).astype(np.float32)
        d.append(0 if prev is None else float(np.abs(g - prev).mean())); prev = g
    d = np.array(d); med = np.median(d)
    cuts = [i for i in range(1, len(d)) if d[i] > 12 and d[i] > 5 * med]
    print(os.path.basename(p), "frames", len(d), "median diff %.2f" % med)
    print("  cuts(frame:time:diff):", [(i, round(i / 24, 3), round(d[i], 1)) for i in cuts])
    # motion profile per half second
    print("  motion/0.5s:", [round(float(d[i:i + 12].mean()), 1) for i in range(0, len(d), 12)])
    out[os.path.basename(p)] = cuts

# --- song ---
y, sr = librosa.load(os.path.join(WORK, "song_apna_bana_le.wav"), sr=22050, mono=True)
tempo, beats = librosa.beat.beat_track(y=y, sr=sr)
bt = librosa.frames_to_time(beats, sr=sr)
print("tempo", tempo, "nbeats", len(bt))
rms = librosa.feature.rms(y=y, frame_length=4096, hop_length=2048)[0]
t = librosa.frames_to_time(np.arange(len(rms)), sr=sr, hop_length=2048)
# 2-second energy table
print("energy per 2s (dB):")
row = []
for s in range(0, int(t[-1]), 2):
    m = rms[(t >= s) & (t < s + 2)].mean()
    row.append("%d:%.0f" % (s, 20 * np.log10(m + 1e-6)))
print(" ".join(row))
json.dump({"beats": bt.tolist(), "tempo": float(np.atleast_1d(tempo)[0])}, open(os.path.join(WORK, "beats.json"), "w"))

if "--lyrics" in sys.argv:
    from faster_whisper import WhisperModel
    m = WhisperModel("small", device="cpu", compute_type="int8")
    segs, _ = m.transcribe(os.path.join(WORK, "song_apna_bana_le.wav"), language="hi", vad_filter=False)
    for s in segs:
        if s.start > 150: break
        print("%.1f-%.1f %s" % (s.start, s.end, s.text))
