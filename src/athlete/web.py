import base64
from pathlib import Path
from urllib.parse import parse_qsl

STATIC = Path(__file__).parent / "static"
ASSETS = {
    "app.css": "text/css; charset=utf-8",
    "favicon.svg": "image/svg+xml",
    "mingzat-latin-400.woff2": "font/woff2",
    "mingzat-latin-ext-400.woff2": "font/woff2",
}
HEADERS = {
    "cache-control": "no-store",
    "content-security-policy": "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; "
    "form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    "referrer-policy": "same-origin",
    "strict-transport-security": "max-age=31536000",
    "x-content-type-options": "nosniff",
}


class Request:
    def __init__(self, event: dict):
        http = event["requestContext"]["http"]
        self.method = http["method"]
        self.path = http["path"]
        self.headers = {key.lower(): value for key, value in (event.get("headers") or {}).items()}
        self.cookies = dict(item.split("=", 1) for item in event.get("cookies") or [] if "=" in item)
        self.query = dict(parse_qsl(event.get("rawQueryString") or ""))
        self._event = event

    @property
    def form(self) -> dict[str, str]:
        body = self._event.get("body") or ""
        if self._event.get("isBase64Encoded"):
            body = base64.b64decode(body).decode("utf-8", "replace")
        return dict(parse_qsl(body))


def page(body: str, status: int = 200) -> dict:
    return {"statusCode": status, "headers": {**HEADERS, "content-type": "text/html; charset=utf-8"}, "body": body}


def redirect(location: str, cookies: list[str] | None = None) -> dict:
    return {"statusCode": 303, "headers": {**HEADERS, "location": location}, "cookies": cookies or [], "body": ""}


def cookie(name: str, value: str, max_age: int) -> str:
    return f"{name}={value}; Path=/; Max-Age={max_age}; Secure; HttpOnly; SameSite=Lax"


def asset(name: str) -> dict | None:
    if name not in ASSETS:
        return None
    return {
        "statusCode": 200,
        "headers": {**HEADERS, "content-type": ASSETS[name], "cache-control": "public, max-age=3600"},
        "body": base64.b64encode((STATIC / name).read_bytes()).decode(),
        "isBase64Encoded": True,
    }
