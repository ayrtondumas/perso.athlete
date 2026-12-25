from concurrent.futures import ThreadPoolExecutor
from itertools import accumulate

from athlete.fetch import get_json, put_form
from athlete.oauth import OAuthError

SPANS = (5, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600)
STREAMS = "latlng,altitude,heartrate,watts,cadence,velocity_smooth,grade_smooth,distance,time,temp"
POINTS = 1200
PAGE = 200
ACTIVITY_FIELDS = (
    "id name sport_type start_date start_date_local elapsed_time moving_time distance total_elevation_gain "
    "average_heartrate max_heartrate average_watts weighted_average_watts device_watts suffer_score device_name"
).split()
LAP_FIELDS = "name distance moving_time average_speed average_heartrate average_watts".split()
SPLIT_FIELDS = "split distance moving_time average_speed average_heartrate elevation_difference".split()
SEGMENT_FIELDS = "name distance elapsed_time pr_rank".split()
BEST_FIELDS = "name elapsed_time pr_rank".split()


def pick(item: dict, fields: list[str]) -> dict:
    return {key: item.get(key) for key in fields}


def power_curve(watts: list, time: list) -> dict[str, int]:
    seconds: list[float] = []
    for index, power in enumerate(watts):
        gap = time[index] - time[index - 1] if index else 1
        seconds += [power or 0] * min(5, gap)
    totals = [0, *accumulate(seconds)]
    return {
        str(span): round(max(totals[i + span] - totals[i] for i in range(len(seconds) - span + 1)) / span)
        for span in SPANS
        if len(seconds) >= span
    }


def rounded(name: str, value):
    if value is None:
        return None
    if name == "latlng":
        return [round(value[0], 5), round(value[1], 5)]
    return round(value, 2 if name == "velocity_smooth" else 1)


def detail(streams: dict, activity: dict) -> dict:
    data = {name: stream["data"] for name, stream in (streams or {}).items()}
    size = len(data.get("time") or [])
    kept = sorted({round(i * (size - 1) / max(1, min(size, POINTS) - 1)) for i in range(min(size, POINTS))})

    def position(index: int) -> int:
        return next((place for place, original in enumerate(kept) if original >= index), max(0, len(kept) - 1))

    metered = bool(activity.get("device_watts") and data.get("watts") and size)
    return {
        "stream": {name: [rounded(name, values[i]) for i in kept] for name, values in data.items()} if size > 1 else None,
        "curve": power_curve(data["watts"], data["time"]) if metered else {},
        "gear": (activity.get("gear") or {}).get("name"),
        "device": activity.get("device_name"),
        "maxSpeed": activity.get("max_speed"),
        "high": activity.get("elev_high"),
        "elapsed": activity.get("elapsed_time"),
        "calories": activity.get("calories"),
        "laps": [pick(lap, LAP_FIELDS) for lap in activity.get("laps") or []],
        "splits": [pick(split, SPLIT_FIELDS) for split in activity.get("splits_metric") or []],
        "segments": [
            {
                **pick(effort, SEGMENT_FIELDS),
                "grade": (effort.get("segment") or {}).get("average_grade"),
                "from": position(effort.get("start_index") or 0),
                "to": position(effort.get("end_index") or 0),
            }
            for effort in activity.get("segment_efforts") or []
        ],
        "best": [pick(effort, BEST_FIELDS) for effort in activity.get("best_efforts") or []],
    }


def nearly_used_up(headers: dict) -> bool:
    try:
        used = [int(value) for value in headers["x-readratelimit-usage"].split(",")]
        limits = [int(value) for value in headers["x-readratelimit-limit"].split(",")]
    except (KeyError, ValueError):
        return False
    return any(count >= 0.75 * limit for count, limit in zip(used, limits))


class StravaData:
    BASE = "https://www.strava.com/api/v3"

    def __init__(self, fetch=get_json, put=put_form):
        self._fetch = fetch
        self._put = put

    def rename(self, token: str, sid: int, name: str) -> str:
        return self._put(f"{self.BASE}/activities/{sid}", token, {"name": name}).get("name") or name

    def athlete(self, token: str) -> dict:
        answer, _ = self._fetch(f"{self.BASE}/athlete", token)
        return {"ftp": answer.get("ftp"), "weight": answer.get("weight")}

    def activities(self, token: str, pages: int, size: int = PAGE) -> list[dict]:
        paths = [f"{self.BASE}/athlete/activities?per_page={size}&page={page}" for page in range(1, pages + 1)]
        with ThreadPoolExecutor(5) as pool:
            answers = list(pool.map(lambda path: self._fetch(path, token)[0], paths))
        found = list({item["id"]: item for answer in answers for item in answer or []}.values())
        return [
            {**pick(item, ACTIVITY_FIELDS), "line": (item.get("map") or {}).get("summary_polyline") or None}
            for item in found
        ]

    def curves(self, token: str, ids: list[int]) -> tuple[dict[str, dict], bool]:
        with ThreadPoolExecutor(5) as pool:
            answers = list(pool.map(lambda sid: self._streams(token, sid, "watts,time"), ids))
        curves = {}
        for sid, (streams, _) in zip(ids, answers):
            streams = streams or {}
            usable = "watts" in streams and "time" in streams
            curves[str(sid)] = power_curve(streams["watts"]["data"], streams["time"]["data"]) if usable else {}
        return curves, any(nearly_used_up(headers) for _, headers in answers)

    def detail(self, token: str, sid: int) -> dict:
        with ThreadPoolExecutor(2) as pool:
            streams = pool.submit(self._streams, token, sid, STREAMS)
            activity = pool.submit(self._fetch, f"{self.BASE}/activities/{sid}", token)
            return detail(streams.result()[0], activity.result()[0] or {})

    # Manual entries have no recording, and Strava answers 404 for them.
    def _streams(self, token: str, sid: int, keys: str) -> tuple[dict, dict]:
        try:
            return self._fetch(f"{self.BASE}/activities/{sid}/streams?keys={keys}&key_by_type=true", token)
        except OAuthError as error:
            if error.status == 404:
                return {}, {}
            raise
