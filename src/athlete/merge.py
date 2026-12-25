from datetime import date, datetime, timedelta
from statistics import median

from athlete.work import annotate

DAYS = 365
SAME_START_SECONDS = 180
SHORTEST_SECONDS = 300
LOAD_PER_EFFORT = 1.7
TYPES = {
    "Ride": "cycling",
    "GravelRide": "cycling",
    "EBikeRide": "cycling",
    "MountainBikeRide": "mountain_biking",
    "EMountainBikeRide": "mountain_biking",
    "VirtualRide": "virtual_ride",
    "Run": "running",
    "VirtualRun": "running",
    "TrailRun": "trail_running",
    "Swim": "swimming",
    "Hike": "hiking",
    "BackcountrySki": "backcountry_skiing",
    "AlpineSki": "resort_skiing",
    "NordicSki": "nordic_skiing",
}


def seconds(text: str) -> float:
    return datetime.fromisoformat(text.replace("Z", "").replace(" ", "T")).timestamp()


def merge_activities(garmin: list[dict], strava: list[dict]) -> list[dict]:
    """Garmin wins when both recorded a session: Strava then only adds its name and route."""
    merged = [dict(item) for item in garmin]
    spans = [(seconds(item["startTimeGMT"]), item.get("duration") or 0, item) for item in merged]
    first = min((start for start, _, _ in spans), default=float("-inf"))
    pairs, alone = [], []
    for item in strava:
        start, length = seconds(item["start_date"]), item.get("elapsed_time") or 0
        twin = min(spans, key=lambda span: abs(span[0] - start), default=None)
        if twin and abs(twin[0] - start) < SAME_START_SECONDS:
            pairs.append((item, twin[2]))
            twin[2].update(strava=item["name"], line=item["line"], sid=item["id"], device=item.get("device_name"))
        elif start >= first and (item.get("moving_time") or 0) >= SHORTEST_SECONDS and not _covered(start, length, spans):
            alone.append(item)
    ratio = _load_per_effort(pairs)
    merged += [_from_strava(item, ratio) for item in alone]
    return sorted(merged, key=lambda item: item["startTimeLocal"], reverse=True)


def _covered(start: float, length: float, spans: list[tuple]) -> bool:
    return any(
        min(start + length, other + duration) - max(start, other) > 0.5 * min(length, duration or 1)
        for other, duration, _ in spans
    )


def _load_per_effort(pairs: list[tuple[dict, dict]]) -> float:
    ratios = [
        twin["activityTrainingLoad"] / item["suffer_score"]
        for item, twin in pairs
        if (item.get("suffer_score") or 0) >= 10 and twin.get("activityTrainingLoad") and twin.get("averageHR")
    ]
    return median(ratios) if len(ratios) >= 5 else LOAD_PER_EFFORT


def _from_strava(item: dict, ratio: float) -> dict:
    heart, effort = item.get("average_heartrate"), item.get("suffer_score")
    return {
        "activityId": item["id"],
        "sid": item["id"],
        "source": "strava",
        "activityName": item["name"],
        "strava": item["name"],
        "type": TYPES.get(item.get("sport_type"), "other"),
        "startTimeLocal": item["start_date_local"].replace("T", " ").replace("Z", ""),
        "startTimeGMT": item["start_date"].replace("T", " ").replace("Z", ""),
        "distance": item.get("distance"),
        "duration": item.get("elapsed_time"),
        "movingDuration": item.get("moving_time"),
        "elevationGain": item.get("total_elevation_gain"),
        "averageHR": heart,
        "maxHR": item.get("max_heartrate"),
        "avgPower": item.get("average_watts"),
        "normPower": item.get("weighted_average_watts") or item.get("average_watts"),
        "activityTrainingLoad": round(effort * ratio, 1) if heart and effort else None,
        "device": item.get("device_name"),
        "line": item["line"],
    }


def build(today: date, health: dict, garmin: list[dict], strava: dict, curves: dict[str, dict]) -> dict:
    activities = merge_activities(garmin, strava.get("activities") or [])
    dates = [str(today - timedelta(offset)) for offset in range(DAYS - 1, -1, -1)]
    known = health.get("days") or {}
    return annotate(
        {
            "today": str(today),
            "days": [{"d": day, **known.get(day, {})} for day in dates],
            "zones": health.get("zones") or [],
            "hr": health.get("hr") or {},
            "activities": activities,
            "power": [
                {"id": item["activityId"], "day": item["startTimeLocal"][:10], "curve": curves[str(item["sid"])]}
                for item in activities
                if curves.get(str(item.get("sid")))
            ],
            "ftp": strava.get("ftp"),
            "weight": strava.get("weight"),
        }
    )
