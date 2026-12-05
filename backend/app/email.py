import logging
import smtplib
from email.message import EmailMessage
from app.config import settings

log = logging.getLogger("email")

def send_email(to: str, subject: str, body: str) -> None:
    """Plain sync function so it can run as a FastAPI background task.

    With no SMTP_HOST configured (local dev) the email is printed to the log.
    Failures are logged, never raised, so they cannot break a request.
    """
    if not settings.smtp_host:
        log.info("EMAIL (not sent, no SMTP configured)\nto: %s\nsubject: %s\n\n%s", to, subject, body)
        return
    msg = EmailMessage()
    msg["From"] = settings.smtp_from
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body)
    try:
        if settings.smtp_port == 465:
            server = smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=15)
        else:
            server = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15)
            server.starttls()
        with server:
            if settings.smtp_user:
                server.login(settings.smtp_user, settings.smtp_password)
            server.send_message(msg)
    except Exception:
        log.exception("failed to send email to %s", to)
