import json
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from athlete.security import decode, pkce_challenge


class OAuthError(Exception):
    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


def post_form(url: str, fields: dict) -> dict:
    request = Request(url, data=urlencode(fields).encode(), headers={"accept": "application/json"}, method="POST")
    try:
        with urlopen(request, timeout=8) as response:
            return json.loads(response.read())
    except HTTPError as error:
        raise OAuthError(f"{url} answered {error.code}", error.code) from error
    except (URLError, TimeoutError, ValueError) as error:
        raise OAuthError(f"{url} failed") from error


class Google:
    AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth"
    TOKEN = "https://oauth2.googleapis.com/token"
    ISSUERS = {"https://accounts.google.com", "accounts.google.com"}

    def __init__(self, parameters, redirect_uri: str, clock, post=post_form):
        self._parameters = parameters
        self._redirect_uri = redirect_uri
        self._clock = clock
        self._post = post

    def authorize_url(self, state: str, nonce: str, verifier: str) -> str:
        return f"{self.AUTHORIZE}?" + urlencode(
            {
                "client_id": self._parameters("/clients/google/client_id"),
                "redirect_uri": self._redirect_uri,
                "response_type": "code",
                "scope": "openid email profile",
                "state": state,
                "nonce": nonce,
                "code_challenge": pkce_challenge(verifier),
                "code_challenge_method": "S256",
                "prompt": "select_account",
            }
        )

    # The ID token comes straight from Google over TLS, so OpenID Connect (3.1.3.7) lets us skip its signature.
    def identify(self, code: str, nonce: str, verifier: str) -> dict:
        client_id = self._parameters("/clients/google/client_id")
        tokens = self._post(
            self.TOKEN,
            {
                "code": code,
                "client_id": client_id,
                "client_secret": self._parameters("/clients/google/secret"),
                "redirect_uri": self._redirect_uri,
                "grant_type": "authorization_code",
                "code_verifier": verifier,
            },
        )
        try:
            claims = json.loads(decode(tokens["id_token"].split(".")[1]))
            valid = (
                claims["iss"] in self.ISSUERS
                and claims["aud"] == client_id
                and claims["exp"] > self._clock()
                and claims["nonce"] == nonce
                and claims["email_verified"] is True
            )
            identity = {"user_id": f"google:{claims['sub']}", "email": claims["email"].lower()}
        except (KeyError, IndexError, ValueError) as error:
            raise OAuthError("Google returned an unreadable ID token") from error
        if not valid:
            raise OAuthError("Google returned an invalid ID token")
        return {**identity, "name": claims.get("given_name") or claims.get("name") or identity["email"]}


class Strava:
    AUTHORIZE = "https://www.strava.com/oauth/authorize"
    TOKEN = "https://www.strava.com/oauth/token"
    DEAUTHORIZE = "https://www.strava.com/oauth/deauthorize"
    SCOPES = {"read", "activity:read_all", "profile:read_all"}
    EDIT = "activity:write"

    def __init__(self, parameters, redirect_uri: str, clock, post=post_form):
        self._parameters = parameters
        self._redirect_uri = redirect_uri
        self._clock = clock
        self._post = post

    def authorize_url(self, state: str) -> str:
        return f"{self.AUTHORIZE}?" + urlencode(
            {
                "client_id": self._parameters("/clients/strava/client_id"),
                "redirect_uri": self._redirect_uri,
                "response_type": "code",
                "approval_prompt": "auto",
                "scope": ",".join(sorted({*self.SCOPES, self.EDIT})),
                "state": state,
            }
        )

    def connect(self, code: str) -> dict:
        tokens = self._token({"grant_type": "authorization_code", "code": code})
        athlete = tokens.get("athlete") or {}
        name = f"{athlete.get('firstname') or ''} {athlete.get('lastname') or ''}".strip()
        return {**self._fields(tokens), "athlete_id": athlete.get("id"), "athlete_name": name or "your account"}

    def refresh(self, connection: dict) -> dict:
        if connection["token_expires_at"] > self._clock() + 60:
            return connection
        fields = {"grant_type": "refresh_token", "refresh_token": connection["refresh_token"]}
        return {**connection, **self._fields(self._token(fields))}

    def disconnect(self, connection: dict) -> None:
        self._post(self.DEAUTHORIZE, {"access_token": connection["access_token"]})

    def _token(self, fields: dict) -> dict:
        client = {
            "client_id": self._parameters("/clients/strava/client_id"),
            "client_secret": self._parameters("/clients/strava/secret"),
        }
        return self._post(self.TOKEN, {**client, **fields})

    def _fields(self, tokens: dict) -> dict:
        try:
            return {
                "access_token": tokens["access_token"],
                "refresh_token": tokens["refresh_token"],
                "token_expires_at": tokens["expires_at"],
            }
        except KeyError as error:
            raise OAuthError("Strava returned no tokens") from error
