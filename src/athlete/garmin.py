from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from athlete.oauth import OAuthError


def exchange_key(url: str, key: str) -> str:
    request = Request(url, data=b"", headers={"authorization": f"ApiKey {key}"}, method="POST")
    try:
        with urlopen(request, timeout=8) as response:
            return response.read().decode().strip()
    except HTTPError as error:
        raise OAuthError(f"{url} answered {error.code}", error.code) from error
    except (URLError, TimeoutError, ValueError) as error:
        raise OAuthError(f"{url} failed") from error


class Garmin:
    TOKEN = "https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token"
    KEY_LENGTH = range(8, 2049)

    TOKEN_SECONDS = 6 * 3600

    def __init__(self, vault, clock, exchange=exchange_key):
        self._vault = vault
        self._clock = clock
        self._exchange = exchange
        self._tokens: dict[str, tuple[str, float]] = {}

    def connect(self, user_id: str, key: str) -> bool:
        if len(key) not in self.KEY_LENGTH or not key.isascii() or not key.isprintable() or " " in key:
            return False
        try:
            token = self._exchange(self.TOKEN, key)
        except OAuthError as error:
            if error.status in (400, 401, 403):
                return False
            raise
        if not token:
            raise OAuthError("Garmin returned no token")
        self._vault.save(user_id, "garmin", key)
        return True

    def token(self, user_id: str) -> str:
        key = self._vault.read(user_id, "garmin")
        if not key:
            raise OAuthError("No Garmin key is saved", 401)
        token, expires_at = self._tokens.get(key, ("", 0.0))
        if self._clock() >= expires_at:
            token = self._exchange(self.TOKEN, key)
            self._tokens[key] = (token, self._clock() + self.TOKEN_SECONDS)
        return token

    def disconnect(self, user_id: str) -> None:
        self._vault.delete(user_id, "garmin")
