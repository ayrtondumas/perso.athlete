import pytest

from athlete.garmin import Garmin
from athlete.oauth import OAuthError

KEY = "garmin-personal-key"
RECORD = ("USER#google:1", "GARMIN")


@pytest.fixture
def connected(signed_in, post):
    post.answers[Garmin.TOKEN] = "garmin-token"
    signed_in.post("/garmin/connect", {"api_key": f" {KEY}\n"})
    return signed_in


def test_a_valid_key_is_saved_for_the_signed_in_account_only(connected, vault, store, post):
    # given
    calls = post.calls

    # when
    body = connected.get("/account")["body"]

    # then
    assert calls == [(Garmin.TOKEN, KEY)]
    assert vault.values == {("google:1", "garmin"): KEY}
    assert 'action="/garmin/disconnect"' in body
    assert KEY not in body and KEY not in str(store.items)


@pytest.mark.parametrize(
    "status, notice", [(401, "garmin-key"), (403, "garmin-key"), (500, "garmin-failed"), (None, "garmin-failed")]
)
def test_a_refused_key_is_not_saved(signed_in, vault, store, post, status, notice):
    # given
    post.answers[Garmin.TOKEN] = OAuthError("refused", status)

    # when
    response = signed_in.post("/garmin/connect", {"api_key": KEY})

    # then
    assert response["headers"]["location"] == f"/account?notice={notice}"
    assert vault.values == {} and store.items == {}


@pytest.mark.parametrize("key", ["", "short", "two words here", "line\r\nX-Header: 1", "clé-personnelle", "x" * 2049])
def test_a_malformed_key_never_leaves_the_app(signed_in, vault, post, key):
    # given
    form = {"api_key": key}

    # when
    response = signed_in.post("/garmin/connect", form)

    # then
    assert response["headers"]["location"] == "/account?notice=garmin-key"
    assert post.calls == [] and vault.values == {}


def test_disconnecting_deletes_the_key(connected, vault, store):
    # given
    assert store.get(*RECORD)

    # when
    response = connected.post("/garmin/disconnect")

    # then
    assert response["headers"]["location"] == "/account?notice=garmin-disconnected"
    assert vault.values == {} and store.get(*RECORD) is None


def test_connecting_needs_a_session(browser, vault, post):
    # given
    form = {"api_key": KEY}

    # when
    response = browser.post("/garmin/connect", form)

    # then
    assert response["headers"]["location"] == "/login"
    assert post.calls == [] and vault.values == {}
