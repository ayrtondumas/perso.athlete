import json

import pytest

ID = "3f1c2b1a-0000-4000-8000-123456789abc"


@pytest.fixture
def route():
    return {
        "id": ID,
        "name": "Lake loop",
        "kind": "hike",
        "points": [{"at": [7.5, 46.1]}, {"at": [7.6, 46.2], "direct": True}],
        "distance": 5200,
        "up": 310,
        "line": "_p~iF~ps|U_ulLnnqC",
    }


@pytest.fixture
def saved(signed_in):
    return lambda: json.loads(signed_in.get("/api/plans")["body"])["plans"]


def test_a_route_is_saved_changed_and_deleted(signed_in, route, saved):
    # given
    signed_in.post("/api/plans", {"plan": json.dumps(route)})

    # when
    signed_in.post("/api/plans", {"plan": json.dumps({**route, "name": "Longer loop"})})
    names = [plan["name"] for plan in saved()]
    line = saved()[0]["line"]
    signed_in.post("/api/plans/delete", {"id": ID})

    # then
    assert (names, line, saved()) == (["Longer loop"], route["line"], [])


@pytest.mark.parametrize(
    "broken",
    [
        {"kind": "rocket"},
        {"id": "../other"},
        {"points": [{"at": [7.5, 46.1]}]},
        {"points": [{"at": [7.5, 146.1]}, {"at": [7.6, 46.2]}]},
        {"points": "no"},
        {"distance": "far"},
        {"line": "<script>"},
        {"line": "a" * 6001},
    ],
)
def test_a_broken_route_is_refused(signed_in, route, saved, broken):
    # given
    form = {"plan": json.dumps({**route, **broken})}

    # when
    response = signed_in.post("/api/plans", form)

    # then
    assert response["statusCode"] == 400 and saved() == []


def test_routes_are_private(signed_in, signer, route, saved):
    # given
    signed_in.post("/api/plans", {"plan": json.dumps(route)})

    # when
    other = {"user_id": "google:2", "email": "other@example.com", "name": "Kim"}
    signed_in.cookies["__Host-athlete_session"] = signer.sign("session", other, 60)

    # then
    assert saved() == []


def test_disconnecting_an_account_keeps_the_routes(signed_in, sync, route, saved):
    # given
    signed_in.post("/api/plans", {"plan": json.dumps(route)})

    # when
    sync.forget("google:1", "strava")

    # then
    assert len(saved()) == 1
