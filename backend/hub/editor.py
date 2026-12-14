"""FFmpeg video editor over the user's own media. No AI generation."""
import json
import logging
import subprocess
import tempfile
import threading
import uuid
from pathlib import Path

from hub import media
from hub.db import run

logger = logging.getLogger("omnistudio.editor")

SIZES = {"9:16": (1080, 1920), "1:1": (1080, 1080), "4:5": (1080, 1350), "16:9": (1920, 1080)}
IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp"}
AUDIO_SUFFIXES = {".mp3", ".m4a", ".wav"}
MAX_SECONDS = 15 * 60
_one_at_a_time = threading.Semaphore(1)  # per worker: the server has only two cores
FONTS = ["/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
         "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "arialbd.ttf"]
HINDI_FONT = "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf"


class EditError(Exception):
    pass


def _ffmpeg(args: list[str]) -> None:
    done = subprocess.run(["ffmpeg", "-y", "-v", "error", *args], capture_output=True, text=True, timeout=900)
    if done.returncode:
        logger.warning("ffmpeg failed: %s", done.stderr[-600:])
        raise EditError("Could not process this file. Try a different format.")


def probe(file: Path) -> dict:
    done = subprocess.run(["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format", str(file)],
                          capture_output=True, text=True, timeout=60)
    data = json.loads(done.stdout or "{}")
    streams = data.get("streams", [])
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    return {
        "width": video.get("width") if video else 0, "height": video.get("height") if video else 0,
        "audio": any(s.get("codec_type") == "audio" for s in streams),
        "duration": float(data.get("format", {}).get("duration") or 0),
    }


def _fit_filter(width: int, height: int, fit: str) -> str:
    if fit == "crop":
        return f"scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height}"
    if fit == "blur":
        return (f"split[a][b];[a]scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},"
                f"boxblur=20:5[bg];[b]scale={width}:{height}:force_original_aspect_ratio=decrease[fg];"
                "[bg][fg]overlay=(W-w)/2:(H-h)/2")
    return f"scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2"


def _text_image(text: str, width: int, height: int, position: str, target: Path) -> None:
    from PIL import Image, ImageDraw, ImageFont

    size = max(28, width // 18)
    paths = [HINDI_FONT, *FONTS] if any("ऀ" <= c <= "ॿ" for c in text) else FONTS
    font = None
    for path in paths:
        try:
            font = ImageFont.truetype(path, size)
            break
        except OSError:
            continue
    font = font or ImageFont.load_default(size)
    canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    lines, line = [], ""
    for word in text.split():
        candidate = f"{line} {word}".strip()
        if line and draw.textlength(candidate, font=font) > width * 0.86:
            lines.append(line)
            line = word
        else:
            line = candidate
    lines.append(line)
    block = "\n".join(lines)
    box = draw.multiline_textbbox((0, 0), block, font=font, align="center")
    text_w, text_h = box[2] - box[0], box[3] - box[1]
    x = (width - text_w) / 2
    y = {"top": height * 0.08, "center": (height - text_h) / 2}.get(position, height * 0.86 - text_h)
    pad = size // 2
    draw.rounded_rectangle((x - pad, y - pad, x + text_w + pad, y + text_h + pad * 1.4), pad, fill=(0, 0, 0, 150))
    draw.multiline_text((x, y), block, font=font, fill="white", align="center")
    canvas.save(target)


def render(files: list[Path], music: Path | None, opts: dict, out: Path, work: Path) -> None:
    infos = [probe(f) for f in files]
    trim_start, trim_end = float(opts.get("trim_start") or 0), float(opts.get("trim_end") or 0)
    if opts.get("aspect") in SIZES:
        width, height = SIZES[opts["aspect"]]
    else:  # keep the first clip's shape, capped at 1920 and forced even
        width, height = infos[0]["width"] or 1080, infos[0]["height"] or 1920
        scale = min(1, 1920 / max(width, height))
        width, height = int(width * scale) // 2 * 2, int(height * scale) // 2 * 2
    if sum(i["duration"] or 3 for i in infos) > MAX_SECONDS:
        raise EditError("Clips are longer than 15 minutes in total.")

    parts = []
    for index, (file, info) in enumerate(zip(files, infos)):
        part = work / f"part{index}.mp4"
        args = []
        still = file.suffix.lower() in IMAGE_SUFFIXES
        if still:
            args += ["-loop", "1", "-t", "3"]
        elif len(files) == 1 and (trim_start or trim_end):
            args += ["-ss", str(trim_start)] + (["-to", str(trim_end)] if trim_end > trim_start else [])
        args += ["-i", str(file)]
        silent = still or not info["audio"]
        if silent:
            args += ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"]
        args += ["-filter_complex", f"[0:v]{_fit_filter(width, height, opts.get('fit', 'blur'))},fps=30,setsar=1,format=yuv420p[v]",
                 "-map", "[v]", "-map", "1:a" if silent else "0:a:0", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21",
                 "-c:a", "aac", "-ar", "44100", "-ac", "2"] + (["-shortest"] if silent else []) + [str(part)]
        _ffmpeg(args)
        parts.append(part)

    joined = parts[0]
    if len(parts) > 1:
        listing = work / "list.txt"
        listing.write_text("".join(f"file '{p.as_posix()}'\n" for p in parts), encoding="utf-8")
        joined = work / "joined.mp4"
        _ffmpeg(["-f", "concat", "-safe", "0", "-i", str(listing), "-c", "copy", str(joined)])

    speed = float(opts.get("speed") or 1)
    volume = 0 if opts.get("mute") else float(opts.get("volume", 1))
    duration = probe(joined)["duration"] / speed
    inputs = ["-i", str(joined)]
    video = f"[0:v]setpts=PTS/{speed}[v0]"
    last_video, next_input = "v0", 1
    if str(opts.get("text") or "").strip():
        overlay = work / "text.png"
        _text_image(opts["text"].strip(), width, height, opts.get("text_position", "bottom"), overlay)
        inputs += ["-i", str(overlay)]
        video += f";[{last_video}][{next_input}:v]overlay=0:0[v1]"
        last_video, next_input = "v1", next_input + 1
    if opts.get("fade"):
        video += f";[{last_video}]fade=t=in:st=0:d=0.5,fade=t=out:st={max(duration - 0.5, 0):.2f}:d=0.5[v2]"
        last_video = "v2"
    audio = f"[0:a]atempo={speed},volume={volume}[a0]"
    last_audio = "a0"
    if music:
        inputs += ["-stream_loop", "-1", "-i", str(music)]
        audio += (f";[{next_input}:a]volume={float(opts.get('music_volume', 0.4))}[m]"
                  f";[a0][m]amix=inputs=2:duration=first:normalize=0[a1]")
        last_audio = "a1"
    _ffmpeg([*inputs, "-filter_complex", f"{video};{audio}", "-map", f"[{last_video}]", "-map", f"[{last_audio}]",
             "-t", f"{duration:.2f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p",
             "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", str(out)])


def start_job(owner_id: str) -> str:
    job_id = f"job_{uuid.uuid4().hex[:12]}"
    run("UPDATE edit_jobs SET status = 'failed', error = 'Interrupted' "
        "WHERE status = 'running' AND created_at < datetime('now', '-1 hour')")
    run("INSERT INTO edit_jobs (id, owner_id) VALUES (?, ?)", (job_id, owner_id))
    return job_id


def run_job(job_id: str, owner_id: str, files: list[Path], music: Path | None, opts: dict, name: str) -> None:
    try:
        with _one_at_a_time, tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "result.mp4"
            render(files, music, opts, out, Path(tmp))
            with open(out, "rb") as handle:
                saved = media.store(owner_id, name, iter(lambda: handle.read(1024 * 1024), b""))
        run("UPDATE edit_jobs SET status = 'done', result_media_id = ? WHERE id = ?", (saved["id"], job_id))
    except (EditError, media.MediaError) as exc:
        run("UPDATE edit_jobs SET status = 'failed', error = ? WHERE id = ?", (str(exc), job_id))
    except Exception:
        logger.exception("Edit job %s failed", job_id)
        run("UPDATE edit_jobs SET status = 'failed', error = 'The edit failed. Try a shorter clip.' WHERE id = ?", (job_id,))
