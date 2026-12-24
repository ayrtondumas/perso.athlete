import json
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from athlete.oauth import OAuthError


def get_json(url: str, token: str) -> tuple[object, dict]:
    request = Request(url, headers={"authorization": f"Bearer {token}", "accept": "application/json"})
    place = url.split("?")[0]
    try:
        with urlopen(request, timeout=20) as response:
            raw = response.read()
            return (json.loads(raw) if raw else None), {key.lower(): value for key, value in response.headers.items()}
    except HTTPError as error:
        raise OAuthError(f"{place} answered {error.code}", error.code) from error
    except (URLError, TimeoutError, ValueError) as error:
        raise OAuthError(f"{place} failed") from error
