import json

import pytest

from athlete.oauth import OAuthError
from conftest import OWNER, query_of

USER = OWNER["user_id"]
KEY = (f"USER#{USER}", "STRAVA")
READ = "read,activity:read_all,profile:read_all"
FORM = {"id": "90", "name": "  Sunset\n ride "}


@pytest.fixture
def saved(store, blobs, clock):
    store.put(
        {
            "pk": KEY[0],
            "sk": KEY[1],
            "access_token": "access",
            "refresh_token": "refresh",
            "token_expires_at": clock.now + 9999,
            "athlete_id": 7,
            "athlete_name": "Sam",
            "can_edit": True,
        }
    )
    blobs.put(USER, "strava-activities", {"activities": [{"id": 90, "name": "Ride"}, {"id": 91, "name": "Run"}]})
    blobs.put(
        USER,
        "data",
        {
            "activities": [
                {"activityId": 1, "sid": 90, "activityName": "Fribourg Cycling", "strava": "Ride"},
                {"activityId": 91, "sid": 91, "source": "strava", "activityName": "Run", "strava": "Run"},
            ]
        },
    )


def names(blobs):
    return [(item["activityName"], item["strava"]) for item in blobs.get(USER, "data")["activities"]]


def test_a_new_name_is_saved_on_strava_and_here(signed_in, saved, put, blobs, store):
    # when
    response = signed_in.post("/api/rename", FORM)

    # then
    assert (response["statusCode"], json.loads(response["body"])) == (200, {"name": "Sunset ride"})
    assert put.calls == [("https://www.strava.com/api/v3/activities/90", "access", {"name": "Sunset ride"})]
    assert names(blobs) == [("Fribourg Cycling", "Sunset ride"), ("Run", "Run")]
    assert [item["name"] for item in blobs.get(USER, "strava-activities")["activities"]] == ["Sunset ride", "Run"]
    assert store.get(KEY[0], "SYNC-LOCK") is None


def test_an_activity_only_on_strava_changes_both_names(signed_in, saved, blobs):
    # when
    signed_in.post("/api/rename", {"id": "91", "name": "Intervals"})

    # then
    assert names(blobs)[1] == ("Intervals", "Intervals")


@pytest.mark.parametrize(
    "form, status, error",
    [
        ({"id": "90", "name": "  "}, 400, "name"),
        ({"id": "90", "name": "x" * 256}, 400, "name"),
        ({"id": "12", "name": "Mine?"}, 404, "unknown"),
        ({"id": "../9", "name": "Mine?"}, 404, "unknown"),
    ],
)
def test_bad_requests_never_reach_strava(signed_in, saved, put, form, status, error):
    # when
    response = signed_in.post("/api/rename", form)

    # then
    assert (response["statusCode"], json.loads(response["body"])["error"]) == (status, error)
    assert put.calls == []


@pytest.mark.parametrize("failure, status, error", [(401, 403, "permission"), (429, 503, "later"), (500, 503, "unavailable")])
def test_the_old_name_stays_when_strava_refuses(signed_in, saved, put, blobs, store, failure, status, error):
    # given
    put.answer = OAuthError("refused", failure)

    # when
    response = signed_in.post("/api/rename", FORM)

    # then
    assert (response["statusCode"], json.loads(response["body"])["error"]) == (status, error)
    assert names(blobs)[0] == ("Fribourg Cycling", "Ride")
    assert store.get(KEY[0], "SYNC-LOCK") is None


def test_read_only_access_cannot_rename(signed_in, saved, put, store):
    # given
    store.get(*KEY)["can_edit"] = False

    # when
    response = signed_in.post("/api/rename", FORM)

    # then
    assert response["statusCode"] == 403 and put.calls == []


def test_renaming_waits_for_a_refresh_to_finish(signed_in, saved, put, store, clock):
    # given
    store.claim(KEY[0], "SYNC-LOCK", clock.now, 40)

    # when
    response = signed_in.post("/api/rename", FORM)

    # then
    assert response["statusCode"] == 409 and put.calls == []
    assert store.get(KEY[0], "SYNC-LOCK") is not None


def test_other_sites_and_strangers_cannot_rename(browser, signed_in, saved, put):
    # when
    foreign = signed_in.post("/api/rename", FORM, origin="https://evil.example")
    browser.cookies.clear()
    stranger = browser.post("/api/rename", FORM)

    # then
    assert (foreign["statusCode"], stranger["statusCode"]) == (403, 401)
    assert put.calls == []


@pytest.mark.parametrize("scope, can_edit", [(f"{READ},activity:write", True), (READ, False)])
def test_allowing_renaming_keeps_the_loaded_data(signed_in, saved, strava_answer, store, blobs, scope, can_edit):
    # given
    start = query_of(signed_in.get("/strava/connect"))

    # when
    signed_in.get("/strava/callback", code="abc", state=start["state"], scope=scope)

    # then
    assert "activity:write" in start["scope"].split(",")
    assert store.get(*KEY)["can_edit"] is can_edit
    assert blobs.get(USER, "data") is not None
    assert ("Allow renaming" in signed_in.get("/account")["body"]) is not can_edit
