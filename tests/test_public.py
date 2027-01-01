import json
from pathlib import Path

import pytest

from athlete.app import SNOW_ATTEMPTS, SNOW_WINDOW_SECONDS

ROOT = Path(__file__).resolve().parents[1]


PRIVATE_PAGES = ["/account", "/password", "/strava/connect", "/strava/callback"]
PRIVATE_APIS = [
    ("GET", "/api/data"),
    ("POST", "/api/sync"),
    ("POST", "/api/rename"),
    ("GET", "/api/plans"),
    ("POST", "/api/plans"),
    ("POST", "/api/plans/delete"),
    ("GET", "/api/activity/90"),
]


def test_anonymous_home_is_the_public_map(browser):
    # given
    browser.cookies.clear()

    # when
    response = browser.get("/")

    # then
    assert response["statusCode"] == 200
    assert "data-guest" in response["body"]
    assert "guest.js" in response["body"]
    assert "sky.js" not in response["body"]
    assert "/api/data" not in response["body"]


def test_signed_in_home_is_not_the_guest_map(signed_in):
    # given
    path = "/"

    # when
    response = signed_in.get(path)

    # then
    assert response["statusCode"] in (200, 303)
    if response["statusCode"] == 200:
        assert "data-guest" not in response["body"]
        assert "sky.js" in response["body"] or "loading.js" in response["body"]


@pytest.mark.parametrize("path", PRIVATE_PAGES)
def test_private_pages_still_need_a_session(browser, path):
    # given
    browser.cookies.clear()

    # when
    response = browser.get(path)

    # then
    assert response["headers"]["location"] == "/login"


@pytest.mark.parametrize("method, path", PRIVATE_APIS)
def test_private_apis_reject_anonymous_requests(browser, method, path):
    # given
    browser.cookies.clear()

    # when
    response = browser.request(method, path, {"id": "90", "name": "Nope", "plan": "{}"})

    # then
    assert response["statusCode"] == 401
    assert json.loads(response["body"]) == {"error": "signed out"}


def test_anonymous_snow_is_public_and_cached(browser):
    # given
    browser.cookies.clear()

    # when
    response = browser.get("/api/snow")

    # then
    assert response["statusCode"] == 200
    assert response["headers"]["cache-control"] == "public, max-age=300"
    assert json.loads(response["body"])["type"] == "FeatureCollection"


def test_snow_is_rate_limited_per_address(browser, clock):
    # given
    browser.cookies.clear()
    for _ in range(SNOW_ATTEMPTS):
        assert browser.get("/api/snow")["statusCode"] == 200

    # when
    blocked = browser.get("/api/snow")
    other = browser.request("GET", "/api/snow", ip="203.0.113.11")
    clock.now += SNOW_WINDOW_SECONDS
    reopened = browser.get("/api/snow")

    # then
    assert blocked["statusCode"] == 429
    assert other["statusCode"] == 200
    assert reopened["statusCode"] == 200


def test_anonymous_plans_are_not_stored_on_the_account(browser, blobs, route_plan):
    # given
    browser.cookies.clear()

    # when
    listed = browser.get("/api/plans")
    saved = browser.post("/api/plans", {"plan": json.dumps(route_plan)})

    # then
    assert listed["statusCode"] == 401 and saved["statusCode"] == 401
    assert blobs.files == {}


def test_guest_map_keeps_routes_on_the_device():
    guest = (ROOT / "web" / "guest.js").read_text()
    plan = (ROOT / "web" / "plan.js").read_text()
    lib = (ROOT / "web" / "lib.js").read_text()

    assert "data-guest" in lib
    assert "/api/data" in lib
    assert "openMap" in guest
    assert "Sign in to see this" in guest
    assert "athlete-plans" in plan
    assert "Saved on this device." in plan
    assert "Sign in" in plan and "sync across devices" in plan
    assert "Import into your account" in plan
    assert "classList.remove('mapfull'" in plan


@pytest.fixture
def route_plan():
    return {
        "id": "3f1c2b1a-0000-4000-8000-123456789abc",
        "name": "Lake loop",
        "kind": "hike",
        "points": [{"at": [7.5, 46.1]}, {"at": [7.6, 46.2], "direct": True}],
        "distance": 5200,
        "up": 310,
        "line": "_p~iF~ps|U_ulLnnqC",
    }
