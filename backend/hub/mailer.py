"""Best-effort email. Without SMTP configured the admin panel remains the approval path."""
import logging
import smtplib
import ssl
from email.message import EmailMessage

from hub.integrations import get_config, is_configured

logger = logging.getLogger("omnistudio.mailer")


def send_mail(to: str, subject: str, body: str) -> tuple[bool, str]:
    if not is_configured("smtp"):
        return False, "Email (SMTP) is not configured"
    config = get_config("smtp")
    message = EmailMessage()
    message["From"], message["To"], message["Subject"] = config["from_email"], to, subject
    message.set_content(body)
    try:
        port = int(config.get("port") or 587)
        context = ssl.create_default_context()
        if port == 465:
            server = smtplib.SMTP_SSL(config["host"], port, timeout=20, context=context)
        else:
            server = smtplib.SMTP(config["host"], port, timeout=20)
        with server:
            if port != 465:
                server.starttls(context=context)
            if config.get("username"):
                server.login(config["username"], config.get("password", ""))
            server.send_message(message)
        return True, "sent"
    except Exception as exc:
        logger.warning("Email send failed: %s", exc)
        return False, str(exc)
