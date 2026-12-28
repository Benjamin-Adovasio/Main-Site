"""Apache CGI endpoint. Only the server may choose the sender and recipient."""

import hashlib
import json
import os
import re
import smtplib
import sqlite3
import ssl
import sys
import time
from contextlib import closing
from email.message import EmailMessage
from http import HTTPStatus
from pathlib import Path

MAX_BODY = 32768
EMAIL = re.compile(r"[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@"
                   r"(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}")


def allowed(address, db_path, now):
    # Keep only a short-lived request count. Serialize concurrent CGI writers.
    bucket = hashlib.sha256(address.encode()).hexdigest()
    with closing(sqlite3.connect(db_path, timeout=3)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS attempts (bucket TEXT, stamp INTEGER)")
        db.execute("DELETE FROM attempts WHERE stamp <= ?", (now - 900,))
        total, local = db.execute(
            "SELECT count(*), count(CASE WHEN bucket = ? THEN 1 END) FROM attempts", (bucket,)
        ).fetchone()
        if local >= 5 or total >= 100:
            return False
        db.execute("INSERT INTO attempts VALUES (?, ?)", (bucket, now))
        return True


def build_message(data, catalog, sender):
    if not isinstance(data, dict) or data.get("website"):
        raise ValueError

    def value(key, limit=140, multiline=False):
        raw = data.get(key, "")
        if not isinstance(raw, str) or len(raw) > limit:
            raise ValueError
        for char in raw:
            if not char.isprintable() and not (multiline and char in "\t\r\n"):
                raise ValueError
        return raw.strip()

    name = value("name", 100)
    email = value("email", 254)
    phone = value("phone", 32)
    preferred = value("preferredContact")
    service = value("service")
    message = value("message", 4000, True)
    ref = value("ref")
    if not name or not message or not EMAIL.fullmatch(email):
        raise ValueError
    if preferred not in ("Phone", "Email", "No preference") or (preferred == "Phone" and not phone):
        raise ValueError
    if phone and (not re.fullmatch(r"[+0-9(). -]+", phone) or len(re.findall("[0-9]", phone)) < 7):
        raise ValueError
    if service not in catalog["services"] or (ref and ref not in catalog["campaigns"]):
        raise ValueError

    subject = catalog["services"][service][0]
    lines = [f"Service: {subject}", f"Name: {name}", f"Email: {email}",
             f"Phone: {phone or 'Not provided'}", f"Preferred contact: {preferred}"]
    if ref:
        lines.append(f"Campaign: {ref}")
    if service == "apps":
        names = {app["name"] for app in catalog["applications"]} | {"other"}
        apps = data.get("app", [])
        if not isinstance(apps, list) or len(apps) > len(names):
            raise ValueError
        if any(not isinstance(app, str) or app not in names for app in apps):
            raise ValueError
        if "other" in apps:
            custom = value("customApp")
            if not custom:
                raise ValueError
            apps = [custom if app == "other" else app for app in apps]
        lines.append("Applications: " + (", ".join(apps) or "To discuss"))
    if service == "vps":
        for key, (label, kind) in catalog["serverFields"].items():
            spec = value(key, 1200, True) if kind == "textarea" else value(key)
            if not spec:
                continue
            if isinstance(kind, list) and spec not in kind:
                raise ValueError
            if kind == "number" and not re.fullmatch("[1-9][0-9]{0,11}", spec):
                raise ValueError
            lines.append(f"{label}: {spec}")

    mail = EmailMessage()
    mail["From"] = sender
    mail["To"] = "info@adovasio.com"
    mail["Reply-To"] = email
    mail["Subject"] = "Website inquiry · " + subject
    mail.set_content("\n".join([*lines, "", "Project description", message]))
    return mail


def deliver(mail, env):
    context = ssl.create_default_context()
    with smtplib.SMTP(env["SMTP_HOST"], int(env.get("SMTP_PORT", "587")), timeout=10) as smtp:
        smtp.starttls(context=context)
        smtp.login(env["SMTP_USER"], env["SMTP_PASSWORD"])
        if smtp.send_message(mail):
            raise smtplib.SMTPException("Recipient refused")


def handle(env, stream):
    if env.get("REQUEST_METHOD") != "POST":
        return 405
    if env.get("CONTENT_TYPE", "").split(";")[0].strip().lower() != "application/json":
        return 415
    if not env.get("HTTP_ORIGIN") or env["HTTP_ORIGIN"] not in env.get("INQUIRY_ORIGINS", "").split():
        return 403
    length = env.get("CONTENT_LENGTH", "")
    if not re.fullmatch("[0-9]{1,8}", length) or not 0 < int(length) <= MAX_BODY:
        return 413
    if not all(env.get(key) for key in ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM",
                                        "INQUIRY_DB", "INQUIRY_CATALOG", "REMOTE_ADDR")):
        return 503
    catalog = json.loads(Path(env["INQUIRY_CATALOG"]).read_text(encoding="utf-8"))
    try:
        data = json.loads(stream.read(int(length)).decode("utf-8"))
        mail = build_message(data, catalog, env["SMTP_FROM"])
    except (ValueError, RecursionError):
        return 400
    if not allowed(env["REMOTE_ADDR"], env["INQUIRY_DB"], int(time.time())):
        return 429
    deliver(mail, env)
    return 200


def main():
    try:
        status = handle(os.environ, sys.stdin.buffer)
    except Exception as error:
        # Avoid logging user input, credentials or SMTP replies.
        print("Inquiry delivery failed:", type(error).__name__, file=sys.stderr)
        status = 503
    print(f"Status: {status} {HTTPStatus(status).phrase}")
    print("Content-Type: application/json")
    print("Cache-Control: no-store")
    if status == 405:
        print("Allow: POST")
    print()
    print(json.dumps({"accepted": status == 200}))


if __name__ == "__main__":
    main()
