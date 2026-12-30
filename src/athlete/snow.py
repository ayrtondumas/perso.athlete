import csv
import gzip
import io
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

SLF = "https://measurement-api.slf.ch/public/api"
NIVO = "https://meteofrance.s3.sbg.io.cloud.ovh.net/data/OBS/NIVOSE/nivo_{year}.csv.gz"
STALE_IMIS = timedelta(minutes=210)
STALE_PLOT = timedelta(hours=36)
STALE_NIVO = timedelta(hours=48)
HOLD = 10 * 60


def get_json(url: str):
    request = Request(url, headers={"accept": "application/json", "user-agent": "athlete.tonton.company"})
    with urlopen(request, timeout=20) as response:
        return json.loads(response.read())


def get_bytes(url: str) -> bytes:
    request = Request(url, headers={"user-agent": "athlete.tonton.company"})
    with urlopen(request, timeout=20) as response:
        return response.read()


def _when(value: str | None) -> datetime | None:
    if not value:
        return None
    text = value.replace("Z", "+00:00")
    if "T" in text and "+" not in text[10:] and not text.endswith("+00:00"):
        text += "+00:00"
    try:
        stamp = datetime.fromisoformat(text)
    except ValueError:
        return None
    return stamp if stamp.tzinfo else stamp.replace(tzinfo=UTC)


def _latest(rows: list[dict]) -> dict[str, dict]:
    latest = {}
    for row in rows or []:
        code, stamp = row.get("station_code"), _when(row.get("measure_date"))
        if not code or stamp is None or row.get("HS") is None:
            continue
        previous = latest.get(code)
        if previous is None or stamp > previous["_stamp"]:
            latest[code] = {**row, "_stamp": stamp}
    return latest


def _depth(value) -> int | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number < 0 or number >= 1000:
        return None
    return round(number)


def _nivo_rows(raw: bytes) -> list[dict]:
    text = gzip.decompress(raw).decode("utf-8", "replace")
    return list(csv.DictReader(io.StringIO(text), delimiter=";"))


def _nivo_depth(value) -> int | None:
    try:
        metres = float(value)
    except (TypeError, ValueError):
        return None
    if metres < 0 or metres >= 10:
        return None
    return round(metres * 100)


class Snow:
    """SLF and Météo-France mountain snow depths, compacted for the ski map."""

    def __init__(self, fetch=get_json, clock=None, fetch_bytes=get_bytes):
        self._fetch = fetch
        self._fetch_bytes = fetch_bytes
        self._clock = clock or (lambda: datetime.now(UTC).timestamp())
        self._cached = None
        self._loaded = 0.0

    def stations(self) -> dict:
        now = self._clock()
        if self._cached and now - self._loaded < HOLD:
            return self._cached
        urls = [
            f"{SLF}/imis/stations",
            f"{SLF}/imis/measurements",
            f"{SLF}/study-plot/stations",
            f"{SLF}/study-plot/measurements",
        ]
        with ThreadPoolExecutor(5) as pool:
            slf = pool.map(self._fetch, urls)
            french = pool.submit(self._french, datetime.fromtimestamp(now, UTC))
            imis, measurements, plots, plot_measurements = list(slf)
            try:
                nivo = french.result()
            except (HTTPError, URLError, TimeoutError, ValueError, OSError, gzip.BadGzipFile):
                nivo = []
        now_at = datetime.fromtimestamp(now, UTC)
        features = [
            *self._features(imis, _latest(measurements), "imis", STALE_IMIS, now_at),
            *self._features(plots, _latest(plot_measurements), "plot", STALE_PLOT, now_at),
            *nivo,
        ]
        times = [feature["properties"]["at"] for feature in features if feature["properties"]["at"]]
        self._cached = {"type": "FeatureCollection", "features": features, "when": max(times) if times else None}
        self._loaded = now
        return self._cached

    def _french(self, now_at: datetime) -> list[dict]:
        raw = None
        for year in (now_at.year, now_at.year - 1):
            try:
                raw = self._fetch_bytes(NIVO.format(year=year))
                break
            except HTTPError as error:
                if error.code != 404:
                    raise
        if not raw:
            return []
        latest = {}
        for row in _nivo_rows(raw):
            code, stamp = row.get("geo_id_wmo"), _when(row.get("validity_time") or row.get("insert_time"))
            if not code or stamp is None:
                continue
            previous = latest.get(code)
            if previous is None or stamp > previous[0]:
                latest[code] = (stamp, row)
        features = []
        for code, (stamp, row) in latest.items():
            try:
                lon, lat = float(row["lon"]), float(row["lat"])
            except (KeyError, TypeError, ValueError):
                continue
            depth = _nivo_depth(row.get("ht_neige"))
            gone = depth is None or now_at - stamp > STALE_NIVO
            altitude = row.get("Altitude")
            try:
                altitude = round(float(altitude))
            except (TypeError, ValueError):
                altitude = None
            features.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [lon, lat]},
                    "properties": {
                        "name": row.get("name") or code,
                        "value": None if gone else depth,
                        "missing": gone,
                        "altitude": altitude,
                        "at": None if gone else stamp.isoformat().replace("+00:00", "Z"),
                        "kind": "nivo",
                        "source": "meteofrance",
                        "label": "no data" if gone else f"{depth} cm",
                    },
                }
            )
        return features

    def _features(self, stations, latest, kind, stale, now_at):
        features = []
        for station in stations or []:
            code = station.get("code")
            lon, lat = station.get("lon"), station.get("lat")
            if not code or lon is None or lat is None:
                continue
            reading = latest.get(code)
            depth = _depth(reading.get("HS") if reading else None)
            stamp = reading["_stamp"] if reading else None
            gone = depth is None or stamp is None or now_at - stamp > stale
            altitude = station.get("elevation")
            features.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [lon, lat]},
                    "properties": {
                        "name": station.get("label") or code,
                        "value": None if gone else depth,
                        "missing": gone,
                        "altitude": round(altitude) if isinstance(altitude, int | float) else None,
                        "at": None if gone else stamp.isoformat().replace("+00:00", "Z"),
                        "kind": kind,
                        "source": "slf",
                        "label": "no data" if gone else f"{depth} cm",
                    },
                }
            )
        return features


def snow_or_empty(snow: Snow) -> dict:
    try:
        return snow.stations()
    except (HTTPError, URLError, TimeoutError, ValueError, OSError, json.JSONDecodeError):
        return {"type": "FeatureCollection", "features": [], "when": None}
