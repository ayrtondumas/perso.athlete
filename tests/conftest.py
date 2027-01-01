import gzip
import json
from urllib.parse import parse_qs, urlencode, urlparse

import pytest

from athlete.app import SESSION_SECONDS, App
from athlete.garmin import Garmin
from athlete.garmin_data import GarminData
from athlete.oauth import Google, OAuthError, Strava
from athlete.plans import Plans
from athlete.security import Signer, encode
from athlete.strava_data import StravaData
from athlete.sync import Sync

BASE_URL = "https://athlete.test"
OWNER = {"user_id": "google:1", "email": "owner@example.com", "name": "Sam"}


class FakeClock:
    def __init__(self):
        self.now = 1_800_000_000

    def __call__(self):
        return self.now


class FakeStore:
    def __init__(self):
        self.items = {}

    def get(self, pk, sk):
        return self.items.get((pk, sk))

    def put(self, item):
        self.items[item["pk"], item["sk"]] = item

    def delete(self, pk, sk):
        self.items.pop((pk, sk), None)

    def increment(self, pk, sk, ttl):
        item = self.items.setdefault((pk, sk), {"count": 0, "ttl": ttl})
        item["count"] += 1
        return item["count"]

    def claim(self, pk, sk, now, seconds):
        if self.items.get((pk, sk), {"until": 0})["until"] > now:
            return False
        self.items[pk, sk] = {"pk": pk, "sk": sk, "until": now + seconds}
        return True


class FakeBlobs:
    def __init__(self):
        self.files = {}

    def put(self, user_id, name, value):
        self.files[user_id, name] = gzip.compress(json.dumps(value).encode())
        return self.files[user_id, name]

    def raw(self, user_id, name):
        return self.files.get((user_id, name))

    def get(self, user_id, name, default=None):
        body = self.raw(user_id, name)
        return json.loads(gzip.decompress(body)) if body else default

    def clear(self, user_id, prefix):
        self.files = {key: body for key, body in self.files.items() if key[0] != user_id or not key[1].startswith(prefix)}


class FakeFetch:
    """Answers by the start of the address; the longest match wins."""

    def __init__(self):
        self.calls = []
        self.answers = {}
        self.headers = {}

    def __call__(self, url, token):
        self.calls.append(url)
        match = max((start for start in self.answers if url.startswith(start)), key=len, default=None)
        answer = self.answers.get(match, OAuthError("no answer", 404))
        if isinstance(answer, Exception):
            raise answer
        return answer, self.headers


class FakePut:
    def __init__(self):
        self.calls = []
        self.answer = {}

    def __call__(self, url, token, fields):
        self.calls.append((url, token, fields))
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


class FakePost:
    def __init__(self):
        self.calls = []
        self.answers = {}

    def __call__(self, url, fields):
        self.calls.append((url, fields))
        answer = self.answers.get(url, OAuthError("no answer"))
        if isinstance(answer, Exception):
            raise answer
        return answer


class FakeVault:
    def __init__(self):
        self.values = {}

    def save(self, user_id, name, value):
        self.values[user_id, name] = value

    def read(self, user_id, name):
        return self.values.get((user_id, name))

    def delete(self, user_id, name):
        self.values.pop((user_id, name), None)


class Browser:
    def __init__(self, app):
        self._app = app
        self.cookies = {}

    def request(self, method, path, form=None, origin=BASE_URL, ip="203.0.113.10", **query):
        response = self._app.handle(
            {
                "requestContext": {"http": {"method": method, "path": path, "sourceIp": ip}},
                "headers": {"Origin": origin} if method == "POST" and origin else {},
                "cookies": [f"{name}={value}" for name, value in self.cookies.items()],
                "rawQueryString": urlencode(query),
                "body": urlencode(form or {}),
            }
        )
        for item in response.get("cookies", []):
            name, value = item.split(";")[0].split("=", 1)
            self.cookies[name] = value
        return response

    def get(self, path, **query):
        return self.request("GET", path, **query)

    def post(self, path, form=None, **options):
        return self.request("POST", path, form, **options)


def query_of(response):
    return {key: values[0] for key, values in parse_qs(urlparse(response["headers"]["location"]).query).items()}


@pytest.fixture
def clock():
    return FakeClock()


@pytest.fixture
def store():
    return FakeStore()


@pytest.fixture
def post():
    return FakePost()


@pytest.fixture
def vault():
    return FakeVault()


@pytest.fixture
def parameters():
    values = {
        "/clients/google/client_id": "google-id",
        "/clients/google/secret": "google-secret",
        "/clients/strava/client_id": "42",
        "/clients/strava/secret": "strava-secret",
    }
    return values


@pytest.fixture
def signer(clock):
    return Signer(lambda: "session-secret", clock)


@pytest.fixture
def blobs():
    return FakeBlobs()


@pytest.fixture
def fetch():
    return FakeFetch()


@pytest.fixture
def put():
    return FakePut()


@pytest.fixture
def garmin(vault, clock, post):
    return Garmin(vault, clock, post)


@pytest.fixture
def strava(parameters, clock, post):
    return Strava(parameters.__getitem__, f"{BASE_URL}/strava/callback", clock, post)


@pytest.fixture
def sync(store, blobs, garmin, strava, fetch, put, clock):
    return Sync(store, blobs, garmin, GarminData(fetch), strava, StravaData(fetch, put), clock)


@pytest.fixture
def browser(store, signer, post, parameters, clock, garmin, strava, sync, blobs):
    google = Google(parameters.__getitem__, f"{BASE_URL}/auth/google/callback", clock, post)
    return Browser(App(BASE_URL, store, signer, google, strava, garmin, sync, Plans(blobs), clock))


@pytest.fixture
def signed_in(browser, signer):
    browser.cookies["__Host-athlete_session"] = signer.sign("session", OWNER, SESSION_SECONDS)
    return browser


@pytest.fixture
def google_answer(post, clock):
    def answer(nonce, **claims):
        payload = {
            "iss": "https://accounts.google.com",
            "aud": "google-id",
            "exp": clock.now + 3600,
            "nonce": nonce,
            "sub": "1",
            "email": "owner@example.com",
            "email_verified": True,
            "given_name": "Sam",
            **claims,
        }
        post.answers[Google.TOKEN] = {"id_token": f"header.{encode(json.dumps(payload).encode())}.signature"}

    return answer


@pytest.fixture
def strava_answer(post, clock):
    post.answers[Strava.TOKEN] = {
        "access_token": "access-1",
        "refresh_token": "refresh-1",
        "expires_at": clock.now + 21600,
        "athlete": {"id": 7, "firstname": "Sam", "lastname": "<b>Rider</b>"},
    }
    post.answers[Strava.DEAUTHORIZE] = {}
    return post.answers
