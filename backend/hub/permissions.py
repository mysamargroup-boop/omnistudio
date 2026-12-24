"""Permission catalogue and the single path -> permission map. Unknown API paths are admin-only."""

GRANTABLE: dict[str, str] = {
    "social.publish": "Social Hub: create, schedule and automate posts",
    "social.connect": "Connect social media accounts",
    "cloud.connect": "Connect Google Drive / OneDrive / S3",
    "tools.editor": "Video Editor (trim, resize, text, music; no AI generation)",
    "social.analytics": "Instagram and YouTube analytics",
    "social.comments": "Comment automation: auto replies, DMs and follow gate (Instagram)",
    "whatsapp.agent": "WhatsApp numbers, AI agent, inbox and leads",
    "social.report": "Publishing report and CSV export (requires Social Hub)",
    "studio.image": "Image and Character Studio (spends AI credits)",
    "studio.video": "Video Studio (spends AI credits)",
    "studio.voice": "Voice Studio (spends AI credits)",
    "studio.pipeline": "Auto Pipeline (spends AI credits)",
    "studio.prompts": "Prompt Library and skills",
    "studio.metadata": "Metadata Cleaner",
    "studio.vault": "Asset Vault (shared studio files, includes admin's)",
    "studio.brandkit": "Brand Kit (shared)",
    "studio.analytics": "Usage and spend history (shared)",
}
# Never grantable to non-admins: users, API keys, integrations, Higgsfield CLI, Apify,
# and the old Publish Studio (/api/publish), which posts to the admin's accounts.

ROLES: dict[str, list[str]] = {
    "admin": ["*"],
    "member": ["social.publish", "social.connect", "cloud.connect", "tools.editor", "social.analytics",
               "social.comments", "whatsapp.agent"],
    "creator": [p for p in GRANTABLE if p not in ("studio.analytics", "social.report")],
}

ADMIN_ONLY = "admin"
ANY_USER = "any"
ANY_STUDIO = "studio.*"

_PREFIXES: list[tuple[str, str]] = [
    ("/api/accounts", ANY_USER),
    ("/api/social", "social.publish"),
    ("/api/whatsapp", "whatsapp.agent"),
    ("/api/comments", "social.comments"),
    ("/api/editor", "tools.editor"),
    ("/api/insights", "social.analytics"),
    ("/api/ai", ANY_USER),
    ("/api/image", "studio.image"),
    ("/api/v2/image", "studio.image"),
    ("/api/characters", "studio.image"),
    ("/api/video", "studio.video"),
    ("/api/voice", "studio.voice"),
    ("/api/pipeline", "studio.pipeline"),
    ("/api/prompts", "studio.prompts"),
    ("/api/skills", "studio.prompts"),
    ("/api/metadata", "studio.metadata"),
    ("/api/assets/count", ANY_STUDIO),
    ("/api/assets", "studio.vault"),
    ("/api/brand-kit", "studio.brandkit"),
    ("/api/analytics", "studio.analytics"),
    ("/api/settings/status", ANY_USER),
    ("/api/settings/system-metrics", ANY_STUDIO),
    ("/outputs", ANY_STUDIO),
]


def required_permission(path: str) -> str:
    for prefix, permission in _PREFIXES:
        if path == prefix or path.startswith(prefix + "/"):
            return permission
    return ADMIN_ONLY


def effective_permissions(user: dict) -> list[str]:
    if user["role"] == "admin":
        return ["*"]
    custom = user.get("permissions")
    granted = custom if isinstance(custom, list) else ROLES.get(user["role"], [])
    return [p for p in granted if p in GRANTABLE]


def allows(granted: list[str], required: str) -> bool:
    if "*" in granted or required == ANY_USER:
        return True
    if required == ANY_STUDIO:
        return any(p.startswith("studio.") for p in granted)
    return required in granted
