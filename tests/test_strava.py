import pytest

from athlete.oauth import OAuthError, Strava
from conftest import query_of

KEY = ("USER#google:1", "STRAVA")
SCOPE = "read,activity:read_all,profile:read_all"


@pytest.fixture
def connected(signed_in, strava_answer):
    start = query_of(signed_in.get("/strava/connect"))
    signed_in.get("/strava/callback", code="abc", state=start["state"], scope=SCOPE)
    return signed_in


def test_connecting_saves_the_tokens_and_shows_the_athlete(connected, store):
    # given
    saved = store.get(*KEY)

    # when
    body = connected.get("/account")["body"]

    # then
    assert (saved["access_token"], saved["refresh_token"]) == ("access-1", "refresh-1")
    assert "Sam &lt;b&gt;Rider&lt;/b&gt;" in body
    assert "access-1" not in body and "refresh-1" not in body


@pytest.mark.parametrize(
    "query, notice",
    [
        ({"code": "abc", "scope": SCOPE, "state": "forged"}, "strava-expired"),
        ({"error": "access_denied"}, "strava-cancelled"),
        ({"code": "abc", "scope": "read"}, "strava-scope"),
    ],
)
def test_incomplete_connections_are_refused(signed_in, store, strava_answer, query, notice):
    # given
    start = query_of(signed_in.get("/strava/connect"))

    # when
    response = signed_in.get("/strava/callback", **{"state": start["state"], **query})

    # then
    assert response["headers"]["location"] == f"/account?notice={notice}"
    assert store.items == {}


def test_a_strava_failure_is_reported(signed_in, store):
    # given
    start = query_of(signed_in.get("/strava/connect"))

    # when
    response = signed_in.get("/strava/callback", code="abc", state=start["state"], scope=SCOPE)

    # then
    assert response["headers"]["location"] == "/account?notice=strava-failed"
    assert store.items == {}


def test_disconnecting_revokes_access_with_a_fresh_token(connected, store, post, clock):
    # given
    clock.now += 21600
    post.answers[Strava.TOKEN] = {"access_token": "access-2", "refresh_token": "refresh-2", "expires_at": clock.now + 21600}

    # when
    response = connected.post("/strava/disconnect")

    # then
    assert response["headers"]["location"] == "/account?notice=strava-disconnected"
    assert post.calls[-1] == (Strava.DEAUTHORIZE, {"access_token": "access-2"})
    assert store.get(*KEY) is None


@pytest.mark.parametrize("status, kept", [(401, False), (500, True)])
def test_disconnecting_handles_strava_errors(connected, store, post, status, kept):
    # given
    post.answers[Strava.DEAUTHORIZE] = OAuthError("refused", status)

    # when
    connected.post("/strava/disconnect")

    # then
    assert (store.get(*KEY) is not None) is kept


@pytest.mark.parametrize("path", ["/strava/connect", "/strava/callback", "/password", "/account"])
def test_private_pages_need_a_session(browser, path):
    # given
    browser.cookies.clear()

    # when
    response = browser.get(path)

    # then
    assert response["headers"]["location"] == "/login"
