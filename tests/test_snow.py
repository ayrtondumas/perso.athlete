import gzip
import json

from athlete.app import SESSION_SECONDS, App
from athlete.oauth import Google
from athlete.plans import Plans
from athlete.snow import NIVO, SLF, Snow
from conftest import BASE_URL, OWNER, Browser


def slf_answers():
    return {
        f"{SLF}/imis/stations": [
            {"code": "JAU2", "label": "Fochsen", "lon": 7.28, "lat": 46.66, "elevation": 1707},
            {"code": "OLD1", "label": "Old station", "lon": 7.3, "lat": 46.6, "elevation": 2100},
        ],
        f"{SLF}/imis/measurements": [
            {"station_code": "JAU2", "measure_date": "2027-01-15T07:30:00Z", "HS": 98.9},
            {"station_code": "OLD1", "measure_date": "2027-01-15T03:00:00Z", "HS": 80},
        ],
        f"{SLF}/study-plot/stations": [
            {"code": "1JA0", "label": "Jaunpass", "lon": 7.33, "lat": 46.58, "elevation": 1520}
        ],
        f"{SLF}/study-plot/measurements": [
            {"station_code": "1JA0", "measure_date": "2027-01-15T06:00:00Z", "HS": 12}
        ],
    }


def test_slf_snow_keeps_fresh_depth_and_hides_stale_or_missing(clock):
    # given
    clock.now = 1_800_000_000  # 2027-01-15 08:00 UTC
    snow = Snow(slf_answers().__getitem__, clock)

    # when
    data = snow.stations()
    by_name = {feature["properties"]["name"]: feature["properties"] for feature in data["features"]}

    # then
    assert by_name["Fochsen"]["value"] == 99 and by_name["Fochsen"]["missing"] is False
    assert by_name["Old station"]["missing"] is True and by_name["Old station"]["value"] is None
    assert by_name["Jaunpass"]["value"] == 12 and by_name["Jaunpass"]["altitude"] == 1520


def nivo_file():
    rows = [
        "lat;lon;geo_id_wmo;Altitude;name;validity_time;ht_neige",
        "45.9237;6.8694;7499;1043;CHAMONIX-OBS;2027-01-14T07:10:00Z;0.08",
        "45.9625;6.8892;7470;1850;LA FLEGERE;2027-01-15T07:55:00Z;1.00",
        "45.9800;6.9000;7393;2196;LE TOUR BALME;2027-01-15T07:54:00Z;",
        "45.9000;6.8000;7000;1800;OLD NIVO;2027-01-12T07:00:00Z;0.40",
    ]
    return gzip.compress("\n".join(rows).encode())


def test_french_nivo_snow_converts_metres_and_hides_stale_or_missing(clock):
    # given
    clock.now = 1_800_000_000  # 2027-01-15 08:00 UTC
    files = {NIVO.format(year=2027): nivo_file()}
    snow = Snow(slf_answers().__getitem__, clock, files.__getitem__)

    # when
    data = snow.stations()
    by_name = {feature["properties"]["name"]: feature["properties"] for feature in data["features"]}

    # then
    assert by_name["LA FLEGERE"]["value"] == 100 and by_name["LA FLEGERE"]["altitude"] == 1850
    assert by_name["LE TOUR BALME"]["missing"] is True
    assert by_name["OLD NIVO"]["missing"] is True
    assert by_name["CHAMONIX-OBS"]["value"] == 8 and by_name["CHAMONIX-OBS"]["missing"] is False


def test_snow_api_is_public_and_returns_slf_stations(
    store, signer, post, parameters, clock, garmin, strava, sync, blobs
):
    # given
    clock.now = 1_800_000_000
    google = Google(parameters.__getitem__, f"{BASE_URL}/auth/google/callback", clock, post)
    app = App(
        BASE_URL,
        store,
        signer,
        google,
        strava,
        garmin,
        sync,
        Plans(blobs),
        clock,
        Snow(slf_answers().__getitem__, clock, {NIVO.format(year=2027): nivo_file()}.__getitem__),
    )
    guest, user = Browser(app), Browser(app)
    user.cookies["__Host-athlete_session"] = signer.sign("session", OWNER, SESSION_SECONDS)

    # when
    anonymous = guest.get("/api/snow")
    signed = user.get("/api/snow")
    body = json.loads(anonymous["body"])

    # then
    assert anonymous["statusCode"] == 200
    assert signed["statusCode"] == 200
    assert json.loads(signed["body"])["features"]
    names = {feature["properties"]["name"] for feature in body["features"]}
    assert "Fochsen" in names and "LA FLEGERE" in names
    assert next(feature["properties"]["value"] for feature in body["features"] if feature["properties"]["name"] == "LA FLEGERE") == 100
