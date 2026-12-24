from datetime import date

import pytest

from athlete.merge import build, merge_activities


@pytest.fixture
def garmin_run():
    return {
        "activityId": 1,
        "activityName": "Town Running",
        "startTimeLocal": "2027-01-10 09:00:00",
        "startTimeGMT": "2027-01-10 08:00:00",
        "duration": 3600,
        "averageHR": 150,
        "activityTrainingLoad": 100.0,
        "type": "running",
    }


@pytest.fixture
def strava_session():
    def session(sid=90, start="2027-01-10T08:01:00Z", **values):
        return {
            "id": sid,
            "name": "Morning run",
            "sport_type": "Run",
            "start_date": start,
            "start_date_local": start,
            "elapsed_time": 3600,
            "moving_time": 3500,
            "suffer_score": 50,
            "average_heartrate": 150,
            "line": "abc",
            **values,
        }

    return session


def test_a_session_on_both_is_counted_once(garmin_run, strava_session):
    # given
    recorded_twice = strava_session()

    # when
    merged = merge_activities([garmin_run], [recorded_twice])

    # then
    assert [(item["activityId"], item["strava"], item["sid"], item["line"]) for item in merged] == [
        (1, "Morning run", 90, "abc")
    ]


def test_a_session_only_on_strava_is_added_with_an_estimated_load(garmin_run, strava_session):
    # given
    indoor = strava_session(91, "2027-01-11T18:00:00Z", sport_type="VirtualRide")

    # when
    merged = merge_activities([garmin_run], [indoor])

    # then
    assert [item["activityId"] for item in merged] == [91, 1]
    assert (merged[0]["source"], merged[0]["type"], merged[0]["activityTrainingLoad"]) == ("strava", "virtual_ride", 85.0)


@pytest.mark.parametrize(
    "values",
    [
        {"start": "2027-01-10T08:20:00Z", "elapsed_time": 1800},
        {"start": "2027-01-12T08:00:00Z", "moving_time": 120},
        {"start": "2020-01-01T08:00:00Z"},
    ],
)
def test_overlapping_tiny_and_older_sessions_are_left_out(garmin_run, strava_session, values):
    # given
    unwanted = strava_session(92, **values)

    # when
    merged = merge_activities([garmin_run], [unwanted])

    # then
    assert [item["activityId"] for item in merged] == [1]


def test_strava_alone_is_enough(strava_session):
    # given
    strava = {"activities": [strava_session()], "ftp": 250, "weight": 70}

    # when
    data = build(date(2027, 1, 15), {}, [], strava, {"90": {"5": 600}})

    # then
    assert len(data["days"]) == 365 and data["days"][-1] == {"d": "2027-01-15"}
    assert data["power"] == [{"id": 90, "day": "2027-01-10", "curve": {"5": 600}}]
    assert (data["ftp"], data["zones"]) == (250, [])
    assert data["activities"][0]["work"] is None
