import pytest

from athlete.work import annotate, classify, ftp_on


ZONES = [
    {
        "sport": "DEFAULT",
        "zone1Floor": 100,
        "zone2Floor": 120,
        "zone3Floor": 140,
        "zone4Floor": 160,
        "zone5Floor": 175,
        "maxHeartRateUsed": 190,
    },
    {
        "sport": "CYCLING",
        "zone1Floor": 95,
        "zone2Floor": 115,
        "zone3Floor": 135,
        "zone4Floor": 155,
        "zone5Floor": 170,
        "maxHeartRateUsed": 188,
    },
]


def session(**values):
    return {"duration": 3600, "movingDuration": 3600, "type": "running", **values}


@pytest.mark.parametrize(
    "times, expected",
    [
        ([2400, 1000, 200, 0, 0], "recovery"),
        ([200, 2800, 500, 100, 0], "base"),
        ([100, 800, 2200, 400, 100], "tempo"),
        ([50, 400, 800, 2000, 350], "threshold"),
        ([50, 200, 400, 800, 2150], "vo2"),
    ],
)
def test_heart_rate_zones_decide_the_session(times, expected):
    # given
    activity = session(**{f"hrTimeInZone_{i}": times[i - 1] for i in range(1, 6)})

    # when
    kind = classify(activity, zones=ZONES)

    # then
    assert kind == expected


def test_a_short_hard_finish_in_zone_five_is_anaerobic():
    # given
    activity = session(duration=900, movingDuration=900, hrTimeInZone_1=200, hrTimeInZone_4=200, hrTimeInZone_5=500)

    # when
    kind = classify(activity)

    # then
    assert kind == "anaerobic"


@pytest.mark.parametrize(
    "watts, expected",
    [(120, "recovery"), (170, "base"), (210, "tempo"), (245, "threshold"), (280, "vo2"), (330, "anaerobic")],
)
def test_ride_power_against_ftp(watts, expected):
    # given
    activity = session(type="cycling", avgPower=watts - 5, normPower=watts)

    # when
    kind = classify(activity, ftp=250)

    # then
    assert kind == expected


def test_power_is_ignored_without_ftp_or_on_a_run():
    # given
    ride = session(type="cycling", avgPower=260, averageHR=None)
    run = session(type="running", avgPower=260, normPower=270)

    # then
    assert classify(ride) is None
    assert classify(run, ftp=250) is None


def test_short_rides_do_not_use_intensity_factor():
    # given
    activity = session(type="cycling", duration=300, movingDuration=300, normPower=260)

    # then
    assert classify(activity, ftp=250) is None


@pytest.mark.parametrize(
    "heart, expected",
    [(110, "recovery"), (130, "base"), (150, "tempo"), (168, "threshold"), (180, "vo2")],
)
def test_average_heart_rate_uses_the_athlete_zones(heart, expected):
    # given
    activity = session(averageHR=heart)

    # when
    kind = classify(activity, zones=ZONES)

    # then
    assert kind == expected


def test_cycling_zones_are_used_for_rides():
    # given
    activity = session(type="cycling", averageHR=118)

    # then
    assert classify(activity, zones=ZONES) == "base"
    assert classify(session(averageHR=118), zones=ZONES) == "recovery"


def test_known_max_heart_rate_is_used_when_zones_are_incomplete():
    # given
    activity = session(averageHR=145)
    zones = [{"sport": "DEFAULT", "zone1Floor": 99, "maxHeartRateUsed": 190}]

    # then
    assert classify(activity, zones=zones) == "base"


def test_session_max_heart_rate_is_not_treated_as_the_athlete_maximum():
    # given
    activity = session(averageHR=120, maxHR=140)

    # then
    assert classify(activity) is None


@pytest.mark.parametrize(
    "label, expected",
    [
        ("RECOVERY", "recovery"),
        ("AEROBIC_BASE", "base"),
        ("TEMPO", "tempo"),
        ("LACTATE_THRESHOLD", "threshold"),
        ("VO2MAX", "vo2"),
        ("ANAEROBIC_CAPACITY", "anaerobic"),
    ],
)
def test_garmin_training_effect_is_a_fallback(label, expected):
    # given
    activity = session(trainingEffectLabel=label)

    # then
    assert classify(activity) == expected


def test_missing_metrics_leave_the_session_unlabelled():
    # given
    activity = session(activityName="Zone 2-3 pyramid", activityTrainingLoad=80)

    # then
    assert classify(activity) is None
    assert classify(session(duration=60, movingDuration=60, averageHR=150), zones=ZONES) is None
    assert classify({"type": "running"}) is None


def test_partial_zone_time_falls_through_to_average_heart_rate():
    # given
    activity = session(averageHR=150, hrTimeInZone_2=90)

    # then
    assert classify(activity, zones=ZONES) == "tempo"


def test_ftp_comes_from_recent_power_then_the_saved_value():
    # given
    power = [{"day": "2026-12-01", "curve": {"1200": 260}}, {"day": "2026-01-01", "curve": {"1200": 400}}]

    # then
    assert ftp_on("2026-12-20", power, 200) == 247
    assert ftp_on("2026-12-20", [], 210) == 210
    assert ftp_on("2026-12-20", [], None) is None


def test_annotate_labels_each_activity_from_the_payload():
    # given
    data = {
        "ftp": 250,
        "zones": ZONES,
        "power": [{"id": 2, "day": "2026-12-20", "curve": {"1200": 260}}],
        "activities": [
            session(activityId=1, startTimeLocal="2026-12-21 08:00:00", averageHR=130),
            session(
                activityId=2,
                type="cycling",
                startTimeLocal="2026-12-20 08:00:00",
                avgPower=200,
                normPower=205,
            ),
            session(activityId=3, startTimeLocal="2026-12-19 08:00:00"),
        ],
    }

    # when
    annotate(data)

    # then
    assert [item["work"] for item in data["activities"]] == ["base", "tempo", None]
