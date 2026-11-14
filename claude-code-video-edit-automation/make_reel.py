#!/usr/bin/env python3
"""
Samar Studio - "Saree or Lehenga?" cinematic reel (1080x1920 @ 24fps)

Follows skills/edit-and-grade/cinematic-video-editor + playbooks/capcut_wedding_editing_playbook:
  macro hook -> saturation emergence + bloom on the drop -> beat-synced cuts -> 8-frame dip to black
  -> optical-flow slow motion -> keyframed camera moves (ease curves) -> natural grade, highlight knee,
  film grain -> lower-third black gradient -> music mastered to -14 LUFS.

Usage:
  python make_reel.py            full render
  python make_reel.py --stills   write one graded still per shot (fast look check)
"""
import os, sys, json, subprocess
import cv2, numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = r"D:\YT Explain\video_pipeline"
HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, "work")
RAW = os.path.join(ROOT, "RAW")
FONTS = os.path.join(ROOT, "claude-video-effects", "fonts")
SONG = os.path.join(WORK, "song_apna_bana_le.wav")
OUT = os.path.join(HERE, "Samar_Saree_or_Lehenga_Reel_1080p.mp4")

W, H, FPS = 1080, 1920, 24
BRIDE = os.path.join(RAW, "1054343306_1794255970493467.mp4")   # red lehenga, forest
SAREE_A = os.path.join(RAW, "335371828_1794255946952503.mp4")  # pink saree, standing
SAREE_B = os.path.join(RAW, "531208280_1794255839116059.mp4")  # pink saree, seated

# Bottom-right sparkle mark sits at y>=1690 in the source. Every camera window is kept above this line,
# so the mark is never inside the frame (the gradient is the second layer of cover).
WM_SAFE_Y = 1686

TL = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--timeline=')), 'timeline.json')
CFG = json.load(open(os.path.join(HERE, TL)))
OUT = os.path.join(HERE, CFG.get('out', os.path.basename(OUT)))
SHOT_TAG = os.path.splitext(TL)[0]
USE_TEXT = CFG.get('text', True)
BEAT = CFG["beat"]            # seconds per beat
SONG_START = CFG["song_start"]  # song time at reel t=0


def run(cmd):
    r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr[-1500:])


# ---------------------------------------------------------------- shots
def ramp_speeds(ramp, n):
    """ramp: [[progress, speed], ...] -> per-output-frame speed, smoothstep between keys."""
    ks = sorted(ramp); out = []
    for k in range(n):
        p = k / max(1, n - 1)
        if p <= ks[0][0]: out.append(ks[0][1]); continue
        if p >= ks[-1][0]: out.append(ks[-1][1]); continue
        for (p0, v0), (p1, v1) in zip(ks, ks[1:]):
            if p0 <= p <= p1:
                q = (p - p0) / max(1e-6, p1 - p0); q = q * q * (3 - 2 * q); out.append(v0 + (v1 - v0) * q); break
    return np.array(out, np.float64)


def prep_ramp(s, out, n_out, key, tag):
    """Speed ramp: build a dense (interpolated) stream once, then pick frames along the ramp.
    Fast stretches average the skipped frames for natural motion blur."""
    spd = ramp_speeds(s["ramp"], n_out)
    smin = max(0.15, float(spd.min()))
    dense_fps = FPS if smin >= 0.999 else min(FPS / smin, 160.0)
    src_t = np.concatenate([[0.0], np.cumsum(spd[:-1]) / FPS])
    src_dur = src_t[-1] + 3.0 / FPS * float(spd.max())
    dense = out + ".dense.mp4"
    vf = []
    if dense_fps > FPS + 0.5:
        vf.append("minterpolate=fps=%.4f:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1" % dense_fps)
    vf.append("scale=%d:%d:flags=lanczos" % (W, H))
    run(["ffmpeg", "-y", "-v", "error", "-ss", "%.4f" % s["in"], "-t", "%.4f" % src_dur, "-i", SRC(s["src"]),
         "-vf", ",".join(vf), "-an", "-c:v", "libx264", "-preset", "fast", "-crf", "12", "-pix_fmt", "yuv420p", dense])
    idx = np.round(src_t * dense_fps).astype(int)
    cap = cv2.VideoCapture(dense)
    pipe = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", "%dx%d" % (W, H),
                             "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "fast", "-crf", "10",
                             "-pix_fmt", "yuv420p", out], stdin=subprocess.PIPE)
    cur, frame, last = -1, None, None
    for k in range(n_out):
        buf = []
        while cur < idx[k]:
            ok, fr = cap.read()
            if not ok: break
            cur += 1; frame = fr
            if idx[k] - cur < 6: buf.append(fr)
        if frame is None: break
        o = np.mean(np.stack(buf), axis=0).astype(np.uint8) if (spd[k] > 1.3 and len(buf) > 1) else frame
        pipe.stdin.write(o.tobytes()); last = o
    for _ in range(k + 1, n_out):
        pipe.stdin.write(last.tobytes())
    cap.release(); pipe.stdin.close(); pipe.wait()
    try: os.remove(dense)
    except OSError: pass
    open(tag, "w").write(key)
    return out, n_out


def prep_shot(i, s, n_body):
    """Cut the source range and apply slow motion (motion-compensated interpolation)."""
    out = os.path.join(WORK, "%s_shot_%02d.mp4" % (SHOT_TAG, i))
    n_out = n_body + s.get("tail", 0)
    speed = s.get("speed", 1.0)
    src_dur = (n_out + 2) / FPS * speed
    key = "%s|%.3f|%.3f|%d" % (s["src"], s["in"], speed, n_out)
    if s.get("ramp"): key += "|ramp" + json.dumps(s["ramp"])
    tag = out + ".key"
    if os.path.exists(out) and os.path.exists(tag) and open(tag).read() == key:
        return out, n_out
    if s.get("ramp"):
        return prep_ramp(s, out, n_out, key, tag)
    vf = []
    if speed < 0.999:
        vf.append("minterpolate=fps=%.4f:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1" % (FPS / speed))
        vf.append("setpts=PTS/%.5f" % speed)
    elif speed > 1.001:
        vf.append("setpts=PTS/%.5f" % speed)
    vf.append("scale=%d:%d:flags=lanczos" % (W, H))
    vf.append("fps=%d" % FPS)
    run(["ffmpeg", "-y", "-v", "error", "-ss", "%.4f" % s["in"], "-t", "%.4f" % src_dur,
         "-i", SRC(s["src"]),
         "-vf", ",".join(vf), "-an", "-c:v", "libx264", "-preset", "fast", "-crf", "10",
         "-pix_fmt", "yuv420p", out])
    open(tag, "w").write(key)
    return out, n_out


def read_frames(path, n):
    cap = cv2.VideoCapture(path); fr = []
    while len(fr) < n:
        ok, f = cap.read()
        if not ok: break
        fr.append(f)
    cap.release()
    while len(fr) < n: fr.append(fr[-1])
    return fr


# ---------------------------------------------------------------- camera
def ease(p, kind):
    p = min(max(p, 0.0), 1.0)
    if kind == "out": return 1 - (1 - p) ** 3
    if kind == "inout": return p * p * (3 - 2 * p)
    if kind == "expo": return 1 - 2 ** (-8 * p)
    return p


def camera(frame, p, m, extra=1.0):
    """Sub-pixel keyframed window. m: z0,z1,ax0,ax1,ay,ease. Window never crosses WM_SAFE_Y."""
    e = ease(p, m.get("ease", "inout"))
    z = (m["z0"] + (m["z1"] - m["z0"]) * e) * extra
    ax = m.get("ax0", 0.5) + (m.get("ax1", m.get("ax0", 0.5)) - m.get("ax0", 0.5)) * e
    ay = m.get("ay0", 0.3) + (m.get("ay1", m.get("ay0", 0.3)) - m.get("ay0", 0.3)) * e
    w, h = W / z, H / z
    x0 = (W - w) * ax
    y0 = min((H - h) * ay, WM_SAFE_Y - h)
    y0 = max(y0, 0.0)
    M = np.float32([[z, 0, -x0 * z], [0, z, -y0 * z]])
    return cv2.warpAffine(frame, M, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)


# ---------------------------------------------------------------- grade
def curve_lut(lift=0.0, gain=1.0, gamma=1.0, contrast=0.0, knee=0.86):
    x = np.linspace(0, 1, 256)
    y = np.clip(x * gain, 0, 1.2) ** (1 / gamma)
    y = y + contrast * (y - 0.5) * (1 - (2 * y - 1) ** 2) * 2.0 * 0.5      # soft S around mid grey
    y = lift + y * (1 - lift)
    hi = y > knee                                                          # highlight roll-off (no clipping)
    y[hi] = knee + (1 - knee) * np.tanh((y[hi] - knee) / (1 - knee)) * 0.96
    return np.clip(y, 0, 1)


def make_grade(g):
    base = curve_lut(g.get("lift", 0.012), g.get("gain", 1.0), g.get("gamma", 1.0), g.get("contrast", 0.22))
    x = np.linspace(0, 1, 256)
    sh, hl = (1 - x) ** 2, x ** 2
    luts = []
    for ch, name in enumerate("bgr"):
        y = base * g.get(name + "_gain", 1.0) + sh * g.get(name + "_sh", 0.0) + hl * g.get(name + "_hl", 0.0)
        luts.append(np.clip(y * 255 + 0.5, 0, 255).astype(np.uint8))
    return np.dstack(luts).reshape(256, 1, 3), g.get("sat", 1.0)


GRADES = {
    # forest bridal: tame the yellow-green cast, keep red rich and skin warm
    "bride": dict(contrast=0.24, gamma=1.02, r_gain=1.00, g_gain=0.972, b_gain=1.035,
                  b_sh=0.012, r_hl=0.012, sat=1.04),
    # warm tungsten interior: cool toward daylight ivory, protect skin
    # soft daylight lilac bridal: gentle contrast, clean whites, slightly richer lavender
    "lilac": dict(contrast=0.20, gamma=1.0, r_gain=1.0, g_gain=0.988, b_gain=1.012, b_sh=0.008, r_hl=0.006, sat=1.07),
    # golden-hour garden: keep the warmth, pull the yellow-green cast, richer rose/maroon
    # orange dress, golden-hour garden: rich saffron, warm protected skin, calmer greens
    "kesar": dict(contrast=0.21, gamma=1.02, lift=0.01, r_gain=1.0, g_gain=0.982, b_gain=1.03, b_sh=0.010, r_hl=0.006, sat=1.05),
    "garden": dict(contrast=0.24, gamma=1.02, r_gain=1.0, g_gain=0.972, b_gain=1.04, b_sh=0.012, r_hl=0.010, sat=1.06),
    # warm tungsten interior: cool toward neutral so the saree reads rose, not orange
    "indoor": dict(contrast=0.22, gamma=1.03, r_gain=0.975, g_gain=0.992, b_gain=1.07, b_sh=0.010, r_hl=0.008, sat=1.04),
    # sandstone golden hour, ivory outfit: keep the glow, keep whites clean (not yellow)
    "ivory": dict(contrast=0.20, gamma=1.02, r_gain=0.992, g_gain=0.99, b_gain=1.045, b_sh=0.008, r_hl=0.008, sat=1.03),
    # red bridal in a sandstone haveli: rich but clean reds, warm stone, protected skin
    # pastel dusk beach: soft contrast, clean sky blues, warm protected skin
    "beach": dict(contrast=0.18, gamma=1.03, lift=0.015, r_gain=1.01, g_gain=0.995, b_gain=1.0, r_sh=0.004, b_hl=0.010, sat=1.08),
    "palace": dict(contrast=0.24, gamma=1.01, r_gain=0.99, g_gain=0.985, b_gain=1.03, b_sh=0.010, r_hl=0.006, sat=1.05),
    # low-key interior close-ups: lift the shadows a touch, keep it moody
    "moody": dict(contrast=0.18, gamma=1.07, lift=0.02, r_gain=0.99, g_gain=0.99, b_gain=1.035, b_sh=0.012, sat=1.03),
    "saree": dict(contrast=0.22, gamma=1.03, r_gain=0.972, g_gain=0.992, b_gain=1.075,
                  b_sh=0.010, r_hl=0.008, sat=1.03),
}
GRADES = {k: make_grade(v) for k, v in GRADES.items()}


def grade(frame, name, sat_mul=1.0):
    lut, sat = GRADES[name]
    f = cv2.LUT(frame, lut)
    s = sat * sat_mul
    if abs(s - 1) > 1e-3:
        gray = cv2.cvtColor(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), cv2.COLOR_GRAY2BGR)
        f = cv2.addWeighted(f, s, gray, 1 - s, 0)
    return f


def bloom(frame, amount):
    """Soft highlight halation (screen blend of blurred highlights)."""
    small = cv2.resize(frame, (W // 4, H // 4), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    lum = small.max(axis=2, keepdims=True)
    hl = small * np.clip((lum - 0.62) / 0.38, 0, 1)
    hl = cv2.GaussianBlur(hl, (0, 0), 14)
    hl = cv2.resize(hl, (W, H), interpolation=cv2.INTER_LINEAR) * amount
    f = frame.astype(np.float32) / 255
    return 1 - (1 - f) * (1 - np.clip(hl, 0, 1))        # float 0..1


def whip(frame, amt, shift):
    """Horizontal whip-pan: directional motion blur plus a sideways slide."""
    L = int(amt) | 1
    if L >= 3:
        kern = np.full((1, L), 1.0 / L, np.float32)
        frame = cv2.filter2D(frame, -1, kern, borderType=cv2.BORDER_REFLECT)
    if abs(shift) >= 1:
        frame = cv2.warpAffine(frame, np.float32([[1, 0, shift], [0, 1, 0]]), (W, H), borderMode=cv2.BORDER_REFLECT)
    return frame


_ly = np.linspace(0, 1, H, dtype=np.float32)[:, None]; _lx = np.linspace(0, 1, W, dtype=np.float32)[None, :]
OVMASK = cv2.GaussianBlur(np.clip(1 - ((_lx - 0.5) / 0.44) ** 2 - ((_ly - 0.38) / 0.40) ** 2, 0, 1) ** 0.7, (0, 0), 40)
LEAK = (np.array([110, 185, 255], np.float32)[None, None, :] *
        (0.30 + 0.70 * np.exp(-(((_lx - 0.85) / 0.55) ** 2 + ((_ly - 0.18) / 0.45) ** 2)))[:, :, None] * 0.85)


def zoom_blur(frame, strength):
    """Radial (zoom) motion blur for the push transition."""
    if strength <= 0.002: return frame
    acc = np.zeros_like(frame, dtype=np.float32); n = 7
    for k in range(n):
        z = 1 + strength * k / (n - 1)
        M = cv2.getRotationMatrix2D((W / 2, H * 0.42), 0, z)
        acc += cv2.warpAffine(frame, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    return (acc / n).astype(np.uint8)


# ---------------------------------------------------------------- static layers
yy = np.linspace(0, 1, H, dtype=np.float32)[:, None]
xx = np.linspace(0, 1, W, dtype=np.float32)[None, :]
# lower-third black gradient (playbook 2F): starts 0.70H, quadratic-ish falloff, near-black at the edge
g = np.clip((yy - 0.70) / 0.30, 0, 1) ** 1.5
GRAD = 1.0 - 0.94 * g
# gentle top gradient + lens vignette
TOP = 1.0 - 0.22 * np.clip((0.10 - yy) / 0.10, 0, 1) ** 1.6
r2 = ((xx - 0.5) / 0.75) ** 2 + ((yy - 0.45) / 0.80) ** 2
VIG = 1.0 - 0.20 * np.clip(r2, 0, 1) ** 1.4
MASK = (GRAD * TOP * VIG)[:, :, None].astype(np.float32)

rng = np.random.default_rng(7)
GRAIN = [cv2.GaussianBlur(rng.normal(0, 1, (H, W)).astype(np.float32), (0, 0), 0.7)[:, :, None] * 0.016
         for _ in range(8)]


# ---------------------------------------------------------------- masks
MASK_TR = ("slit", "band", "strips", "diag", "cutout")
PX = np.arange(W, dtype=np.float32)[None, :]
PY = np.arange(H, dtype=np.float32)[:, None]
_rembg = None


def subject_alpha(frame):
    """Soft subject matte (rembg / U-2-Net) of a styled frame -> HxWx1 float."""
    global _rembg
    from rembg import remove, new_session
    if _rembg is None: _rembg = new_session("u2net_human_seg")
    small = cv2.resize(frame, (W // 2, H // 2), interpolation=cv2.INTER_AREA)
    a = remove(cv2.cvtColor(small, cv2.COLOR_BGR2RGB), session=_rembg, only_mask=True)
    a = cv2.GaussianBlur(np.asarray(a, dtype=np.float32) / 255, (0, 0), 2.5)
    return cv2.resize(a, (W, H), interpolation=cv2.INTER_LINEAR)[:, :, None]


def mask_for(tr, p, alpha=None):
    """Incoming-shot mask (1 = incoming), keyframed by p in 0..1 with ease curves."""
    e = ease(p, "inout")
    if tr == "slit":                                   # centre vertical slit opening outward
        half = ease(p, "expo") * (W / 2 + 30)
        m = np.clip((half - np.abs(PX - W / 2)) / 8 + 0.5, 0, 1) * np.ones((H, 1), np.float32)
    elif tr == "band":                                 # horizontal band opening from the eye line
        half = e * (H * 0.60 + 30)
        m = np.clip((half - np.abs(PY - H * 0.40)) / 8 + 0.5, 0, 1) * np.ones((1, W), np.float32)
    elif tr == "strips":                               # 6 staggered vertical strips, alternating direction
        n = 6; m = np.zeros((H, W), np.float32); sw = W / n
        for j in range(n):
            ej = ease(np.clip(p * 1.6 - j / n * 0.6, 0, 1), "inout")
            col = np.clip((ej * (H + 40) - PY) / 14, 0, 1) if j % 2 == 0 else \
                  np.clip((PY - (H - ej * (H + 40))) / 14, 0, 1)
            m[:, int(round(j * sw)):int(round((j + 1) * sw))] = col
    elif tr == "diag":                                 # feathered diagonal panel sweep
        u = PX + (PY - H / 2) * 0.33
        m = np.clip((-380 + e * (W + 760) - u) / 90 + 0.5, 0, 1)
    else:                                              # cutout: wipe passes BEHIND the outgoing subject
        m = np.clip((PX - (W - e * (W + 140))) / 70, 0, 1) * np.ones((H, 1), np.float32)
        if alpha is not None:
            keep = 1 - np.clip((p - 0.62) / 0.38, 0, 1)
            m = m * (1 - alpha[:, :, 0] * keep)
    return m[:, :, None].astype(np.float32)


# ---------------------------------------------------------------- reference DVque0JgeuO: strip reveal + card
def reveal_strips(f, k, fx, bg=None):
    """Intro: the frame arrives as n vertical strips, one per beat, each sliding down out of blur; gaps then close."""
    n = fx.get("n", 4); fpb = BEAT * FPS * fx.get("per", 1.0); gap = fx.get("gap", 6); merge = fx.get("merge_beat", n + 0.6) * BEAT * FPS
    g = gap * (1 - ease((k - merge) / 10, "inout")) if k > merge else gap
    out = bg.copy() if bg is not None else np.zeros_like(f); sw = W / n; blur = None
    for j in range(n):
        p = (k - j * fpb) / fx.get("in_frames", 10)
        if p <= 0: continue
        e = ease(min(p, 1.0), "out")
        x0 = int(round(j * sw + g / 2)); x1 = int(round((j + 1) * sw - g / 2))
        src = f
        if e < 1:
            if blur is None: blur = cv2.GaussianBlur(f, (0, 0), 16)
            src = cv2.addWeighted(f, e, blur, 1 - e, 0)
            sgn = -1 if (fx.get("alt") and j % 2) else 1
            src = np.roll(src, int(-sgn * (1 - e) * 140), axis=0)
        base = out[:, x0:x1].astype(np.float32)
        out[:, x0:x1] = (src[:, x0:x1].astype(np.float32) * e + base * (1 - e)).astype(np.uint8)
    return out


def card_comp(prev, cur, p):
    """Card transition: the next shot rises as a small bordered card out of blur, rests, then grows to full frame."""
    s0 = 0.46
    if p < 0.55:
        q = ease(p / 0.55, "out"); s = s0; cy = H * (1.22 - 0.74 * q); blur = (1 - q) * 12; rim = 1.0
    else:
        q = ease((p - 0.55) / 0.45, "inout"); s = s0 + (1 - s0) * q; cy = H * (0.48 + 0.02 * q); blur = 0; rim = 1 - q
    cw, ch = int(W * s) // 2 * 2, int(H * s) // 2 * 2
    card = cv2.resize(cur, (cw, ch), interpolation=cv2.INTER_AREA)
    if blur > 0.5: card = cv2.GaussianBlur(card, (0, 0), blur)
    out = (prev.astype(np.float32) * (1 - 0.40 * min(p / 0.55, 1.0)))
    x0 = (W - cw) // 2; y0 = int(cy - ch / 2)
    pad = int(26 * rim)                                   # soft drop shadow
    if pad > 2:
        ya, yb = max(0, y0 - pad + 14), min(H, y0 + ch + pad + 14); xa, xb = max(0, x0 - pad), min(W, x0 + cw + pad)
        if yb > ya: out[ya:yb, xa:xb] *= 0.72
    if rim > 0.02:
        b = max(1, int(5 * rim)); cv2.rectangle(card, (0, 0), (cw - 1, ch - 1), (238, 242, 248), b)
    ya, yb = max(0, y0), min(H, y0 + ch); xa, xb = max(0, x0), min(W, x0 + cw)
    if yb > ya and xb > xa:
        out[ya:yb, xa:xb] = card[ya - y0:yb - y0, xa - x0:xb - x0]
    return np.clip(out, 0, 255).astype(np.uint8)


def caption_layer(c):
    """One caption -> premultiplied layer. c: text, font, size, cx (0..1), y, track."""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    fnt = font(c.get("font", SERIF_I), c["size"]); tr = c.get("track", 0)
    widths = [d.textlength(ch, font=fnt) for ch in c["text"]]
    x = W * c.get("cx", 0.5) - (sum(widths) + tr * (len(c["text"]) - 1)) / 2
    asc, desc = fnt.getmetrics()
    for ch, wd in zip(c["text"], widths):
        d.text((x, c["y"] - (asc + desc) / 2), ch, font=fnt, fill=tuple(c.get("color", (250, 244, 232))) + (int(255 * c.get("alpha", 1)),))
        x += wd + tr
    arr = np.asarray(img).astype(np.float32) / 255
    sh = cv2.GaussianBlur(arr[:, :, 3], (0, 0), 9) * 0.5
    return arr[:, :, :3][:, :, ::-1].copy(), arr[:, :, 3:4].copy(), sh[:, :, None]

def text_width(text, fname, size, track=0):
    d = ImageDraw.Draw(Image.new("RGBA", (8, 8))); fnt = font(fname, size)
    return sum(d.textlength(ch, font=fnt) for ch in text) + track * (len(text) - 1)


def lockup_build(c):
    """Editorial footer lockup: gold tracked kicker between two hairlines + large italic line below."""
    y = c.get("y", 1545); ky = y - c.get("gap", 84)
    ks, kt = c.get("ksize", 27), c.get("ktrack", 13); ms = c.get("size", 100)
    KL = caption_layer(dict(text=c["kicker"], font="Montserrat.ttf", size=ks, track=kt, y=ky, color=(228, 199, 146)))
    ML = caption_layer(dict(text=c["main"], font=SERIF_I, size=ms, y=y, color=(252, 247, 238)))
    scrim = np.exp(-(((PX - W / 2) / 560.0) ** 2 + ((PY - (y - 36)) / 165.0) ** 2))[:, :, None].astype(np.float32)
    return dict(c, kind="lockup", KL=KL, ML=ML, ky=ky, scrim=scrim,
                kw=text_width(c["kicker"], "Montserrat.ttf", ks, kt), mw=text_width(c["main"], SERIF_I, ms))


def put_masked(f, layer, op, mask, dy):
    rgb, a, sh = layer
    if abs(dy) >= 0.5:
        s = int(round(dy)); rgb, a, sh = np.roll(rgb, s, axis=0), np.roll(a, s, axis=0), np.roll(sh, s, axis=0)
    mm = mask[:, :, None] if mask.ndim == 2 else mask
    aa, ss = a * mm * op, sh * mm * op
    f = f * (1 - ss)
    return f * (1 - aa) + rgb * aa


def draw_lockup(x, L, t):
    p = t - L["t0"]
    if p < 0 or t > L["t1"]: return x
    out = ease(min(1.0, (L["t1"] - t) / 0.5), "inout")
    x = x * (1 - 0.30 * L["scrim"] * min(1.0, p / 0.4) * out)              # soft vignette behind the words
    rp = ease(min(1.0, max(0.0, (p - 0.05) / 0.8)), "out")                    # hairlines grow outward
    if rp > 0:
        cy = int(L["ky"]); band = np.zeros((9, W), np.float32); half = L["kw"] / 2 + 28; ln = 130 * rp
        cv2.line(band, (int(W / 2 - half - ln), 4), (int(W / 2 - half), 4), (1.0,), 2, cv2.LINE_AA)
        cv2.line(band, (int(W / 2 + half), 4), (int(W / 2 + half + ln), 4), (1.0,), 2, cv2.LINE_AA)
        a = (band * 0.9 * out)[:, :, None]; gold = np.array([146, 199, 228], np.float32) / 255
        x[cy - 4:cy + 5] = x[cy - 4:cy + 5] * (1 - a) + gold * a
    ke = ease(min(1.0, max(0.0, (p - 0.2) / 0.6)), "out")                     # kicker rises in
    x = put_text(x, L["KL"], ke * out, 10 * (1 - ke), force=True)
    me = ease(min(1.0, max(0.0, (p - 0.35) / 1.0)), "out")                    # main line opens from the centre
    if me > 0:
        half = me * (L["mw"] / 2 + 70)
        rm = np.clip((half - np.abs(PX - W / 2)) / 45 + 0.5, 0, 1)
        x = put_masked(x, L["ML"], out * min(1.0, me * 1.6), rm, 18 * (1 - me))
    return x


# ---------------------------------------------------------------- large layered title (text behind the subject)
def big_build(c):
    """c: lines=[{text,size,y,font,track,color,alpha,stroke}], beat0, beat1, behind, st (stagger s), s0/s1 (scale keyframe).
    Each glyph is pre-rendered as a small patch; per frame the glyphs rise out of a line mask with a stagger."""
    glyphs, gi = [], 0
    d0 = ImageDraw.Draw(Image.new("RGBA", (8, 8)))
    for ln in c["lines"]:
        fname = ln.get("font", "Anton-Regular.ttf"); size = ln["size"]; tr = ln.get("track", 0)
        fnt = font(fname, size)
        while sum(d0.textlength(ch, font=fnt) for ch in ln["text"]) + tr * (len(ln["text"]) - 1) > W * ln.get("maxw", 0.9):
            size -= 6; fnt = font(fname, size)
        ws = [d0.textlength(ch, font=fnt) for ch in ln["text"]]
        x = W * ln.get("cx", 0.5) - (sum(ws) + tr * (len(ln["text"]) - 1)) / 2
        asc, desc = fnt.getmetrics(); top = ln["y"] - (asc + desc) / 2
        sw = ln.get("stroke", 0); col = tuple(ln.get("color", (250, 238, 218)))
        for ch, wd in zip(ln["text"], ws):
            if ch.strip():
                pw, ph = int(wd + 2 * sw + 8), int(asc + desc + 2 * sw + 8)
                im = Image.new("RGBA", (pw, ph), (0, 0, 0, 0)); dd = ImageDraw.Draw(im)
                if sw:   # outline only: stroke, then clear the fill
                    dd.text((sw + 4, sw + 4), ch, font=fnt, fill=(0, 0, 0, 0), stroke_width=sw, stroke_fill=col + (255,))
                else:
                    dd.text((4, 4), ch, font=fnt, fill=col + (255,))
                arr = np.asarray(im).astype(np.float32) / 255
                glyphs.append(dict(x=int(round(x - sw - 4)), y=int(round(top - sw - 4)), rgb=arr[:, :, :3][:, :, ::-1].copy(),
                                   a=arr[:, :, 3:4] * ln.get("alpha", 0.94), clip=int(round(top + asc + desc + 6)),
                                   rise=size * 0.95, idx=gi))
                gi += 1
            x += wd + tr
    return dict(c, kind="big", G=glyphs, n=gi)


def draw_big(x, B, t, subj_fn):
    p = t - B["t0"]
    if p < 0 or t > B["t1"]: return x
    out = ease(min(1.0, (B["t1"] - t) / B.get("fout", 0.45)), "inout")
    st, gd = B.get("st", 0.06), B.get("gd", 0.55)
    rgbc = np.zeros((H, W, 3), np.float32); ac = np.zeros((H, W, 1), np.float32)
    for g in B["G"]:
        q = ease(min(1.0, max(0.0, (p - g["idx"] * st) / gd)), "out")
        if q <= 0: continue
        dy = int(round((1 - q) * g["rise"]))
        h, w = g["a"].shape[:2]; y0 = g["y"] + dy; x0 = g["x"]
        y1 = min(y0 + h, g["clip"], H); xa, xb = max(0, x0), min(W, x0 + w)
        if y1 <= max(0, y0) or xb <= xa: continue
        ys = max(0, y0); a = g["a"][ys - y0:y1 - y0, xa - x0:xb - x0] * min(1.0, q * 1.4)
        rgbc[ys:y1, xa:xb] = rgbc[ys:y1, xa:xb] * (1 - a) + g["rgb"][ys - y0:y1 - y0, xa - x0:xb - x0] * a
        ac[ys:y1, xa:xb] = ac[ys:y1, xa:xb] + a * (1 - ac[ys:y1, xa:xb])
    # whole-title keyframe: slow scale (s0 -> s1) about the title centre, drift up on the way out
    dur = max(0.01, B["t1"] - B["t0"]); e = ease(min(1.0, p / dur), "out")
    sc = B.get("s0", 1.10) + (B.get("s1", 1.0) - B.get("s0", 1.10)) * e
    cy = np.mean([g["y"] + g["a"].shape[0] / 2 for g in B["G"]]); lift = -26 * (1 - out)
    M = np.float32([[sc, 0, W / 2 * (1 - sc)], [0, sc, cy * (1 - sc) + lift]])
    rgbc = cv2.warpAffine(rgbc, M, (W, H)); ac = cv2.warpAffine(ac, M, (W, H))[:, :, None]
    op = out * B.get("opacity", 1.0)
    occ = (1 - subj_fn()) if B.get("behind", True) else 1.0       # subject stays in FRONT of the title
    sh = cv2.GaussianBlur(ac[:, :, 0], (0, 0), 14)[:, :, None] * 0.35
    k = ac * op * occ
    x = x * (1 - sh * op * occ)
    return x * (1 - k) + rgbc * k


# ---------------------------------------------------------------- text
def font(name, size):
    f = ImageFont.truetype(os.path.join(FONTS, name), size)
    if name == SANS:
        try: f.set_variation_by_axes([600])
        except Exception: pass
    return f


def text_layer(lines):
    """lines: [(text, fontfile, size, y_center, tracking_px, alpha)] -> premultiplied RGBA float layer."""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    for text, fn, size, yc, track, a in lines:
        f = font(fn, size)
        widths = [d.textlength(c, font=f) for c in text]
        total = sum(widths) + track * (len(text) - 1)
        x = (W - total) / 2
        asc, desc = f.getmetrics()
        for c, wd in zip(text, widths):
            d.text((x, yc - (asc + desc) / 2), c, font=f, fill=(250, 244, 232, int(255 * a)))
            x += wd + track
    arr = np.asarray(img).astype(np.float32) / 255
    shadow = cv2.GaussianBlur(arr[:, :, 3], (0, 0), 9) * 0.55
    return arr[:, :, :3][:, :, ::-1].copy(), arr[:, :, 3:4].copy(), shadow[:, :, None]


def put_text(f, layer, op, dy=0.0, force=False):
    """f float 0..1 BGR. Fade + tiny vertical settle; soft shadow keeps it legible on bright frames."""
    if op <= 0.003 or not (USE_TEXT or force): return f
    rgb, a, sh = layer
    if abs(dy) > 0.01:
        M = np.float32([[1, 0, 0], [0, 1, dy]])
        rgb = cv2.warpAffine(rgb, M, (W, H)); a = cv2.warpAffine(a, M, (W, H))[:, :, None]
        sh = cv2.warpAffine(sh, M, (W, H))[:, :, None]
    f = f * (1 - sh * op)
    return f * (1 - a * op) + rgb * (a * op)


SERIF_I = "PlayfairDisplay-Italic.ttf"
SANS = "Montserrat.ttf"
T_HOOK = text_layer([("Saree", SERIF_I, 118, 1010, 0, 1), ("or", SERIF_I, 58, 1108, 0, 0.9),
                     ("Lehenga?", SERIF_I, 118, 1208, 0, 1)])
T_CH1 = text_layer([("LOOK 01", SANS, 32, 1662, 10, 0.95), ("The Saree", SERIF_I, 64, 1730, 0, 1)])
T_CH2 = text_layer([("LOOK 02", SANS, 32, 1662, 10, 0.95), ("The Lehenga", SERIF_I, 64, 1730, 0, 1)])
T_END = text_layer([("Which one is you?", SERIF_I, 76, 1650, 0, 1),
                    ("COMMENT  1  OR  2", SANS, 36, 1742, 8, 1)])


def fade_env(t, t0, t1, fin=0.35, fout=0.35):
    if t < t0 or t > t1: return 0.0
    return min(ease((t - t0) / fin, "inout"), ease((t1 - t) / fout, "inout"), 1.0)


# ---------------------------------------------------------------- main
def SRC(name):
    builtin = {"bride": BRIDE, "sareeA": SAREE_A, "sareeB": SAREE_B}
    return CFG.get("sources", {}).get(name) or builtin[name]


if CFG.get("song"): SONG = CFG["song"]
if CFG.get("work"): WORK = CFG["work"]


# ---------------------------------------------------------------- behind-subject strip montage
def flash_clip(item, n, grade_name):
    """n consecutive B&W frames of another pose, framed above the watermark line."""
    cap = cv2.VideoCapture(SRC(item["src"])); cap.set(cv2.CAP_PROP_POS_MSEC, item["t"] * 1000); out = []
    cam = {"z0": item.get("z", 1.2), "z1": item.get("z", 1.2) + 0.03, "ax0": item.get("ax", 0.5), "ay0": item.get("ay", 0.15)}
    for k in range(n):
        ok, fr = cap.read()
        if not ok: break
        fr = cv2.resize(fr, (W, H), interpolation=cv2.INTER_CUBIC)
        g = grade(camera(fr, k / max(1, n - 1), cam), grade_name, 0.0).astype(np.float32)
        out.append(np.clip((g - 127) * 1.18 + 127, 0, 255))
    cap.release()
    return out


def strip_mask(fx, k, n):
    """Keyframed strip: opens (expo), breathes, closes. Returns HxWx1 float."""
    o, c = fx.get("open", 8), fx.get("close", 6)
    amt = ease(k / o, "expo") if k < o else (ease((n - 1 - k) / c, "inout") if k > n - 1 - c else 1.0)
    hw = W * fx.get("hw", 0.2) * amt * (1 + 0.04 * np.sin(k / 9.0))
    cx = W * (fx.get("cx", 0.5) + fx.get("drift", 0.0) * (k / max(1, n - 1) - 0.5))
    # rotation keyframe: the strip turns about its centre from rot0 to rot1 degrees (0 = vertical)
    p = k / max(1, n - 1)
    ang = np.radians(fx.get("rot0", 0.0) + (fx.get("rot1", fx.get("rot0", 0.0)) - fx.get("rot0", 0.0)) * ease(p, "inout"))
    ang = ang + np.arctan(fx.get("tilt", 0.0))
    dist = (PX - cx) * np.cos(ang) + (PY - H * fx.get("cy", 0.42)) * np.sin(ang)
    m = np.zeros((H, W), np.float32)
    for off in fx.get("offsets", [0.0]):                 # several parallel strips rotate together
        m = np.maximum(m, np.clip((hw - np.abs(dist - off * W)) / 3 + 0.5, 0, 1))
    return m[:, :, None].astype(np.float32)


def main():
    stills = "--stills" in sys.argv
    shots = CFG["shots"]
    clips, t0s, n_acc, b_acc = [], [], 0, 0
    for i, s in enumerate(shots):
        b_acc += s["beats"]                      # cumulative rounding keeps every cut on the beat grid
        path, n = prep_shot(i, s, int(round(b_acc * BEAT * FPS)) - n_acc)
        clips.append((path, n)); t0s.append(n_acc); n_acc += n - s.get("tail", 0)
        print("shot %02d %-7s in=%5.2f speed=%.2f frames=%d start=%.2fs" %
              (i, s["src"], s["in"], s.get("speed", 1), n, t0s[-1] / FPS), flush=True)
    OV = {}
    for i, s in enumerate(shots):
        fx = s.get("fx") or {}
        if fx.get("type") == "overlay":
            n_b = clips[i][1] - s.get("tail", 0)
            p, n = prep_shot(100 + i, {"src": fx["src"], "in": fx["in"], "speed": fx.get("speed", 1.0)}, n_b)
            OV[i] = read_frames(p, n)
    total = n_acc
    drop_f = t0s[CFG["drop_shot"]]
    ch2_f = t0s[CFG["act2_shot"]] if CFG["act2_shot"] >= 0 else -10 ** 6
    print("total %.2fs  drop at %.2fs  act2 at %.2fs" % (total / FPS, drop_f / FPS, ch2_f / FPS), flush=True)

    if stills:
        os.makedirs(os.path.join(WORK, "stills"), exist_ok=True)
        for i, s in enumerate(shots):
            fr = read_frames(clips[i][0], clips[i][1])
            k = len(fr) // 2
            f = camera(fr[k], 0.5, s["cam"])
            f = np.clip(bloom(grade(f, s["grade"]), 0.16) * MASK, 0, 1)
            cv2.imwrite(os.path.join(WORK, "stills", "s%02d.jpg" % i),
                        cv2.resize((f * 255).astype(np.uint8), (540, 960)))
        return

    silent = os.path.join(WORK, SHOT_TAG + "_picture.mp4")
    pipe = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "bgr24",
                             "-s", "%dx%d" % (W, H), "-r", str(FPS), "-i", "-", "-c:v", "libx264",
                             "-preset", "slow", "-crf", "17", "-maxrate", "14M", "-bufsize", "28M", "-pix_fmt", "yuv420p", silent],
                            stdin=subprocess.PIPE)

    def styled(i, k):
        """Shot i, local frame k -> camera + grade (uint8)."""
        s = shots[i]; n = clips[i][1]
        fr = cache[i][min(max(k, 0), n - 1)]
        p = k / max(1, n - 1)
        gf = t0s[i] + k
        extra, sat = 1.0, 1.0
        tr = s.get("tr", "cut")
        if tr == "push" and k < 7:                       # incoming settle of the zoom-push
            extra = 1 + 0.10 * (1 - ease(k / 7, "expo"))
        nxt = shots[i + 1] if i + 1 < len(shots) else None
        body = n - s.get("tail", 0)
        if nxt and nxt.get("tr") == "push" and k >= body - 5:   # outgoing accelerate
            extra = 1 + 0.07 * ((k - (body - 5)) / 5) ** 2
        if tr == "punch" and k < 6:                      # impact zoom on the beat
            extra = 1 + 0.13 * (1 - ease(k / 6, "expo"))
        if not CFG.get("hook_desat", True):
            pass
        elif gf < drop_f:                                  # hook: muted, emerging into colour
            sat = 0.22 + 0.30 * ease(gf / max(1, drop_f), "in2")
        elif gf < drop_f + 20:
            sat = 0.52 + 0.48 * ease((gf - drop_f) / 20, "out")
        bwk = s.get("bw_beats", 0) * BEAT * FPS
        if bwk > 0:                                      # reference: hold B&W, pop to colour on the beat
            sat = 0.0 if k < bwk else min(1.0, (k - bwk + 1) / 3.0)
        f = camera(fr, p, s["cam"], extra)
        f = grade(f, s["grade"], sat)
        if bwk > 0 and k < bwk:
            f = cv2.convertScaleAbs(f, alpha=1.12, beta=-12)   # punchier mono
        if tr == "push" and k < 6:
            f = zoom_blur(f, 0.09 * (1 - k / 6) ** 1.5)
        if nxt and nxt.get("tr") == "push" and k >= body - 4:
            f = zoom_blur(f, 0.07 * ((k - (body - 4)) / 4) ** 1.5)
        if tr == "punch" and k < 6:                      # decaying shake
            q = 1 - k / 6
            f = cv2.warpAffine(f, np.float32([[1, 0, 16 * q * np.sin(k * 2.7)], [0, 1, 11 * q * np.cos(k * 3.1)]]), (W, H),
                               borderMode=cv2.BORDER_REFLECT)
            f = zoom_blur(f, 0.05 * q ** 1.5)
        if tr == "whip" and k < 5:
            q = 1 - k / 5; f = whip(f, 170 * q ** 1.3, -110 * q ** 2)
        if nxt and nxt.get("tr") == "whip" and k >= body - 4:
            q = (k - (body - 4) + 1) / 4; f = whip(f, 170 * q ** 1.3, 110 * q ** 2)
        return f

    cache, styled_prev = {}, []
    CAPS = [(lockup_build(dict(c, t0=c['beat0'] * BEAT, t1=c['beat1'] * BEAT)) if c.get('kind') == 'lockup' else
             big_build(dict(c, t0=c['beat0'] * BEAT, t1=c['beat1'] * BEAT)) if c.get('kind') == 'big' else
             dict(c, layer=caption_layer(c), t0=c['beat0'] * BEAT, t1=c['beat1'] * BEAT)) for c in CFG.get('captions', [])]
    prev_freeze, prev_bg = None, None
    fx_state = {'alpha': None, 'clips': [], 'idx': -1}
    POP_STATE = {"a": None}
    for i, s in enumerate(shots):
        cache[i] = read_frames(*clips[i])
        n = clips[i][1]; body = n - s.get("tail", 0)
        for k in range(body):
            gf = t0s[i] + k; t = gf / FPS
            f = styled(i, k)
            # glow dissolve from the previous shot's tail frames
            if s.get("tr") == "dissolve" and i > 0 and k < shots[i - 1].get("tail", 0):
                tl = shots[i - 1]["tail"]; a = ease((k + 1) / (tl + 1), "inout")
                prev = styled_prev[k] if k < len(styled_prev) else f
                f = cv2.addWeighted(prev, 1 - a, f, a, 0)
            # reference DaksFZhznXz: colour cutout of the previous subject over the new shot, then slides away
            if s.get("tr") == "pop" and i > 0 and prev_freeze is not None:
                n_pop = s.get("pop_frames", 12)
                if k == 0:
                    POP_STATE["a"] = subject_alpha(prev_freeze)
                if k < n_pop:
                    q = ease(k / n_pop, "in2")
                    dx = -q * W * 0.95
                    blur_l = int(3 + 60 * q) | 1
                    cut = cv2.filter2D(prev_freeze, -1, np.full((1, blur_l), 1.0 / blur_l, np.float32)) if q > 0.08 else prev_freeze
                    M = np.float32([[1, 0, dx], [0, 1, 0]])
                    c2 = cv2.warpAffine(cut, M, (W, H)); a2 = cv2.warpAffine(POP_STATE["a"], M, (W, H))[:, :, None]
                    f = np.clip(f.astype(np.float32) * (1 - a2) + c2.astype(np.float32) * a2, 0, 255).astype(np.uint8)
            # mosaic block wipe
            if s.get("tr") == "pixel" and i > 0 and k < len(styled_prev):
                q = (k + 1) / (len(styled_prev) + 1); bs = 60
                gy, gx = H // bs + 1, W // bs + 1
                rnd = np.random.default_rng(i).random((gy, gx))
                show = (rnd < q).astype(np.float32)
                m = cv2.resize(show, (gx * bs, gy * bs), interpolation=cv2.INTER_NEAREST)[:H, :W][:, :, None]
                o = styled_prev[k]
                mos = cv2.resize(cv2.resize(o, (W // 30, H // 30), interpolation=cv2.INTER_AREA), (W, H), interpolation=cv2.INTER_NEAREST)
                o = cv2.addWeighted(o, 1 - q, mos, q, 0)
                f = (o.astype(np.float32) * (1 - m) + f.astype(np.float32) * m).astype(np.uint8)
            # warm light-leak dissolve (reference DVIRr3ZCbgC)
            if s.get("tr") == "leak" and i > 0 and k < len(styled_prev):
                q = (k + 1) / (len(styled_prev) + 1); a = ease(q, "inout")
                mix = styled_prev[k].astype(np.float32) * (1 - a) + f.astype(np.float32) * a
                f = np.clip(mix + LEAK * np.sin(np.pi * q), 0, 255).astype(np.uint8)
            # keyframed mask transitions (slit / band / strips / diagonal / subject cutout)
            if s.get("tr") == "card" and i > 0 and k < len(styled_prev):
                f = card_comp(styled_prev[k], f, (k + 1) / (len(styled_prev) + 1))
            if s.get("tr") in MASK_TR and i > 0 and k < len(styled_prev):
                p = (k + 1) / (len(styled_prev) + 1)
                m = mask_for(s["tr"], p, prev_alpha[k] if prev_alpha else None)
                edge = 4 * m * (1 - m)                               # thin light line on the mask edge
                f = styled_prev[k].astype(np.float32) * (1 - m) + f.astype(np.float32) * m + 70 * edge
                f = np.clip(f, 0, 255).astype(np.uint8)
            fx = s.get("fx")
            if fx and fx.get("type") == "overlay":     # double-exposure cutout slides in (reference)
                d = int(fx.get("delay", 8))
                if k >= d:
                    kk, nn = k - d, body - d
                    o = OV[i][min(kk, len(OV[i]) - 1)]
                    o = grade(camera(o, kk / max(1, nn - 1), fx.get("cam", {"z0": 1.2, "z1": 1.27, "ax0": 0.5, "ay0": 0.2})),
                              fx.get("grade", s["grade"]))
                    am = subject_alpha(o)[:, :, 0] * OVMASK       # cutout x feathered oval (CapCut "Feather")
                    e = ease(min(1.0, kk / fx.get("in_frames", 14)), "out")
                    fo = ease(min(1.0, (nn - 1 - kk) / 8.0), "inout")
                    sc = fx.get("scale", 0.9)
                    dx = W * (fx.get("x0", 0.62) + (fx.get("x1", 0.18) - fx.get("x0", 0.62)) * e)
                    M = np.float32([[sc, 0, dx + W * (1 - sc) / 2], [0, sc, H * (1 - sc) * 0.85]])
                    o2 = cv2.warpAffine(o, M, (W, H)); a2 = cv2.warpAffine(am, M, (W, H))
                    melt = np.clip((H * 0.93 - PY) / (H * 0.28), 0, 1)       # feathered bottom edge
                    aa = (a2 * melt * fx.get("opacity", 0.9) * fo)[:, :, None]
                    f = np.clip(f.astype(np.float32) * (1 - aa) + o2.astype(np.float32) * aa, 0, 255).astype(np.uint8)
            elif fx and fx.get("type") == "reveal":
                if k == 0 and fx.get('over_prev') and prev_freeze is not None:
                    prev_bg = (cv2.GaussianBlur(prev_freeze, (0, 0), 7).astype(np.float32) * 0.42).astype(np.uint8)
                f = reveal_strips(f, k, fx, prev_bg if fx.get('over_prev') else None)
            elif fx:
                k0 = k - fx.get("delay", 0); nfx = body - fx.get("delay", 0)
                if k0 >= 0:
                    if k0 == 0: fx_state.update(alpha=None, clips=[], idx=-1)
                    hold = fx.get("hold", 4); j = k0 // hold
                    if j != fx_state["idx"]:
                        item = CFG["flash_pool"][(fx.get("pool_start", 0) + j) % len(CFG["flash_pool"])]
                        item = dict(item, t=item["t"] + 0.25 * ((fx.get("pool_start", 0) + j) // len(CFG["flash_pool"])))
                        fx_state.update(idx=j, clips=flash_clip(item, hold, s["grade"]))
                    a = subject_alpha(f)
                    if fx_state["alpha"] is not None: a = 0.6 * a + 0.4 * fx_state["alpha"]
                    fx_state["alpha"] = a
                    sm = strip_mask(fx, k0, nfx)
                    edge = 4 * sm * (1 - sm) * (1 - a)
                    m = sm * (1 - a)
                    mont = fx_state["clips"][min(k0 % hold, len(fx_state["clips"]) - 1)]
                    f = np.clip(f.astype(np.float32) * (1 - m) + mont * m + 150 * edge, 0, 255).astype(np.uint8)
            b = 0.16
            if s.get("tr") == "dissolve" and k < 8: b += 0.25 * np.sin(np.pi * (k + 1) / 9)
            if gf >= drop_f and gf < drop_f + 9: b += 0.75 * (1 - (gf - drop_f) / 9) ** 2   # bloom on the drop
            if s.get("tr") == "flash" and k < 6: b += 0.5 * (1 - k / 6) ** 2
            bwk = int(round(s.get("bw_beats", 0) * BEAT * FPS))
            if bwk > 0 and bwk <= k < bwk + 5: b += 0.45 * (1 - (k - bwk) / 5) ** 2
            x = bloom(f, b)
            if gf >= drop_f and gf < drop_f + 6: x = x + 0.16 * (1 - (gf - drop_f) / 6) ** 2
            if s.get("tr") == "flash" and k < 5: x = x + 0.10 * (1 - k / 5) ** 2
            x = x * MASK + GRAIN[gf % 8] * (1.15 - x.mean(axis=2, keepdims=True))
            # 8-frame dip to black into act 2, fade in at head, fade out at tail
            if ch2_f - 4 <= gf < ch2_f: x = x * (1 - (gf - (ch2_f - 4) + 1) / 4) ** 1.8
            if ch2_f <= gf < ch2_f + 4: x = x * ((gf - ch2_f + 1) / 4) ** 1.8
            if gf < 5: x = x * ((gf + 1) / 5) ** 1.5
            if gf > total - 16: x = x * ease((total - gf) / 16, "inout")
            # text
            td = drop_f / FPS; t2 = ch2_f / FPS; te = total / FPS
            op = fade_env(t, 0.25, td - 0.10, 0.45, 0.22); x = put_text(x, T_HOOK, op, 10 * (1 - ease((t - 0.25) / 0.9, "out")))
            op = fade_env(t, td + 0.35, td + 3.0, 0.5, 0.5); x = put_text(x, T_CH1, op, 8 * (1 - ease((t - td - 0.35) / 0.8, "out")))
            op = fade_env(t, t2 + 0.35, t2 + 3.0, 0.5, 0.5); x = put_text(x, T_CH2, op, 8 * (1 - ease((t - t2 - 0.35) / 0.8, "out")))
            op = fade_env(t, te - 3.1, te - 0.35, 0.6, 0.5); x = put_text(x, T_END, op, 8 * (1 - ease((t - te + 3.1) / 0.9, "out")))
            _sj = {}
            def subj_now(_f=f):
                if "a" not in _sj: _sj["a"] = subject_alpha(_f)
                return _sj["a"]
            for c in CAPS:                                   # beat-timed captions
                if c.get('kind') == 'big':
                    x = draw_big(x, c, t, subj_now); continue
                if c.get('kind') == 'lockup':
                    x = draw_lockup(x, c, t); continue
                op = fade_env(t, c["t0"], c["t1"], c.get("fin", 0.4), c.get("fout", 0.4))
                x = put_text(x, c["layer"], op, c.get("rise", 10) * (1 - ease((t - c["t0"]) / 0.8, "out")), force=True)
            pipe.stdin.write((np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8).tobytes())
        # tail frames (already styled) feed the next shot's dissolve
        prev_freeze = styled(i, body - 1)
        styled_prev = [styled(i, body + k) for k in range(s.get("tail", 0))]
        prev_alpha = None
        if i + 1 < len(shots) and shots[i + 1].get("tr") == "cutout":
            prev_alpha = [subject_alpha(fr) for fr in styled_prev]   # outgoing subject stays in front
            global _rembg
            _rembg = None                                            # free the matting model
        del cache[i]
        import gc; gc.collect()
        print("rendered shot %02d" % i, flush=True)
    pipe.stdin.close(); pipe.wait()

    dur = total / FPS
    run(["ffmpeg", "-y", "-v", "error", "-i", silent, "-ss", "%.3f" % SONG_START, "-t", "%.3f" % dur, "-i", SONG,
         "-filter_complex",
         "[1:a]afade=t=in:st=0:d=0.5,afade=t=out:st=%.3f:d=1.6,loudnorm=I=-14:LRA=9:TP=-1.5[a]" % (dur - 1.6),
         "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "320k", "-ar", "48000",
         "-movflags", "+faststart", "-shortest", OUT])
    print("DONE ->", OUT)


_ease = ease
def ease(p, kind="inout"):          # adds "in2" used by the hook saturation ramp
    if kind == "in2":
        p = min(max(p, 0.0), 1.0); return p * p
    return _ease(p, kind)


if __name__ == "__main__":
    main()
