import base64
import gzip
import json
from datetime import date

import pytest

from athlete.garmin import Garmin
from athlete.garmin_data import GarminData
from athlete.oauth import OAuthError
from athlete.strava_data import StravaData

USER = "google:1"
TODAY = date(2027, 1, 15)
G, S = GarminData.BASE, StravaData.BASE


@pytest.fixture
def ride():
    return {
        "id": 90,
        "name": "Lake ride",
        "sport_type": "Ride",
        "start_date": "2027-01-10T08:00:00Z",
        "start_date_local": "2027-01-10T09:00:00Z",
        "elapsed_time": 3600,
        "moving_time": 3600,
        "device_watts": True,
        "map": {"summary_polyline": "abc"},
    }


@pytest.fixture
def with_garmin(store, vault, post, fetch):
    store.put({"pk": f"USER#{USER}", "sk": "GARMIN"})
    vault.save(USER, "garmin", "key")
    post.answers[Garmin.TOKEN] = "garmin-token"
    fetch.answers |= {
        f"{G}/usersummary": {"data": [{"calendarDate": "2027-01-15", "movement": {"steps": {"value": 9000}}}]},
        f"{G}/hrv": {"hrvSummaries": [{"calendarDate": "2027-01-15", "lastNightAvg": 60, "baseline": None}]},
        f"{G}/metrics": [{"generic": {"calendarDate": "2027-01-14", "vo2MaxPreciseValue": 53.4}, "cycling": None}],
        f"{G}/weight": {"dailyWeightSummaries": [{"summaryDate": "2027-01-13", "latestWeight": {"weight": 80400}}]},
        f"{G}/biometric": [{"sport": "DEFAULT", "zone1Floor": 99}],
        f"{G}/sleep": [{"calendarDate": "2027-01-15", "sleepTimeSeconds": 28000, "deepSleepSeconds": 6000}],
        f"{G}/wellness": {"heartRateValues": [[1800000000000, 61], [1800000120000, None]]},
        f"{G}/activitylist": [],
    }


@pytest.fixture
def with_strava(store, clock, fetch, ride):
    store.put(
        {
            "pk": f"USER#{USER}",
            "sk": "STRAVA",
            "access_token": "access",
            "refresh_token": "refresh",
            "token_expires_at": clock.now + 9999,
        }
    )
    fetch.answers |= {
        f"{S}/athlete": {"ftp": 250, "weight": 80},
        f"{S}/athlete/activities": [ride],
        f"{S}/activities/90/streams": {
            "time": {"data": list(range(61))},
            "watts": {"data": [200] * 61},
            "latlng": {"data": [[46.123456, 7.123456]] * 61},
        },
        f"{S}/activities/90": {"device_name": "Edge", "device_watts": True, "laps": [{"name": "Lap 1"}]},
    }


@pytest.fixture
def run_all(sync):
    def run(**options):
        labels = []
        while True:
            step = sync.step(USER, TODAY, **options)
            if step["status"] != "working":
                return step, labels
            options = {}
            labels.append(step["label"])

    return run


def loaded(blobs):
    return blobs.get(USER, "data")


def test_a_first_load_brings_everything_together(with_garmin, with_strava, run_all, blobs, sync):
    # given
    assert not sync.ready(USER)

    # when
    end, labels = run_all()

    # then
    data = loaded(blobs)
    assert end["status"] == "done" and end["changed"] and end["problems"] == {}
    assert data["days"][-1]["steps"] == 9000 and data["days"][-1]["sleep"]["total"] == 28000
    assert (data["days"][-2]["vo2_run"], data["days"][-3]["weight"]) == (53.4, 80.4)
    assert data["days"][-1]["sleep"]["deep"] == 6000
    assert data["hr"]["2027-01-15"] == [[1800000000000, 61]]
    assert data["activities"][0]["strava"] == "Lake ride"
    assert data["power"][0]["curve"] == {"5": 200, "15": 200, "30": 200, "60": 200}
    assert sync.ready(USER) and len(labels) == 5


def test_fresh_data_is_not_fetched_again_unless_asked(with_strava, run_all, fetch):
    # given
    run_all()
    fetch.calls.clear()

    # when
    end, _ = run_all()
    quiet = len(fetch.calls)
    forced, _ = run_all(force=True)

    # then
    assert (end["changed"], quiet) == (False, 0)
    assert forced["changed"] is False and fetch.calls


def test_coming_back_later_brings_new_sessions_and_drops_deleted_ones(with_strava, run_all, fetch, blobs, clock, ride):
    # given
    run_all()
    clock.now += 3600
    fetch.answers[f"{S}/athlete/activities"] = [
        {**ride, "id": 91, "name": "Evening ride", "start_date": "2027-01-09T18:00:00Z", "device_watts": False}
    ]

    # when
    end, _ = run_all()

    # then
    assert end["changed"]
    assert [item["strava"] for item in loaded(blobs)["activities"]] == ["Evening ride"]


def test_health_saved_by_an_older_version_is_read_again_once(with_garmin, run_all, fetch, store, clock):
    # given
    run_all()
    saved = store.get(f"USER#{USER}", "SYNC")
    older = {key: value for key, value in json.loads(saved["state"]).items() if key != "health_version"}
    store.put({**saved, "state": json.dumps(older)})
    year = f"{G}/usersummary-service/v2/dailysummaries?startDate=2026-01-16"

    # when
    reads = []
    for _ in range(2):
        clock.now += 3600
        fetch.calls.clear()
        run_all()
        reads.append(any(url.startswith(year) for url in fetch.calls))

    # then
    assert reads == [True, False]


def test_reloading_activities_leaves_health_alone(with_garmin, with_strava, run_all, fetch):
    # given
    run_all()
    fetch.calls.clear()

    # when
    run_all(force=True, only="activities")

    # then
    assert not [url for url in fetch.calls if "/sleep-service" in url or "/usersummary-service" in url]
    assert [url for url in fetch.calls if "/activitylist-service" in url]


@pytest.mark.parametrize("status, problem", [(401, "reconnect"), (429, "later"), (500, "unavailable"), (None, "unavailable")])
def test_one_broken_account_does_not_block_the_other(with_garmin, with_strava, run_all, fetch, blobs, status, problem):
    # given
    fetch.answers[f"{G}/hrv"] = OAuthError("broken", status)

    # when
    end, _ = run_all()

    # then
    assert end["status"] == "done" and end["problems"] == {"garmin": problem}
    assert loaded(blobs)["activities"][0]["strava"] == "Lake ride"


def test_nothing_is_shown_when_nothing_could_be_loaded(with_garmin, run_all, fetch, sync):
    # given
    fetch.answers.clear()

    # when
    end, _ = run_all()

    # then
    assert end["status"] == "failed" and end["problems"] == {"garmin": "unavailable"}
    assert not sync.ready(USER)


def test_power_history_stops_before_the_strava_limit_and_resumes(with_strava, run_all, fetch, blobs, clock, ride):
    # given
    fetch.answers[f"{S}/athlete/activities"] = [{**ride, "id": 100 + i} for i in range(25)]
    fetch.answers[f"{S}/activities/1"] = fetch.answers[f"{S}/activities/90/streams"]
    fetch.headers = {"x-readratelimit-usage": "80,80", "x-readratelimit-limit": "100,1000"}

    # when
    first, _ = run_all()
    kept = len(blobs.get(USER, "strava-curves"))
    clock.now += 3600
    fetch.headers = {}
    second, _ = run_all()

    # then
    assert (first["problems"], kept) == ({"power": "later"}, 10)
    assert (second["problems"], len(blobs.get(USER, "strava-curves"))) == ({}, 25)


def test_two_tabs_do_not_load_at_the_same_time(with_strava, sync, store, clock):
    # given
    store.claim(f"USER#{USER}", "SYNC-LOCK", clock.now, 40)

    # when
    busy = sync.step(USER, TODAY)
    clock.now += 41
    later = sync.step(USER, TODAY)

    # then
    assert (busy["status"], later["status"]) == ("busy", "working")


def test_disconnecting_deletes_what_that_account_shared(with_garmin, with_strava, run_all, sync, signed_in, blobs, post):
    # given
    run_all()
    sync.activity(USER, 90)
    blobs.put("google:2", "strava-activities", {"activities": []})
    post.answers["https://www.strava.com/oauth/deauthorize"] = {}

    # when
    signed_in.post("/strava/disconnect")

    # then
    assert {key for key in blobs.files} == {
        (USER, "garmin-health"),
        (USER, "garmin-activities"),
        ("google:2", "strava-activities"),
    }


def test_the_page_follows_the_state_of_the_data(signed_in, with_strava, run_all):
    # given
    before = signed_in.get("/")["body"]

    # when
    run_all()

    # then
    assert "Loading your data" in before
    assert 'id="refresh"' in signed_in.get("/")["body"]


def test_an_activity_is_loaded_once_then_kept(signed_in, with_strava, run_all, fetch):
    # given
    run_all()
    fetch.calls.clear()

    # when
    first, second = signed_in.get("/api/activity/90"), signed_in.get("/api/activity/90")

    # then
    detail = json.loads(gzip.decompress(base64.b64decode(first["body"])))
    assert detail["stream"]["latlng"][0] == [46.12346, 7.12346] and detail["device"] == "Edge"
    assert first == second and len(fetch.calls) == 2


@pytest.mark.parametrize("path", ["/api/activity/91", "/api/activity/abc", "/api/activity/"])
def test_only_your_own_activities_can_be_opened(signed_in, with_strava, run_all, fetch, path):
    # given
    run_all()
    fetch.calls.clear()

    # when
    response = signed_in.get(path)

    # then
    assert response["statusCode"] == 404 and fetch.calls == []


@pytest.mark.parametrize("path", ["/api/data", "/api/activity/90"])
def test_data_is_only_for_the_person_signed_in(browser, signer, with_strava, run_all, path):
    # given
    run_all()
    anonymous = browser.get(path)["statusCode"]

    # when
    other = {"user_id": "google:2", "email": "other@example.com", "name": "Kim"}
    browser.cookies["__Host-athlete_session"] = signer.sign("session", other, 60)

    # then
    assert (anonymous, browser.get(path)["statusCode"]) == (401, 404)


def test_other_sites_cannot_start_a_refresh(signed_in, with_strava, fetch):
    # given
    form = {"day": "2027-01-15"}

    # when
    response = signed_in.post("/api/sync", form, origin="https://evil.example")

    # then
    assert response["statusCode"] == 403 and fetch.calls == []
