"""Classify an activity by how hard the work actually was."""

from datetime import date, timedelta

HOLD = {600: 0.9, 1200: 0.95, 1800: 0.97, 3600: 1.0}
EFFECT = {
    "RECOVERY": "recovery",
    "AEROBIC_BASE": "base",
    "TEMPO": "tempo",
    "LACTATE_THRESHOLD": "threshold",
    "VO2MAX": "vo2",
    "SPEED": "vo2",
    "ANAEROBIC_CAPACITY": "anaerobic",
}
LABELS = {
    "recovery": "Recovery",
    "base": "Base",
    "tempo": "Tempo",
    "threshold": "Threshold",
    "vo2": "VO₂",
    "anaerobic": "Anaerobic",
}
RIDE = ("biking", "cycling", "ride")


def duration_of(activity: dict) -> float:
    return activity.get("movingDuration") or activity.get("duration") or 0


def is_ride(activity: dict) -> bool:
    kind = (activity.get("type") or "").lower()
    return any(token in kind for token in RIDE)


def _curve(curve: dict, seconds: int):
    return curve.get(seconds) or curve.get(str(seconds)) or 0


def ftp_on(day: str, power: list | None, fallback: float | None = None) -> float | None:
    """Best hour-power estimate from the 90 days up to `day`, else the saved FTP."""
    if not day:
        return fallback
    start = str(date.fromisoformat(day) - timedelta(90))
    top = 0.0
    for item in power or []:
        when = item.get("day") or ""
        if start < when <= day:
            curve = item.get("curve") or {}
            for seconds, factor in HOLD.items():
                top = max(top, _curve(curve, seconds) * factor)
    return top or fallback


def _floors(activity: dict, zones: list | None):
    if not zones:
        return None, None
    sport = "CYCLING" if is_ride(activity) else "DEFAULT"
    found = next((item for item in zones if item.get("sport") == sport), None) or zones[0]
    floors = [found.get(f"zone{i}Floor") for i in range(1, 6)]
    if not all(floors):
        return None, found.get("maxHeartRateUsed")
    return floors, found.get("maxHeartRateUsed")


def _from_if(intensity: float) -> str:
    if intensity < 0.55:
        return "recovery"
    if intensity < 0.75:
        return "base"
    if intensity < 0.90:
        return "tempo"
    if intensity < 1.05:
        return "threshold"
    if intensity < 1.20:
        return "vo2"
    return "anaerobic"


def _from_zones(times: list[float], duration: float) -> str | None:
    total = sum(times)
    if total < 180 or (duration and total < duration * 0.35):
        return None
    share = [value / total for value in times]
    weighted = sum((index + 1) * share[index] for index in range(5))
    if share[4] >= 0.10:
        return "anaerobic" if share[4] >= 0.28 and duration and duration < 1500 else "vo2"
    if share[3] + share[4] >= 0.22:
        return "threshold"
    if share[2] >= 0.28 or weighted >= 2.65:
        return "tempo"
    if weighted <= 1.55 and share[0] >= 0.40:
        return "recovery"
    return "base"


def _from_hr(average: float, floors: list[float]) -> str:
    if average < floors[1]:
        return "recovery"
    if average < floors[2]:
        return "base"
    if average < floors[3]:
        return "tempo"
    if average < floors[4]:
        return "threshold"
    return "vo2"


def _from_max(average: float, maximum: float) -> str | None:
    if not maximum or maximum <= average or maximum < 120:
        return None
    share = average / maximum
    if share < 0.68:
        return "recovery"
    if share < 0.78:
        return "base"
    if share < 0.85:
        return "tempo"
    if share < 0.92:
        return "threshold"
    return "vo2"


def classify(activity: dict, *, zones: list | None = None, ftp: float | None = None) -> str | None:
    """Return a training category, or None when the metrics are too thin to tell."""
    duration = duration_of(activity)
    if duration < 120:
        return None

    times = [activity.get(f"hrTimeInZone_{i}") or 0 for i in range(1, 6)]
    from_zones = _from_zones(times, duration)
    if from_zones:
        return from_zones

    power = activity.get("normPower") or activity.get("avgPower")
    if ftp and power and is_ride(activity) and duration >= 480:
        return _from_if(power / ftp)

    floors, known_max = _floors(activity, zones)
    average = activity.get("averageHR")
    if average and floors:
        return _from_hr(average, floors)
    if average and known_max:
        guessed = _from_max(average, known_max)
        if guessed:
            return guessed

    return EFFECT.get(activity.get("trainingEffectLabel") or "")


def annotate(data: dict) -> dict:
    """Attach a `work` category to every activity in a built data payload."""
    zones = data.get("zones") or []
    power = data.get("power") or []
    saved = data.get("ftp")
    for activity in data.get("activities") or []:
        day = (activity.get("startTimeLocal") or "")[:10]
        activity["work"] = classify(activity, zones=zones, ftp=ftp_on(day, power, saved))
    return data
