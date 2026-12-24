from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

from athlete.fetch import get_json

ACTIVITY_FIELDS = (
    "activityId activityName startTimeLocal startTimeGMT distance duration movingDuration elevationGain calories "
    "averageHR maxHR avgPower normPower activityTrainingLoad trainingEffectLabel locationName "
    "averageBikingCadenceInRevPerMinute averageRunningCadenceInStepsPerMinute "
    "hrTimeInZone_1 hrTimeInZone_2 hrTimeInZone_3 hrTimeInZone_4 hrTimeInZone_5"
).split()
SLEEP_DAYS = 28
PAGE = 100


def dig(value, *path):
    for key in path:
        value = (value or {}).get(key)
    return value


def daily(summary: dict) -> dict:
    return {
        "steps": dig(summary, "movement", "steps", "value"),
        "goal": dig(summary, "movement", "steps", "goal"),
        "rhr": dig(summary, "heartRate", "restingValue"),
        "stress": dig(summary, "stress", "avgLevel"),
        "floors": dig(summary, "movement", "floorsAscended", "value"),
        "active": dig(summary, "calories", "burnedActive"),
        "bbnow": dig(summary, "bodyBattery", "latestValue"),
        "bbmax": dig(summary, "bodyBattery", "maxValue"),
        "mod": dig(summary, "intensityMinutes", "moderate"),
        "vig": dig(summary, "intensityMinutes", "vigorous"),
    }


def night(sleep: dict) -> dict:
    return {
        "score": dig(sleep, "sleepScores", "overall", "value"),
        "total": sleep["sleepTimeSeconds"],
        "deep": sleep.get("deepSleepSeconds"),
        "light": sleep.get("lightSleepSeconds"),
        "rem": sleep.get("remSleepSeconds"),
        "awake": sleep.get("awakeSleepSeconds"),
        "start": sleep.get("sleepStartTimestampLocal"),
        "end": sleep.get("sleepEndTimestampLocal"),
    }


def variability(summary: dict) -> dict:
    return {
        "night": summary.get("lastNightAvg"),
        "week": summary.get("weeklyAvg"),
        "lo": dig(summary, "baseline", "balancedLow"),
        "hi": dig(summary, "baseline", "balancedUpper"),
        "status": summary.get("status"),
    }


class GarminData:
    BASE = "https://personal.connectapi.garmin.com"

    def __init__(self, fetch=get_json):
        self._fetch = fetch

    def health(self, token: str, start: date, end: date) -> dict:
        span = f"{start}/{end}"
        paths = {
            "daily": f"/usersummary-service/v2/dailysummaries?startDate={start}&endDate={end}",
            "hrv": f"/hrv-service/hrv/daily/{span}",
            "vo2": f"/metrics-service/metrics/maxmet/daily/{span}",
            "weight": f"/weight-service/weight/range/{span}?includeAll=true",
            "zones": "/biometric-service/heartRateZones/v2",
            "today": f"/wellness-service/wellness/dailyHeartRate?date={end}",
            "yesterday": f"/wellness-service/wellness/dailyHeartRate?date={end - timedelta(1)}",
        }
        answers = dict(zip(paths, self._all(token, list(paths.values()))))
        days: dict[str, dict] = {}
        for item in dig(answers["daily"], "data") or []:
            days.setdefault(item["calendarDate"], {}).update(daily(item))
        for item in dig(answers["hrv"], "hrvSummaries") or []:
            days.setdefault(item["calendarDate"], {})["hrv"] = variability(item)
        for item in answers["vo2"] or []:
            for kind, name in (("generic", "vo2_run"), ("cycling", "vo2_bike")):
                measure = item.get(kind) or {}
                if measure.get("calendarDate") and measure.get("vo2MaxPreciseValue"):
                    days.setdefault(measure["calendarDate"], {})[name] = measure["vo2MaxPreciseValue"]
        for item in dig(answers["weight"], "dailyWeightSummaries") or []:
            grams = dig(item, "latestWeight", "weight")
            if grams:
                days.setdefault(item["summaryDate"], {})["weight"] = round(grams / 1000, 1)
        hearts = {str(end - timedelta(1)): answers["yesterday"], str(end): answers["today"]}
        return {
            "days": days,
            "zones": answers["zones"] or [],
            "hr": {day: [beat for beat in dig(heart, "heartRateValues") or [] if beat[1]] for day, heart in hearts.items()},
        }

    def sleep(self, token: str, start: date, end: date) -> dict:
        starts = [start + timedelta(offset) for offset in range(0, (end - start).days + 1, SLEEP_DAYS)]
        paths = [
            "/sleep-service/sleep/dailySleepSummariesByDate"
            f"?startDate={first}&endDate={min(first + timedelta(SLEEP_DAYS - 1), end)}"
            for first in starts
        ]
        nights = [item for answer in self._all(token, paths) for item in answer or []]
        return {item["calendarDate"]: night(item) for item in nights if item.get("sleepTimeSeconds")}

    def activities(self, token: str, pages: int) -> list[dict]:
        paths = [
            f"/activitylist-service/activities/search/activities?start={index * PAGE}&limit={PAGE}"
            for index in range(pages)
        ]
        found = [item for answer in self._all(token, paths) for item in answer or []]
        return [
            {**{key: item.get(key) for key in ACTIVITY_FIELDS}, "type": dig(item, "activityType", "typeKey") or "other"}
            for item in found
        ]

    def _all(self, token: str, paths: list[str]) -> list:
        with ThreadPoolExecutor(4) as pool:
            return [answer for answer, _ in pool.map(lambda path: self._fetch(self.BASE + path, token), paths)]
