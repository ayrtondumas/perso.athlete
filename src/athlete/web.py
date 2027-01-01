import base64
import gzip
import hashlib
import json
from functools import cache
from pathlib import Path
from urllib.parse import parse_qsl

STATIC = Path(__file__).parent / "static"
TYPES = {
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
}
BINARY = {".woff2", ".jpg", ".webp"}
ASSETS = {path.name: path for path in sorted(STATIC.iterdir()) if path.suffix in TYPES}
VERSION = hashlib.sha256(b"".join(path.read_bytes() for path in ASSETS.values())).hexdigest()[:12]
MAP_SERVICES = (
    "https://tiles.maps.eox.at https://wmts.geo.admin.ch https://data.geo.admin.ch https://data.geopf.fr "
    "https://s3.amazonaws.com/elevation-tiles-prod/ https://api3.geo.admin.ch https://tiles.openfreemap.org "
    "https://valhalla1.openstreetmap.de https://photon.komoot.io"
)
HEADERS = {
    "cache-control": "no-store",
    "content-security-policy": "default-src 'none'; script-src 'self'; worker-src 'self'; "
    f"connect-src 'self' {MAP_SERVICES}; img-src 'self' data: blob:; font-src 'self'; "
    "style-src 'self'; style-src-attr 'unsafe-inline'; "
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
        self.source_ip = http.get("sourceIp") or "unknown"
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


def payload(value: dict, status: int = 200) -> dict:
    return {"statusCode": status, "headers": {**HEADERS, "content-type": "application/json"}, "body": json.dumps(value)}


def compressed(body: bytes, headers: dict | None = None) -> dict:
    return {
        "statusCode": 200,
        "headers": {**HEADERS, "content-type": "application/json", "content-encoding": "gzip", **(headers or {})},
        "body": base64.b64encode(body).decode(),
        "isBase64Encoded": True,
    }


def link(name: str) -> str:
    return f"/static/{VERSION}/{name}"


# The version in the address changes with the files, so browsers can keep them for good.
@cache
def asset(place: str) -> dict | None:
    version, _, name = place.rpartition("/")
    if name not in ASSETS or version not in ("", VERSION):
        return None
    body, path = ASSETS[name].read_bytes(), ASSETS[name]
    headers = {
        "content-type": TYPES[path.suffix],
        "cache-control": "public, max-age=31536000, immutable" if version else "public, max-age=3600",
    }
    if path.suffix not in BINARY:
        return compressed(gzip.compress(body, 9, mtime=0), headers)
    return {
        "statusCode": 200,
        "headers": {**HEADERS, **headers},
        "body": base64.b64encode(body).decode(),
        "isBase64Encoded": True,
    }
