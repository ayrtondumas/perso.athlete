import json
import re

KINDS = {"road", "gravel", "run", "hike", "ski"}
MOST_PLANS = 200
MOST_POINTS = 500
NAME_LENGTH = 80
LINE_LENGTH = 6000


class InvalidPlan(ValueError):
    pass


def _point(item: dict) -> dict:
    longitude, latitude = (float(value) for value in item["at"])
    if not (-180 <= longitude <= 180 and -90 <= latitude <= 90):
        raise ValueError("outside the world")
    return {"at": [round(longitude, 6), round(latitude, 6)], "direct": bool(item.get("direct"))}


def _clean(text: str) -> dict:
    try:
        plan = json.loads(text)
        points = [_point(item) for item in plan["points"]]
        cleaned = {
            "id": str(plan["id"]),
            "name": str(plan["name"]).strip()[:NAME_LENGTH] or "Route",
            "kind": plan["kind"],
            "points": points,
            "distance": max(0, int(plan["distance"])),
            "up": max(0, int(plan["up"])),
            "line": str(plan.get("line") or ""),
        }
        drawable = re.fullmatch(rf"[?-~]{{0,{LINE_LENGTH}}}", cleaned["line"])
        valid = drawable and cleaned["kind"] in KINDS and re.fullmatch(r"[0-9a-f-]{36}", cleaned["id"])
    except (KeyError, TypeError, ValueError, OverflowError) as error:
        raise InvalidPlan("This route could not be read") from error
    if not valid or not 2 <= len(points) <= MOST_POINTS:
        raise InvalidPlan("This route is not valid")
    return cleaned


class Plans:
    def __init__(self, blobs):
        self._blobs = blobs

    def all(self, user_id: str) -> list[dict]:
        return self._blobs.get(user_id, "plans", [])

    def save(self, user_id: str, text: str) -> list[dict]:
        plan = _clean(text)
        others = [item for item in self.all(user_id) if item["id"] != plan["id"]]
        if len(others) >= MOST_PLANS:
            raise InvalidPlan("Delete a saved route first")
        return self._write(user_id, [plan, *others])

    def delete(self, user_id: str, plan_id: str) -> list[dict]:
        return self._write(user_id, [item for item in self.all(user_id) if item["id"] != plan_id])

    def _write(self, user_id: str, plans: list[dict]) -> list[dict]:
        self._blobs.put(user_id, "plans", plans)
        return plans
