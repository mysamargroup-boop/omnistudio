"""Lower a shot's speed when its source range (body + transition tail) would run past the next cut in the clip.

Usage: python fit_speeds.py timeline.json cuts.json   (cuts.json: {"src": [cut seconds..., clip end]})
"""
import json, sys

tl_path, cuts_path = sys.argv[1], sys.argv[2]
T = json.load(open(tl_path, encoding="utf-8"))
cuts = json.load(open(cuts_path, encoding="utf-8"))
B = T["beat"] * 24; acc = 0; nacc = 0; changed = 0
for i, s in enumerate(T["shots"]):
    acc += s["beats"]; nb = int(round(acc * B)) - nacc; nacc += nb
    span = (nb + s.get("tail", 0) + 2) / 24
    nxt = min(c for c in cuts[s["src"]] if c > s["in"])
    if s.get("ramp"):   # speed ramp: source used = sum of per-frame speeds
        import numpy as _np
        sp = [k for k in s["ramp"]]; used = (nb + s.get("tail", 0) + 3) / 24 * max(v for _, v in sp)
        print("  %d %s ramp in=%.2f worst-case end=%.3f next cut=%.2f%s" % (i, s["src"], s["in"], s["in"] + used, nxt, "  !! CROSSES CUT" if s["in"] + used > nxt else ""))
        continue
    if s["in"] + span * s["speed"] > nxt - 0.03:
        new = round((nxt - 0.03 - s["in"]) / span - 0.002, 3)
        print("shot %d %s: speed %.3f -> %.3f (cut at %.2f)" % (i, s["src"], s["speed"], new, nxt))
        s["speed"] = new; changed += 1
    print("  %d %s in=%.2f end=%.3f next cut=%.2f" % (i, s["src"], s["in"], s["in"] + span * s["speed"], nxt))
json.dump(T, open(tl_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("changed", changed)
