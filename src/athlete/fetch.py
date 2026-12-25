import json
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from athlete.oauth import OAuthError


def get_json(url: str, token: str) -> tuple[object, dict]:
    return _send(Request(url, headers=_headers(token)))


def put_form(url: str, token: str, fields: dict) -> dict:
    request = Request(url, data=urlencode(fields).encode(), headers=_headers(token), method="PUT")
    return _send(request)[0] or {}


def _headers(token: str) -> dict:
    return {"authorization": f"Bearer {token}", "accept": "application/json"}


def _send(request: Request) -> tuple[object, dict]:
    place = request.full_url.split("?")[0]
    try:
        with urlopen(request, timeout=20) as response:
            raw = response.read()
            return (json.loads(raw) if raw else None), {key.lower(): value for key, value in response.headers.items()}
    except HTTPError as error:
        raise OAuthError(f"{place} answered {error.code}", error.code) from error
    except (URLError, TimeoutError, ValueError) as error:
        raise OAuthError(f"{place} failed") from error
