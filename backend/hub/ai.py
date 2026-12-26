"""Caption writing and content analysis with the user's own AI key (free tiers work)."""
import base64
import io
import json
import re
import subprocess
from pathlib import Path

import httpx

from config import settings
from hub.db import row, rows, run
from services.encryption_service import decrypt_secret, encrypt_secret

# provider -> (label, default model, where to get a key)
PROVIDERS = {
    "gemini": ("Google Gemini (free tier)", "gemini-flash-latest", "https://aistudio.google.com/apikey"),
    "groq": ("Groq (free tier)", "openai/gpt-oss-120b", "https://console.groq.com/keys"),
    "openrouter": ("OpenRouter (free models)", "openrouter/free", "https://openrouter.ai/keys"),
    "openai": ("OpenAI (paid)", "gpt-4o-mini", "https://platform.openai.com/api-keys"),
    "claude": ("Claude by Anthropic (paid)", "claude-opus-5-6", "https://platform.claude.com/settings/keys"),
}
# Claude models that can hand a wrongly refused request to another Claude model on Anthropic's side.
_CLAUDE_FALLBACK = {"claude-opus-5-6", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-6", "claude-sonnet-5-5",
                    "claude-fable-5-2", "claude-fable-5-1"}
_CHAT_URLS = {
    "groq": "https://api.groq.com/openai/v1/chat/completions",
    "openrouter": "https://openrouter.ai/api/v1/chat/completions",
    "openai": "https://api.openai.com/v1/chat/completions",
}
GROQ_VISION_MODEL = "qwen/qwen3.8-27b"


class AIError(Exception):
    pass


def saved_keys(user_id: str) -> dict[str, str]:
    return {r["provider"]: r["model"] for r in rows("SELECT provider, model FROM user_ai_keys WHERE user_id = ?", (user_id,))}


def save_key(user_id: str, provider: str, key: str, model: str) -> None:
    run("INSERT INTO user_ai_keys (user_id, provider, secret, model) VALUES (?, ?, ?, ?) "
        "ON CONFLICT (user_id, provider) DO UPDATE SET secret = excluded.secret, model = excluded.model",
        (user_id, provider, encrypt_secret(key.strip()), model.strip()))


def delete_key(user_id: str, provider: str) -> None:
    run("DELETE FROM user_ai_keys WHERE user_id = ? AND provider = ?", (user_id, provider))


def default_provider(user_id: str) -> str:
    """The provider the user picked, else the first one they saved a key for."""
    chosen = {r["provider"]: r["is_default"] for r in
              rows("SELECT provider, is_default FROM user_ai_keys WHERE user_id = ?", (user_id,))}
    return next((p for p in PROVIDERS if chosen.get(p)), next((p for p in PROVIDERS if p in chosen), ""))


def set_default(user_id: str, provider: str) -> None:
    run("UPDATE user_ai_keys SET is_default = CASE WHEN provider = ? THEN 1 ELSE 0 END WHERE user_id = ?", (provider, user_id))


def resolve(user: dict, provider: str = "") -> tuple[str, str, str]:
    """(provider, key, model). Members must bring a key; admins may fall back to the server's."""
    provider = provider or default_provider(user["user_id"])
    record = row("SELECT secret, model FROM user_ai_keys WHERE user_id = ? AND provider = ?",
                 (user["user_id"], provider))
    if record:
        return provider, decrypt_secret(record["secret"]), record["model"] or PROVIDERS[provider][1]
    if "*" in user["permissions"]:
        for provider, key in (("gemini", settings.GEMINI_API_KEY), ("openai", settings.OPENAI_API_KEY)):
            if key:
                return provider, key, PROVIDERS[provider][1]
    raise AIError("Add your own AI key first (AI keys tab). Gemini and Groq have free tiers.")


def _jpeg_preview(file: Path) -> bytes:
    """A small still of an image or video, for models that can see."""
    from PIL import Image

    if file.suffix.lower() in (".mp4", ".mov", ".webm"):
        frame = subprocess.run(["ffmpeg", "-v", "error", "-ss", "1", "-i", str(file), "-frames:v", "1",
                                "-f", "image2pipe", "-vcodec", "mjpeg", "-"], capture_output=True, timeout=60).stdout
        if not frame:
            raise AIError("Could not read a frame from this video.")
        source = io.BytesIO(frame)
    else:
        source = file
    with Image.open(source) as image:
        image = image.convert("RGB")
        image.thumbnail((768, 768))
        out = io.BytesIO()
        image.save(out, "JPEG", quality=82)
    return out.getvalue()


def _claude(key: str, model: str, prompt: str, image: bytes | None, system: str) -> str:
    import anthropic

    content: list[dict] = [{"type": "text", "text": prompt}]
    if image:
        content.insert(0, {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg",
                                                       "data": base64.b64encode(image).decode()}})
    request = {"model": model, "max_tokens": 16000, "messages": [{"role": "user", "content": content}]}
    if system:
        request["system"] = system
    try:
        client = anthropic.Anthropic(api_key=key, timeout=90, max_retries=1)
        if model in _CLAUDE_FALLBACK:
            answer = client.beta.messages.create(betas=["server-side-fallback-2026-07-01"], fallbacks="default",
                                                 output_config={"effort": "low"}, **request)  # short social copy
        else:
            answer = client.messages.create(**request)
    except anthropic.AuthenticationError:
        raise AIError("claude said: the API key is not valid.")
    except anthropic.RateLimitError:
        raise AIError("claude said: rate limit reached, try again in a minute.")
    except anthropic.APIStatusError as exc:
        raise AIError(f"claude said: {str(exc.message)[:300]}")
    except anthropic.APIConnectionError as exc:
        raise AIError(f"Could not reach claude: {type(exc).__name__}")
    if answer.stop_reason == "refusal":
        raise AIError("Claude declined this request. Rephrase it and try again.")
    text = "".join(block.text for block in answer.content if block.type == "text")
    if not text:
        raise AIError("The AI returned an empty answer. Try again.")
    return text


def generate(provider: str, key: str, model: str, prompt: str, image: bytes | None = None, system: str = "") -> str:
    if provider == "claude":
        return _claude(key, model, prompt, image, system)
    try:
        with httpx.Client(timeout=90) as client:
            if provider == "gemini":
                parts = [{"text": prompt}]
                if image:
                    parts.append({"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(image).decode()}})
                response = client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                    headers={"x-goog-api-key": key},
                    json={"contents": [{"parts": parts}],
                          **({"system_instruction": {"parts": [{"text": system}]}} if system else {})})
            else:
                content: object = prompt
                if image and provider != "openrouter":
                    model = GROQ_VISION_MODEL if provider == "groq" else model
                    content = [{"type": "text", "text": prompt}, {"type": "image_url", "image_url": {
                        "url": f"data:image/jpeg;base64,{base64.b64encode(image).decode()}"}}]
                response = client.post(_CHAT_URLS[provider], headers={"Authorization": f"Bearer {key}"},
                                       json={"model": model, "messages": [
                                           *([{"role": "system", "content": system}] if system else []),
                                           {"role": "user", "content": content}]})
    except httpx.HTTPError as exc:
        raise AIError(f"Could not reach {provider}: {exc}")
    data = response.json() if response.headers.get("content-type", "").startswith("application/json") else {}
    if response.status_code >= 400:
        error = data.get("error")
        detail = error.get("message") if isinstance(error, dict) else error
        raise AIError(f"{provider} said: {str(detail or response.status_code)[:300]}")
    try:
        if provider == "gemini":
            return "".join(p.get("text", "") for p in data["candidates"][0]["content"]["parts"])
        return data["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError):
        raise AIError("The AI returned an empty answer. Try again.")


def transcribe(provider: str, key: str, model: str, audio: bytes, mime: str, timeout: float = 60) -> str:
    """Voice note (or a video's sound) to text. Claude and OpenRouter keys cannot do this."""
    mime = mime.split(";")[0].strip()
    try:
        with httpx.Client(timeout=timeout) as client:
            if provider == "gemini":
                reply = client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                    headers={"x-goog-api-key": key}, json={"contents": [{"parts": [
                        {"text": "Write down exactly what is said, in the language spoken. Only the words, nothing else."},
                        {"inline_data": {"mime_type": mime, "data": base64.b64encode(audio).decode()}}]}]})
                reply.raise_for_status()
                return "".join(p.get("text", "") for p in reply.json()["candidates"][0]["content"]["parts"]).strip()
            if provider in ("groq", "openai"):
                reply = client.post(_CHAT_URLS[provider].replace("/chat/completions", "/audio/transcriptions"),
                                    headers={"Authorization": f"Bearer {key}"},
                                    data={"model": "whisper-large-v3-turbo" if provider == "groq" else "whisper-1"},
                                    files={"file": ("voice.mp3" if mime == "audio/mpeg" else "voice.ogg", audio, mime)})
                reply.raise_for_status()
                return reply.json()["text"].strip()
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as exc:
        raise AIError(f"The voice note could not be read ({type(exc).__name__}).") from exc
    raise AIError("Voice notes need a Gemini, Groq or OpenAI key.")


def json_answer(text: str) -> dict:
    match = re.search(r"\{.*\}", text, re.S)
    try:
        found = json.loads(match.group(0)) if match else {}
    except ValueError:
        return {}
    return found if isinstance(found, dict) else {}


def ask(user: dict, prompt: str, media_file: Path | None = None) -> str:
    provider, key, model = resolve(user)
    return generate(provider, key, model, prompt, _jpeg_preview(media_file) if media_file else None)


def write_captions(user: dict, platforms: list[str], brief: str, tone: str, language: str, media_file: Path | None) -> dict:
    prompt = (
        f"You are a social media copywriter. Write in {language}, tone: {tone}.\n"
        f"Topic / notes from the creator: {brief or '(use what you see in the attached picture)'}\n"
        f"Platforms: {', '.join(platforms)}.\n"
        "Respect each platform: Instagram caption under 2200 characters with 5-12 relevant hashtags; "
        "YouTube needs a title under 100 characters, a description and comma separated tags; LinkedIn is professional "
        "with at most 3 hashtags; Facebook is conversational.\n"
        "Answer with JSON only, shaped as {\"<platform>\": {\"title\": \"\", \"caption\": \"\", \"tags\": \"\"}}."
    )
    answer = json_answer(ask(user, prompt, media_file))
    if not answer:
        raise AIError("The AI answer could not be read. Try again.")
    return answer


def analyse_content(user: dict, platforms: list[str], title: str, text: str, media_file: Path | None) -> dict:
    prompt = (
        "Review this social media post before it is published. Be specific and honest.\n"
        f"Platforms: {', '.join(platforms) or 'Instagram'}\nTitle: {title or '-'}\nCaption: {text or '-'}\n"
        "If a picture is attached it is the post's media (first frame for a video).\n"
        "Answer with JSON only: {\"score\": 0-100, \"strengths\": [], \"problems\": [], \"suggestions\": [], "
        "\"better_caption\": \"\", \"hashtags\": []}"
    )
    answer = json_answer(ask(user, prompt, media_file))
    if not answer:
        raise AIError("The AI answer could not be read. Try again.")
    return answer


def list_models(provider: str, key: str) -> list[str]:
    """Model ids the provider offers right now."""
    if provider == "claude":
        import anthropic

        try:
            return [m.id for m in anthropic.Anthropic(api_key=key, timeout=30, max_retries=1).models.list(limit=100)]
        except anthropic.APIError as exc:
            raise AIError(f"Could not list models ({getattr(exc, 'status_code', type(exc).__name__)}). Check the key.") from exc
    try:
        with httpx.Client(timeout=30) as client:
            if provider == "gemini":
                reply = client.get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200",
                                   headers={"x-goog-api-key": key})
                reply.raise_for_status()
                return sorted(m["name"].removeprefix("models/") for m in reply.json().get("models", []))
            reply = client.get(_CHAT_URLS[provider].replace("/chat/completions", "/models"),
                               headers={"Authorization": f"Bearer {key}"})
            reply.raise_for_status()
            ids = sorted(m["id"] for m in reply.json().get("data", []))
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        status = getattr(getattr(exc, "response", None), "status_code", None)
        raise AIError(f"Could not list models ({status or type(exc).__name__}). Check the key.") from exc
    if provider == "openrouter":
        ids = [i for i in ids if i.endswith(":free") or i == "openrouter/free"]
    return ids


def models_for(user: dict, provider: str) -> list[str]:
    record = row("SELECT secret FROM user_ai_keys WHERE user_id = ? AND provider = ?", (user["user_id"], provider))
    if record:
        return list_models(provider, decrypt_secret(record["secret"]))
    server = {"gemini": settings.GEMINI_API_KEY, "openai": settings.OPENAI_API_KEY}.get(provider)
    if server and "*" in user["permissions"]:
        return list_models(provider, server)
    raise AIError("Save your key first to see its models.")


def set_model(user_id: str, provider: str, model: str) -> None:
    run("UPDATE user_ai_keys SET model = ? WHERE user_id = ? AND provider = ?", (model.strip()[:200], user_id, provider))
