import json
import logging
from datetime import date, timedelta

from athlete.garmin_data import SLEEP_DAYS
from athlete.merge import DAYS, build
from athlete.oauth import OAuthError

LEASE_SECONDS = 40
FRESH_SECONDS = 15 * 60
RECENT_DAYS = SLEEP_DAYS
CURVES_PER_STEP = 10
HEALTH_VERSION = 2
LABELS = {
    "garmin:health": "Reading a year of health from Garmin",
    "garmin:nights": "Reading your nights",
    "garmin:activities": "Reading your Garmin activities",
    "garmin:recent": "Checking Garmin",
    "strava:activities": "Reading your Strava activities",
    "strava:recent": "Checking Strava",
    "strava:power": "Working out your best power",
    "build": "Putting it all together",
}
FULL = {
    "garmin": ["garmin:health", "garmin:nights", "garmin:activities"],
    "strava": ["strava:activities", "strava:power"],
}
RECENT = {"garmin": ["garmin:recent"], "strava": ["strava:recent", "strava:power"]}
ACTIVITIES = {"garmin": ["garmin:activities:recent"], "strava": ["strava:recent", "strava:power"]}

logger = logging.getLogger(__name__)


class Busy(Exception):
    pass


class Sync:
    """Loads a person's data in short steps, because one request may not last longer than 30 seconds."""

    def __init__(self, store, blobs, garmin, garmin_data, strava, strava_data, clock):
        self._store = store
        self._blobs = blobs
        self._garmin = garmin
        self._garmin_data = garmin_data
        self._strava = strava
        self._strava_data = strava_data
        self._clock = clock
        self._steps = {
            "garmin:health": self._garmin_health,
            "garmin:nights": self._garmin_nights,
            "garmin:activities": self._garmin_activities,
            "garmin:recent": self._garmin_recent,
            "garmin:activities:recent": self._garmin_recent_activities,
            "strava:activities": self._strava_activities,
            "strava:recent": self._strava_recent,
            "strava:power": self._strava_power,
            "build": self._build,
        }

    def ready(self, user_id: str) -> bool:
        return bool(self._state(user_id).get("built"))

    def problems(self, user_id: str) -> dict:
        return self._state(user_id).get("problems", {})

    def data(self, user_id: str) -> bytes | None:
        return self._blobs.raw(user_id, "data")

    def step(self, user_id: str, today: date, force: bool = False, only: str | None = None) -> dict:
        now = int(self._clock())
        if not self._store.claim(_pk(user_id), "SYNC-LOCK", now, LEASE_SECONDS):
            return {"status": "busy"}
        try:
            return self._step(user_id, today, force, only, now)
        finally:
            self._store.delete(_pk(user_id), "SYNC-LOCK")

    def _step(self, user_id, today, force, only, now) -> dict:
        state = self._state(user_id)
        if not state.get("todo") or state.get("day") != str(today):
            fresh = state.get("day") == str(today) and now - state.get("synced_at", 0) < FRESH_SECONDS
            if state.get("built") and fresh and not force:
                return {
                    "status": "done",
                    "changed": False,
                    "synced_at": state["synced_at"],
                    "problems": state.get("problems", {}),
                }
            self._plan(user_id, state, today, only, now)
        name = state["todo"].pop(0)
        provider = name.split(":")[0]
        try:
            again = self._steps[name](user_id, state)
            if again:
                state["todo"].insert(0, name)
        except Exception as error:
            if provider not in FULL:
                raise
            logger.warning("%s failed", name, exc_info=True)
            state["problems"][provider] = _problem(error)
            state["todo"] = [step for step in state["todo"] if step.split(":")[0] != provider]
        if provider in FULL and not self._connected(user_id, provider):
            self._blobs.clear(user_id, f"{provider}-")
        state["count"] += 1
        result = {"status": "working", "label": LABELS.get(state["todo"][0], LABELS["garmin:recent"]) if state["todo"] else ""}
        if state["todo"] == ["build"] and not state["loaded"]:
            state["todo"] = []
            result = {"status": "failed"}
        elif not state["todo"]:
            if not state["only"] or not state.get("synced_at"):
                state["synced_at"] = now
            result = {"status": "done", "changed": state.pop("changed"), "synced_at": state["synced_at"]}
        self._save(user_id, state)
        left = len(state["todo"]) + state.get("power_left", 0) // CURVES_PER_STEP
        return {**result, "progress": round(state["count"] / (state["count"] + left), 2), "problems": state["problems"]}


    def activity(self, user_id: str, sid: int) -> bytes | None:
        known = self._blobs.get(user_id, "strava-activities", {}).get("activities", [])
        if not any(item["id"] == sid for item in known):
            return None
        name = f"detail/{sid}"
        return self._blobs.raw(user_id, name) or self._blobs.put(
            user_id, name, self._strava_data.detail(self._strava_token(user_id), sid)
        )

    def rename(self, user_id: str, sid: int, name: str) -> str | None:
        if not self._store.claim(_pk(user_id), "SYNC-LOCK", int(self._clock()), LEASE_SECONDS):
            raise Busy
        try:
            saved = self._blobs.get(user_id, "strava-activities", {})
            if not any(item["id"] == sid for item in saved.get("activities", [])):
                return None
            name = self._strava_data.rename(self._strava_token(user_id), sid, name)
            for item in saved["activities"]:
                if item["id"] == sid:
                    item["name"] = name
            self._blobs.put(user_id, "strava-activities", saved)
            data = self._blobs.get(user_id, "data")
            if data:
                for item in data["activities"]:
                    if item.get("sid") == sid:
                        item["strava"] = name
                        if item.get("source") == "strava":
                            item["activityName"] = name
                self._blobs.put(user_id, "data", data)
            return name
        finally:
            self._store.delete(_pk(user_id), "SYNC-LOCK")

    def forget(self, user_id: str, provider: str) -> None:
        self._blobs.clear(user_id, "data")
        self._blobs.clear(user_id, f"{provider}-")
        if provider == "strava":
            self._blobs.clear(user_id, "detail/")
        state = self._state(user_id)
        loaded = [name for name in state.get("loaded", []) if name != provider]
        self._save(user_id, {"loaded": loaded, "synced_at": state.get("synced_at", 0)})

    def _plan(self, user_id, state, today, only, now) -> None:
        recent = now - state.get("synced_at", 0) < (RECENT_DAYS - 3) * 86400
        state.setdefault("loaded", [])
        todo = []
        for provider in FULL:
            if self._connected(user_id, provider):
                steps = ACTIVITIES if only == "activities" else RECENT
                outdated = provider == "garmin" and not only and state.get("health_version") != HEALTH_VERSION
                known = recent and provider in state["loaded"] and not outdated
                todo += steps[provider] if known else FULL[provider]
        state.update(todo=[*todo, "build"], problems={}, count=0, day=str(today), only=only, power_left=0)

    def _connected(self, user_id: str, provider: str) -> bool:
        return self._store.get(_pk(user_id), provider.upper()) is not None

    def _state(self, user_id: str) -> dict:
        return json.loads((self._store.get(_pk(user_id), "SYNC") or {}).get("state", "{}"))

    def _save(self, user_id: str, state: dict) -> None:
        self._store.put({"pk": _pk(user_id), "sk": "SYNC", "state": json.dumps(state)})

    def _strava_token(self, user_id: str) -> str:
        connection = self._store.get(_pk(user_id), "STRAVA")
        if not connection:
            raise OAuthError("Strava is not connected", 401)
        fresh = self._strava.refresh(connection)
        if fresh is not connection:
            self._store.put(fresh)
        return fresh["access_token"]

    def _garmin_health(self, user_id, state) -> None:
        today = date.fromisoformat(state["day"])
        health = self._garmin_data.health(self._garmin.token(user_id), today - timedelta(DAYS - 1), today)
        self._blobs.put(user_id, "garmin-health", health)

    def _garmin_nights(self, user_id, state) -> None:
        today = date.fromisoformat(state["day"])
        nights = self._garmin_data.sleep(self._garmin.token(user_id), today - timedelta(DAYS - 1), today)
        health = self._blobs.get(user_id, "garmin-health", {"days": {}, "zones": []})
        for day, sleep in nights.items():
            health["days"].setdefault(day, {})["sleep"] = sleep
        self._blobs.put(user_id, "garmin-health", health)
        state["health_version"] = HEALTH_VERSION

    def _garmin_activities(self, user_id, state) -> None:
        self._blobs.put(user_id, "garmin-activities", self._garmin_data.activities(self._garmin.token(user_id), 10))
        state["loaded"] = sorted({*state["loaded"], "garmin"})

    def _garmin_recent(self, user_id, state) -> None:
        today = date.fromisoformat(state["day"])
        start = today - timedelta(RECENT_DAYS - 1)
        token = self._garmin.token(user_id)
        fresh = self._garmin_data.health(token, start, today)
        for day, sleep in self._garmin_data.sleep(token, start, today).items():
            fresh["days"].setdefault(day, {})["sleep"] = sleep
        health = self._blobs.get(user_id, "garmin-health", {"days": {}, "zones": []})
        oldest = str(today - timedelta(DAYS - 1))
        kept = {day: values for day, values in health["days"].items() if oldest <= day < str(start)}
        self._blobs.put(
            user_id,
            "garmin-health",
            {"days": {**kept, **fresh["days"]}, "zones": fresh["zones"] or health["zones"], "hr": fresh["hr"]},
        )
        self._garmin_recent_activities(user_id, state)

    def _garmin_recent_activities(self, user_id, state) -> None:
        fresh = self._garmin_data.activities(self._garmin.token(user_id), 1)
        known = self._blobs.get(user_id, "garmin-activities", [])
        self._blobs.put(user_id, "garmin-activities", _replace_recent(known, fresh, "startTimeGMT"))

    def _strava_activities(self, user_id, state) -> None:
        token = self._strava_token(user_id)
        found = self._strava_data.activities(token, 5)
        self._blobs.put(user_id, "strava-activities", {**self._strava_data.athlete(token), "activities": found})
        state["loaded"] = sorted({*state["loaded"], "strava"})

    def _strava_recent(self, user_id, state) -> None:
        token = self._strava_token(user_id)
        fresh = self._strava_data.activities(token, 1, 60)
        known = self._blobs.get(user_id, "strava-activities", {})
        activities = _replace_recent(known.get("activities", []), fresh, "start_date")
        self._blobs.put(
            user_id, "strava-activities", {**self._strava_data.athlete(token), "activities": activities}
        )

    def _strava_power(self, user_id, state) -> bool:
        since = str(date.fromisoformat(state["day"]) - timedelta(DAYS))
        rides = self._blobs.get(user_id, "strava-activities", {}).get("activities", [])
        curves = self._blobs.get(user_id, "strava-curves", {})
        missing = [
            ride["id"]
            for ride in rides
            if ride.get("device_watts")
            and "Ride" in (ride.get("sport_type") or "")
            and ride["start_date"][:10] >= since
            and str(ride["id"]) not in curves
        ]
        batch = missing[:CURVES_PER_STEP]
        state["power_left"] = 0
        if not batch:
            return False
        fresh, used_up = self._strava_data.curves(self._strava_token(user_id), batch)
        self._blobs.put(user_id, "strava-curves", {**curves, **fresh})
        left = len(missing) - len(batch)
        if left and used_up:
            state["problems"]["power"] = "later"
            return False
        state["power_left"] = left
        return left > 0

    def _build(self, user_id, state) -> None:
        garmin, strava = (self._connected(user_id, provider) for provider in FULL)
        data = build(
            date.fromisoformat(state["day"]),
            self._blobs.get(user_id, "garmin-health", {}) if garmin else {},
            self._blobs.get(user_id, "garmin-activities", []) if garmin else [],
            self._blobs.get(user_id, "strava-activities", {}) if strava else {},
            self._blobs.get(user_id, "strava-curves", {}) if strava else {},
        )
        state["changed"] = data != self._blobs.get(user_id, "data")
        if state["changed"]:
            self._blobs.put(user_id, "data", data)
        state["built"] = True


def _pk(user_id: str) -> str:
    return f"USER#{user_id}"


def _problem(error: Exception) -> str:
    status = getattr(error, "status", None)
    return {400: "reconnect", 401: "reconnect", 403: "reconnect", 429: "later"}.get(status, "unavailable")


# The fresh page is the truth for the period it covers, so sessions deleted at the source disappear here too.
def _replace_recent(known: list[dict], fresh: list[dict], start: str) -> list[dict]:
    if not fresh:
        return known
    oldest = min(item[start] for item in fresh)
    return fresh + [item for item in known if item[start] < oldest]
