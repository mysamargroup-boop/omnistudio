# Claude se cinematic bridal reel kaise banti hai — step by step

Ye guide batati hai ki raw AI-generated clips se beat-synced Instagram reel (1080x1920, 24fps) kaise banti hai, jisme model aage rehti hai aur uske peeche ek ghoomti hui strip me B&W fast cuts chalte hain. Poora edit Claude Code likhta aur chalata hai; koi manual timeline editing nahi.

## Kya chahiye

| Cheez | Kaam |
|---|---|
| Claude Code (desktop app ya CLI) | analysis, script likhna, render chalana |
| `ffmpeg` + `ffprobe` | cut, slow-motion, audio, final encode |
| Python 3.12 + `opencv-python`, `numpy`, `Pillow`, `librosa`, `scipy` | frame-level edit engine |
| `rembg` | model ka cutout (background removal) |
| `faster-whisper` (optional) | song ke lyrics ki timing |
| `yt-dlp` (optional) | song download |

Engine ek hi file hai: `bridal_saree_reel/make_reel.py`. Har reel ka apna timeline JSON hota hai (`timeline_*.json`).

## Step 1 — Footage analyse karo

Claude se bolo: "is folder ke videos analyse karo". Woh ye karta hai:

1. `ffprobe` se resolution, fps, duration.
2. Har video ki timestamp wali contact sheet (2–3 frame per second) banata hai aur use dekhta hai.
3. Frame-difference se exact cut points nikalta hai, taaki koi shot do alag takes ke beech se na kate.
4. Watermark ki exact position naapta hai (Gemini/Veo sparkle 1080x1920 me lagbhag x=900, y=1740 par hota hai).

## Step 2 — Har shot ka pose label karo

Har source range ko ek naam do ("hair turn", "rose macro", "seated wide"). Rule: **ek pose reel me sirf ek baar main shot banega.** Baaki poses "flash pool" me jaate hain, jo strip ke andar fast cuts ke roop me dikhte hain.

## Step 3 — Song aur beat grid

1. Song ko WAV me badlo.
2. `librosa` se tempo aur beats nikalo; low-pass filter se kick onsets.
3. Energy map (har 2 second ka loudness) se "drop" dhoondho — jahan quiet hisse ke baad beat aata hai.
4. Fast-lyrics wala hissa chahiye to vocal band (300–3400 Hz) me onsets per second gino; sabse ghana hissa wahi hai. `faster-whisper` se confirm kar sakte ho.
5. Reel ka t=0 song me aise rakho ki drop hook ke turant baad aaye.

## Step 4 — Timeline JSON likho

Sab lengths **beats** me hoti hain, seconds me nahi. Isse har cut apne aap beat par girta hai.

```json
{"_pose": "HERO standing in garden", "src": "d1", "in": 10.2, "beats": 8, "speed": 1.0,
 "grade": "rose", "tr": "flash", "tail": 6,
 "fx": {"type": "strip", "hw": 0.22, "rot0": -14, "rot1": 16, "hold": 3},
 "cam": {"z0": 1.26, "z1": 1.15, "ax0": 0.5, "ay0": 0.15, "ease": "expo"}}
```

| Field | Matlab |
|---|---|
| `src`, `in` | kaun sa clip, kis second se |
| `beats` | shot kitne beats chalega |
| `speed` | 1.0 normal, 0.5 = aadhi speed (slow-motion) |
| `cam` | keyframed camera: zoom `z0`→`z1`, pan `ax0`→`ax1`, ease curve |
| `tr` | is shot me aane ka transition |
| `tail` | agle transition ke liye extra frames |
| `fx` | model ke peeche strip montage |
| `grade` | colour profile ka naam |

### Step 4b — Har range ko clip ke cut se pehle khatam karo

AI clips me aksar ek hi file ke andar 3–8 shots hote hain, aur kuch frames me flash/light-leak pehle se bana hota hai. Agar kisi shot ka source range (body + agle transition ke "tail" frames) clip ke cut ke paar chala gaya, to transition me doosre segment ki jhalak aa jaati hai (jaise ek wide frame jisme earrings nahi dikhte).

```bash
python fit_speeds.py timeline_ivory_v2.json cuts.json
```

`cuts.json` me har clip ke cut times hote hain (Step 1 ka frame-difference se nikla hua). Script har shot ki speed itni kam karti hai ki range cut se 0.03 s pehle khatam ho. Har render se pehle chalao.

## Step 5 — Slow-motion

24fps footage ko seedha slow karne se jhatke aate hain. Engine `ffmpeg minterpolate` (motion-compensated interpolation) se beech ke frames banata hai. Slow-mo sirf wahan lagao jahan movement soft ho (hair turn, haath, smile). Ye sabse slow step hai.

## Step 6 — Watermark

Do layer ka cover:

1. **Framing:** har shot kam se kam 1.14x zoom par, upar anchor karke, taaki source ki y=1686 line ke neeche ka hissa frame me aaye hi nahi. Camera keyframes is line ko kabhi cross nahi karte.
2. **Bottom gradient:** frame ke neeche 30% par black faded gradient.

## Step 7 — Camera keyframes

Har shot me halka move hota hai: push-in, pull-out ya pan. Zoom aur position do keyframes ke beech ease curve (`out`, `inout`, `expo`) se chalte hain, linear nahi. Sub-pixel `warpAffine` se move smooth rehta hai.

## Step 8 — Colour grade

Har footage ke liye alag profile:

- per-channel curve: S-contrast, halka lift, highlight roll-off (gold aur zari clip na ho),
- white balance: indoor tungsten ko thoda thanda, garden ke hare-peele cast ko kam,
- saturation thodi si upar, skin natural,
- halka bloom (highlights ka glow), vignette, 35mm film grain.

Pehle `python make_reel.py --timeline=... --stills` chalao: har shot ka ek graded still nikalta hai. Look theek lage tabhi full render.

## Step 9 — Mask transitions

| `tr` | Kya hota hai |
|---|---|
| `flash` | beat drop par glow flash |
| `slit` | beech se vertical slit khulti hai |
| `band` | aankhon ki line se horizontal band khulta hai |
| `strips` | 6 vertical panels baari-baari |
| `diag` | tirchha feathered sweep |
| `cutout` | agla shot model ke *peeche* se aata hai |
| `push` | zoom-blur push |
| `dissolve` | glow ke saath soft dissolve |

Rule: ek hi transition lagataar do baar nahi.

## Step 10 — Model aage, peeche fast cuts (hero effect)

Ye teen layers ka stack hai:

1. **Neeche:** main shot, background ke saath.
2. **Beech me:** ek strip mask jiske andar har 2–3 frame par doosre pose ka B&W frame badalta hai. Strip khulti hai, apne centre par ghoomti hai (`rot0`→`rot1` degrees), phir band hoti hai.
3. **Upar:** usi shot se `rembg` ka nikala hua model cutout.

Formula: `final = shot × (1 − strip × (1 − model)) + fastcuts × strip × (1 − model)`

Dhyan rakho:

- Hero shot wide ya mid hona chahiye. Close-up me model poora frame gher leti hai aur strip dikhti hi nahi.
- Model ka matte har frame par nikalta hai, isliye render slow hota hai; pichhle frame ke saath blend karne se kinare ka flicker kam hota hai.

### Step 10b — Strip reveal (reference `DVque0JgeuO`) aur use dobara chalana

`"fx": {"type": "reveal", "n": 4}` frame ko 4 vertical strips me laata hai, har beat par ek strip blur se neeche slide hoti hai, phir gaps band hote hain. Intro me har strip ke saath ek letter (I · S · H · Q) aata hai. Baad me dobara chalane ke liye kisi shot par:

```json
"fx": {"type": "reveal", "n": 4, "per": 0.5, "alt": true, "over_prev": true}
```

`over_prev` pichhle shot ke aakhri frame ko blur + dark karke background bana deta hai, `alt` strips ko upar-neeche baari-baari slide karata hai, `per: 0.5` har aadhe beat par ek strip.

### Step 10c — Premium footer text (editorial lockup)

```json
{"kind": "lockup", "kicker": "THE IVORY EDIT", "main": "woven in ivory", "beat0": 8.3, "beat1": 10.9}
```

Upar chhota gold tracked kicker, uske dono taraf patli lines jo center se bahar failti hain, neeche bada Playfair italic text jo center se khulta hai, aur peeche halka dark vignette taaki text har frame par padha jaaye. Ek reel me 3–4 lockups kaafi hain; har lockup apne shot ke andar rahe.

## Step 11 — Hook

Pehle 2–3 second: sabse intimate macro shot, slow-motion, almost black-and-white. Beat drop par colour wapas aata hai aur hero effect shuru hota hai.

## Step 12 — Render aur audio

```bash
python make_reel.py --timeline=timeline_deewaana.json
```

Engine frames ko seedha `ffmpeg` me pipe karta hai (H.264, max 14 Mbps), phir song ka chuna hua hissa fade in/out aur lagbhag -14 LUFS loudness ke saath jodta hai.

## Step 13 — Verify

Render ke baad Claude final file se contact sheets banata hai aur check karta hai:

- watermark kisi frame me nahi,
- koi pose repeat nahi,
- transitions aur hero effect sahi frames par,
- duration aur loudness.

Phir bhi ek baar khud play karke dekho: slow-mo ki smoothness, cutout ke kinare aur beat sync sirf chala kar hi pata chalte hain.

## Bonus — isi process ka YouTube tutorial (16:9) kaise bana

Folder: `generated_videos/tutorial_youtube/`

1. **Script** — `SCRIPT.md`: har scene ka VO (Hinglish) + kya screen par dikhega. Pehla scene hook hai: final reel pehle dikhao.
2. **Voice** — `make_voice.py`: Gemini TTS, voice `en-in-commercial-1` (Indian English), har scene ki alag WAV. Key `samar-studio-dashboard/.env` ke `GEMINI_API_KEY` se.
3. **Caption timing** — `build_vo.py`: scenes ko ek track me jodta hai. Whisper Hinglish ko English me translate kar deta hai, isliye timing awaaz se nikalti hai: comma/full-stop wale phrase-end speaker ke asli pauses par snap hote hain, phrase ke andar shabd syllables ke hisaab se baante jaate hain.
4. **Screens** — `template.tpl` → `build_comp.py` → `index.html` (HyperFrames composition, 1920x1080). UI windows (File Explorer, Claude Code, terminal, code editor) HTML me recreate kiye gaye hain, andar asli content: asli prompt, asli commands, asli render log, asli contact sheets. Har scene me GSAP se cursor movement, click ring aur camera zoom.
5. **Captions** — neeche center me 3–5 shabd ke groups; group blur se upar aata hai aur jo shabd bola ja raha hai uske peeche gold pill chamakti hai.
6. **Check + render**:

```bash
hyperframes lint
```

```bash
hyperframes snapshot . "--at=9,24,37,52,70,82,93,101,113,128,140" --no-end "--output=.snap"
```

```bash
hyperframes render . --output=Samar_Claude_Reel_Tutorial_16x9.mp4 --quality=delivery --fps=30
```

Render bahut temp jagah leta hai; C: bhara ho to pehle `TEMP`/`TMP` ko D: ke kisi folder par set karo.

## Aam galtiyan

| Dikkat | Wajah | Ilaaj |
|---|---|---|
| Strip dikh nahi rahi | hero shot close-up hai | wide/mid shot lo ya `hw` badhao |
| Slow-mo me ghost/warp | tez movement par interpolation | us shot ki `speed` 0.7–1.0 karo |
| Shot ke beech me jump | source range cut cross kar rahi hai | `in` ya `beats` kam karo |
| Render memory error | RAM kam | doosre apps band karo, dobara chalao (shots cached rehte hain) |
| Instagram audio mute | copyrighted song | upload par Instagram library se wahi song lagao |
| Transition me wide/ajeeb frame jhalakta hai | shot ki tail clip ke cut ke paar | `fit_speeds.py` chalao (Step 4b) |
| Frame me earring/zaroori detail nahi | wide shot ya profile chuna | Step 2 me har pose ko zoom karke check karo, sirf saaf frames rakho |

## Files

| File | Kya hai |
|---|---|
| `bridal_saree_reel/make_reel.py` | edit engine |
| `bridal_saree_reel/timeline_*.json` | har reel ka timeline |
| `skills/playbooks/capcut_wedding_editing_playbook.md` | editing rules aur reference study |
| `skills/edit-and-grade/cinematic-video-editor/SKILL.md` | skill definition |
