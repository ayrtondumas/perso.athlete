import pytest

from athlete.app import LOGIN_ATTEMPTS, LOGIN_WINDOW_SECONDS, SESSION_SECONDS
from conftest import query_of

PASSWORD = "correct horse battery"


@pytest.fixture
def with_password(signed_in):
    signed_in.post("/password", {"password": PASSWORD, "confirm": PASSWORD})
    signed_in.post("/logout")
    return signed_in


def test_google_sign_in_opens_the_home_page(browser, google_answer, post):
    # given
    start = query_of(browser.get("/auth/google"))
    google_answer(start["nonce"])

    # when
    response = browser.get("/auth/google/callback", code="abc", state=start["state"])

    # then
    assert response["headers"]["location"] == "/"
    assert "Hello Sam." in browser.get("/account")["body"]
    assert start["redirect_uri"] == "https://athlete.test/auth/google/callback"
    assert post.calls[0][1]["code_verifier"]
    assert all("Secure; HttpOnly; SameSite=Lax" in item for item in response["cookies"])


@pytest.mark.parametrize(
    "claims",
    [
        {"email_verified": False},
        {"aud": "another-app"},
        {"iss": "https://evil.example"},
        {"exp": 1},
        {"nonce": "another"},
    ],
)
def test_google_sign_in_refuses_bad_identities(browser, google_answer, claims):
    # given
    start = query_of(browser.get("/auth/google"))
    google_answer(**{"nonce": start["nonce"], **claims})

    # when
    response = browser.get("/auth/google/callback", code="abc", state=start["state"])

    # then
    assert response["headers"]["location"] == "/login?error=google"
    assert browser.get("/account")["headers"]["location"] == "/login"


def test_google_sign_in_refuses_a_foreign_state(browser, google_answer, post):
    # given
    start = query_of(browser.get("/auth/google"))
    google_answer(start["nonce"])

    # when
    response = browser.get("/auth/google/callback", code="abc", state="forged")

    # then
    assert response["headers"]["location"] == "/login?error=expired"
    assert post.calls == []


def test_password_sign_in_opens_the_same_account(with_password):
    # given
    form = {"email": " Owner@Example.com ", "password": PASSWORD}

    # when
    response = with_password.post("/login", form)

    # then
    assert response["headers"]["location"] == "/"
    assert "Hello Sam." in with_password.get("/account")["body"]


@pytest.mark.parametrize(
    "form",
    [
        {"email": "owner@example.com", "password": "wrong password!"},
        {"email": "friend@example.com", "password": PASSWORD},
        {"email": "stranger@example.com", "password": PASSWORD},
        {},
    ],
)
def test_password_sign_in_refuses_bad_credentials(with_password, form):
    # given
    with_password.cookies.clear()

    # when
    response = with_password.post("/login", form)

    # then
    assert response["statusCode"] == 401
    assert with_password.get("/account")["headers"]["location"] == "/login"


def test_password_sign_in_locks_then_reopens(with_password, clock):
    # given
    form = {"email": "owner@example.com", "password": PASSWORD}
    for _ in range(LOGIN_ATTEMPTS):
        with_password.post("/login", {**form, "password": "wrong password!"})

    # when
    locked = with_password.post("/login", form)
    clock.now += LOGIN_WINDOW_SECONDS
    reopened = with_password.post("/login", form)

    # then
    assert locked["statusCode"] == 429
    assert reopened["headers"]["location"] == "/"


@pytest.mark.parametrize("password, confirm", [("short", "short"), (PASSWORD, "different password")])
def test_weak_or_mistyped_passwords_are_not_saved(signed_in, store, password, confirm):
    # given
    form = {"password": password, "confirm": confirm}

    # when
    response = signed_in.post("/password", form)

    # then
    assert response["statusCode"] == 400
    assert store.items == {}


def test_password_is_stored_hashed(with_password, store):
    # given
    key = ("EMAIL#owner@example.com", "PASSWORD")

    # when
    record = store.get(*key)

    # then
    assert PASSWORD not in str(record)


def test_session_ends_when_it_expires(signed_in, clock):
    # given
    clock.now += SESSION_SECONDS

    # when
    response = signed_in.get("/account")

    # then
    assert response["headers"]["location"] == "/login"


def test_each_account_only_sees_its_own_data(signed_in, google_answer, store):
    # given
    store.put({"pk": "USER#google:1", "sk": "STRAVA", "athlete_name": "Owner Rider"})
    owner_page = signed_in.get("/account")["body"]
    signed_in.cookies.clear()
    start = query_of(signed_in.get("/auth/google"))
    google_answer(start["nonce"], sub="2", email="friend@example.com", given_name="Alex")
    signed_in.get("/auth/google/callback", code="abc", state=start["state"])

    # when
    friend_page = signed_in.get("/account")["body"]

    # then
    assert "Owner Rider" in owner_page
    assert "Hello Alex." in friend_page
    assert "Owner Rider" not in friend_page


def test_a_token_of_another_kind_is_not_a_session(browser, signer):
    # given
    browser.cookies["__Host-athlete_session"] = signer.sign("google", {"email": "owner@example.com"}, 60)

    # when
    response = browser.get("/account")

    # then
    assert response["headers"]["location"] == "/login"


@pytest.mark.parametrize("token", ["", "x", "x.y", "é.é"])
def test_malformed_sessions_are_refused(browser, token):
    # given
    browser.cookies["__Host-athlete_session"] = token

    # when
    response = browser.get("/account")

    # then
    assert response["headers"]["location"] == "/login"
