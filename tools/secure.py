"""Exercise HTTPS and WebDriver BiDi over TLS using an ephemeral identity."""

import os
from pathlib import Path
import ssl
import subprocess
import sys
import tempfile

from smoke import call, running, websocket


def verify(binary):
    with tempfile.TemporaryDirectory(prefix="hemium-cert-", dir="/tmp") as tmp:
        root = Path(tmp)
        cert, key = root / "cert.pem", root / "key.pem"
        env = {**os.environ, "TMPDIR": tmp}
        subprocess.run([
            "openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1",
            "-nodes", "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1,DNS:localhost",
            "-addext", "basicConstraints=critical,CA:false", "-out", str(cert), "-keyout", str(key),
        ], check=True, capture_output=True, env=env, timeout=10)
        context = ssl.create_default_context(cafile=str(cert))
        context.minimum_version = ssl.TLSVersion.TLSv1_3
        context.set_alpn_protocols(["http/1.1"])
        flags = ["--ssl-cert-path", str(cert), "--ssl-key-path", str(key)]
        for invalid in [flags[:2], [*flags[:3], str(cert)]]:
            failure = subprocess.run([str(binary), *invalid], env=env, capture_output=True, timeout=5)
            assert failure.returncode != 0 and b"hemium:" in failure.stderr, failure
        with running(binary, *flags, "--base-path", "/wd/hub", "--use-plugins", "images", env=env) as port:
            assert len(list(root.glob("hemium-*/socket"))) == 1
            caps = {"platformName": "Fake", "appium:automationName": "Fake", "webSocketUrl": True}
            session = call(port, "POST", "/wd/hub/session", {"capabilities": {"alwaysMatch": caps}}, tls=context)
            base = "/wd/hub/session/" + session["sessionId"]
            endpoint = "/wd/hub/bidi/" + session["sessionId"]
            assert session["capabilities"]["webSocketUrl"] == f"wss://127.0.0.1:{port}{endpoint}"
            with websocket(port, endpoint, tls=context) as (_, _, command):
                assert command(1, "session.status")["ready"]
                tab = command(2, "browsingContext.create", {"type": "tab"})["context"]
                url = "https://example.test/secure"
                assert command(3, "browsingContext.navigate", {"context": tab, "url": url})["url"] == url
                assert call(port, "GET", base + "/url", tls=context) == url
                command(4, "browsingContext.close", {"context": tab})
            # Exercise multiple records in both directions and orderly close.
            settings = {"testPayload": "frame" * 10000}
            call(port, "POST", base + "/appium/settings", {"settings": settings}, tls=context)
            assert call(port, "GET", base + "/appium/settings", tls=context)["testPayload"] == settings["testPayload"]
            call(port, "DELETE", base, tls=context)
        assert set(root.iterdir()) == {cert, key}, "listener left a socket or temporary directory behind"
    print("Verified HTTPS, BiDi over WSS and listener cleanup")


if __name__ == "__main__":
    verify(Path(sys.argv[1] if len(sys.argv) > 1 else "./hemium").resolve())
