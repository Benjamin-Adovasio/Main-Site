"""Run from the repository root with python3 -m unittest discover -s tests."""
from io import BytesIO, StringIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from server import inquiry


class InquiryTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.env = dict(
            REQUEST_METHOD="POST", CONTENT_TYPE="application/json", REMOTE_ADDR="192.0.2.1",
            INQUIRY_DB=folder.name + "/limit.db", INQUIRY_CATALOG="assets/data/services.json",
            HTTP_ORIGIN="https://example.test", INQUIRY_ORIGINS="https://example.test",
            SMTP_HOST="smtp.invalid", SMTP_USER="test", SMTP_PASSWORD="dummy",
            SMTP_FROM="sender@example.test",
        )
        self.body = dict(name="Test", email="contact@example.test", preferredContact="Email",
                         service="business", message="Test message")
        smtp = patch.object(inquiry.smtplib, "SMTP")
        self.smtp = smtp.start().return_value.__enter__.return_value
        self.addCleanup(smtp.stop)
        self.smtp.send_message.return_value = {}

    def request(self, **fields):
        payload = json.dumps({**self.body, **fields}).encode()
        return inquiry.handle(dict(self.env, CONTENT_LENGTH=str(len(payload))), BytesIO(payload))

    def test_delivery(self):
        self.assertEqual(self.request(service="apps", ref="7e737cc781",
                                      app=["Immich", "Nextcloud", "other"], customApp="Example"), 200)
        self.smtp.starttls.assert_called_once()
        self.smtp.login.assert_called_once()
        mail = self.smtp.send_message.call_args.args[0]
        self.assertEqual(mail["To"], "info@adovasio.com")
        self.assertEqual(mail["From"], "sender@example.test")
        self.assertEqual(mail["Reply-To"], self.body["email"])
        self.assertIn("Immich, Nextcloud, Example", mail.get_content())
        self.assertIn("7e737cc781", mail.get_content())

    def test_catalog(self):
        catalog = json.loads(Path(self.env["INQUIRY_CATALOG"]).read_text())
        for service in catalog["services"]:
            inquiry.build_message(dict(self.body, service=service), catalog, self.env["SMTP_FROM"])
        for app in catalog["applications"]:
            data = dict(self.body, service="apps", app=[app["name"]])
            mail = inquiry.build_message(data, catalog, self.env["SMTP_FROM"])
            self.assertIn(app["name"], mail.get_content())
        self.assertEqual(self.request(service="vps", cpu="4", os="Custom ISO",
                                      memory="16", storage="90", requirements="Test VM"), 200)
        self.assertIn("Virtual CPUs: 4", self.smtp.send_message.call_args.args[0].get_content())

    def test_rejections(self):
        for bad in ({"email": "a@b\r\nBcc: x@y.net"}, {"email": "nope"}, {"name": ""},
                    {"preferredContact": "Phone"}, {"phone": "12"}, {"website": "spam"},
                    {"service": "bad"}, {"message": " "}, {"message": "a"*4001},
                    {"service": "apps", "app": ["bad"]}, {"service": "apps", "app": ["other"]},
                    {"service": "vps", "memory": "-1"}, {"service": "vps", "os": "bad"}):
            with self.subTest(fields=bad):
                self.assertEqual(self.request(**bad), 400)
        self.assertEqual(self.request(message="a"*40000), 413)
        for key, bad, status in (("REQUEST_METHOD", "GET", 405), ("HTTP_ORIGIN", "https://bad.test", 403),
                                 ("CONTENT_TYPE", "text/plain", 415), ("SMTP_HOST", "", 503)):
            with patch.dict(self.env, {key: bad}):
                self.assertEqual(self.request(), status)
        self.smtp.send_message.assert_not_called()

    def test_rate_limit(self):
        for _ in range(5):
            self.assertEqual(self.request(), 200)
        self.assertEqual(self.request(), 429)
        self.assertEqual(self.smtp.send_message.call_count, 5)
        with patch("server.inquiry.time.time", return_value=inquiry.time.time() + 901):
            self.assertEqual(self.request(), 200)

    def test_smtp_refusal_is_never_success(self):
        self.smtp.send_message.side_effect = inquiry.smtplib.SMTPException("private error")
        raw = json.dumps(self.body).encode()
        with patch.dict(inquiry.os.environ, self.env, CONTENT_LENGTH=str(len(raw))), \
             patch("sys.stdin") as stdin, patch("sys.stderr", new_callable=StringIO) as err, \
             patch("sys.stdout", new_callable=StringIO) as out:
            stdin.buffer = BytesIO(raw)
            inquiry.main()
        self.assertIn("503", out.getvalue())
        self.assertIn('"accepted": false', out.getvalue())
        self.assertNotIn("private error", out.getvalue() + err.getvalue())
