import base64

import pytest


def test_snow_depth_host_is_allowed(browser):
    # given
    path = "/login"

    # when
    policy = browser.get(path)["headers"]["content-security-policy"]

    # then
    assert "https://data.geo.admin.ch" in policy


def test_health_is_public(browser):
    # given
    path = "/health"

    # when
    response = browser.get(path)

    # then
    assert response["statusCode"] == 200


@pytest.mark.parametrize("path", ["/login", "/logout", "/password", "/strava/disconnect"])
@pytest.mark.parametrize("origin", ["https://evil.example", "null", None])
def test_forms_from_other_sites_are_refused(signed_in, store, path, origin):
    # given
    form = {"password": "a long enough password", "confirm": "a long enough password"}

    # when
    response = signed_in.post(path, form, origin=origin)

    # then
    assert response["statusCode"] == 403
    assert store.items == {}


@pytest.mark.parametrize("name", ["app.css", "favicon.svg", "mingzat-latin-400.woff2", "lake-wide.webp", "lake-narrow.jpg"])
def test_assets_are_served(browser, name):
    # given
    path = f"/static/{name}"

    # when
    response = browser.get(path)

    # then
    assert response["statusCode"] == 200
    assert base64.b64decode(response["body"])


@pytest.mark.parametrize("path", ["/nope", "/static/../app.py", "/static/mingzat.OFL.txt"])
def test_unknown_paths_are_not_found(browser, path):
    # given
    browser.cookies.clear()

    # when
    response = browser.get(path)

    # then
    assert response["statusCode"] == 404


def test_failures_show_a_plain_error_page(browser, parameters):
    # given
    parameters.clear()

    # when
    response = browser.get("/auth/google")

    # then
    assert response["statusCode"] == 500
    assert "Something broke" in response["body"]


def test_login_page_escapes_the_email(browser):
    # given
    form = {"email": '"><script>', "password": "a long enough password"}

    # when
    response = browser.post("/login", form)

    # then
    assert "<script>" not in response["body"]
