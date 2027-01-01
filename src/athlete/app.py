import hmac
import logging
from datetime import UTC, date, datetime, timedelta

from athlete import pages
from athlete.oauth import OAuthError
from athlete.plans import InvalidPlan
from athlete.security import hash_password, new_token, verify_password
from athlete.sync import Busy
from athlete.web import Request, asset, compressed, cookie, page, payload, redirect

SESSION = "__Host-athlete_session"
OAUTH = "__Host-athlete_oauth"
SESSION_SECONDS = 7 * 24 * 3600
OAUTH_SECONDS = 600
LOGIN_WINDOW_SECONDS = 900
LOGIN_ATTEMPTS = 10
SNOW_WINDOW_SECONDS = 600
SNOW_ATTEMPTS = 40
PASSWORD_LENGTH = range(12, 129)
EMAIL_LENGTH = 254
NAME_LENGTH = 255

logger = logging.getLogger(__name__)


class App:
    def __init__(self, base_url, store, signer, google, strava, garmin, sync, plans, clock, snow=None):
        self._base_url = base_url
        self._store = store
        self._signer = signer
        self._google = google
        self._strava = strava
        self._garmin = garmin
        self._sync = sync
        self._plans = plans
        self._clock = clock
        self._snow = snow
        self._public = {
            ("GET", "/health"): self._health,
            ("GET", "/"): self._home,
            ("GET", "/login"): self._login_page,
            ("POST", "/login"): self._login,
            ("GET", "/auth/google"): self._google_start,
            ("GET", "/auth/google/callback"): self._google_callback,
            ("GET", "/api/snow"): self._snow_depth,
        }
        self._private = {
            ("GET", "/account"): self._account,
            ("GET", "/api/data"): self._data,
            ("POST", "/api/sync"): self._synchronise,
            ("POST", "/api/rename"): self._rename,
            ("GET", "/api/plans"): self._list_plans,
            ("POST", "/api/plans"): self._save_plan,
            ("POST", "/api/plans/delete"): self._delete_plan,
            ("POST", "/logout"): self._logout,
            ("GET", "/password"): self._password_page,
            ("POST", "/password"): self._set_password,
            ("GET", "/strava/connect"): self._strava_start,
            ("GET", "/strava/callback"): self._strava_callback,
            ("POST", "/strava/disconnect"): self._strava_disconnect,
            ("POST", "/garmin/connect"): self._garmin_connect,
            ("POST", "/garmin/disconnect"): self._garmin_disconnect,
        }

    def handle(self, event: dict) -> dict:
        try:
            return self._route(Request(event))
        except Exception:
            logger.exception("Unhandled error")
            if event["requestContext"]["http"]["path"].startswith("/api/"):
                return payload({"error": "broken"}, 500)
            return page(pages.message("Something broke", "Please try again in a moment."), 500)

    def _route(self, request: Request) -> dict:
        if request.method == "GET" and request.path.startswith("/static/"):
            return asset(request.path.removeprefix("/static/")) or self._not_found()
        if request.method == "POST" and request.headers.get("origin") != self._base_url:
            return page(pages.message("Request refused", "This form was not sent from this site."), 403)
        route = (request.method, request.path)
        if route in self._public:
            return self._public[route](request)
        action = self._private.get(route)
        if request.method == "GET" and request.path.startswith("/api/activity/"):
            action = self._activity
        if action:
            user = self._user(request)
            if user:
                return action(request, user)
            return payload({"error": "signed out"}, 401) if request.path.startswith("/api/") else redirect("/login")
        return self._not_found()

    def _not_found(self) -> dict:
        return page(pages.message("Off the route", "This page does not exist."), 404)

    def _health(self, request) -> dict:
        return {"statusCode": 200, "headers": {"content-type": "application/json"}, "body": '{"status": "ok"}'}

    def _user(self, request) -> dict | None:
        return self._signer.read("session", request.cookies.get(SESSION))

    def _open_session(self, user: dict) -> dict:
        token = self._signer.sign("session", user, SESSION_SECONDS)
        return redirect("/", [cookie(SESSION, token, SESSION_SECONDS), cookie(OAUTH, "", 0)])

    def _login_page(self, request) -> dict:
        if self._user(request):
            return redirect("/")
        return page(pages.login(request.query.get("error")))

    def _login(self, request) -> dict:
        email, password = request.form.get("email", "").strip().lower(), request.form.get("password", "")
        plausible = "@" in email and len(email) <= EMAIL_LENGTH and len(password) in PASSWORD_LENGTH
        if plausible:
            window = int(self._clock()) // LOGIN_WINDOW_SECONDS
            ttl = (window + 2) * LOGIN_WINDOW_SECONDS
            if self._store.increment(f"LOGIN#{email}", f"WINDOW#{window}", ttl) > LOGIN_ATTEMPTS:
                return page(pages.login("locked", email), 429)
        record = self._store.get(f"EMAIL#{email}", "PASSWORD") if plausible else None
        if not verify_password(password[: PASSWORD_LENGTH.stop], record):
            return page(pages.login("password", email), 401)
        return self._open_session({key: record[key] for key in ("user_id", "email", "name")})

    def _google_start(self, request) -> dict:
        flow = {"state": new_token(), "nonce": new_token(), "verifier": new_token()}
        return redirect(
            self._google.authorize_url(**flow),
            [cookie(OAUTH, self._signer.sign("google", flow, OAUTH_SECONDS), OAUTH_SECONDS)],
        )

    def _google_callback(self, request) -> dict:
        flow = self._flow(request, "google")
        if not flow:
            return redirect("/login?error=expired")
        if "code" not in request.query:
            return redirect("/login?error=cancelled")
        try:
            user = self._google.identify(request.query["code"], flow["nonce"], flow["verifier"])
        except OAuthError:
            logger.exception("Google sign-in failed")
            return redirect("/login?error=google")
        return self._open_session(user)

    def _flow(self, request, kind: str) -> dict | None:
        flow = self._signer.read(kind, request.cookies.get(OAUTH))
        state = request.query.get("state", "")
        return flow if flow and hmac.compare_digest(flow["state"].encode(), state.encode()) else None

    def _logout(self, request, user) -> dict:
        return redirect("/login", [cookie(SESSION, "", 0)])

    def _connections(self, user) -> tuple[dict | None, dict | None]:
        return tuple(self._store.get(f"USER#{user['user_id']}", name) for name in ("STRAVA", "GARMIN"))

    def _home(self, request) -> dict:
        user = self._user(request)
        if not user:
            return page(pages.guest())
        if self._sync.ready(user["user_id"]):
            strava, _ = self._connections(user)
            return page(pages.app(bool(strava and strava.get("can_edit"))))
        return page(pages.loading()) if any(self._connections(user)) else redirect("/account")

    def _account(self, request, user) -> dict:
        strava, garmin = self._connections(user)
        problems = self._sync.problems(user["user_id"])
        return page(pages.account(user, strava, garmin, problems, request.query.get("notice")))

    def _data(self, request, user) -> dict:
        body = self._sync.data(user["user_id"])
        return compressed(body) if body else payload({"error": "no data"}, 404)

    def _synchronise(self, request, user) -> dict:
        utc = datetime.fromtimestamp(self._clock(), UTC).date()
        try:
            today = date.fromisoformat(request.form.get("day", ""))
        except ValueError:
            today = utc
        if abs(today - utc) > timedelta(1):
            today = utc
        only = "activities" if request.form.get("only") == "activities" else None
        return payload(self._sync.step(user["user_id"], today, request.form.get("force") == "1", only))

    def _snow_depth(self, request) -> dict:
        from athlete.snow import snow_or_empty

        window = int(self._clock()) // SNOW_WINDOW_SECONDS
        ttl = (window + 2) * SNOW_WINDOW_SECONDS
        if self._store.increment(f"SNOW#{request.source_ip}", f"WINDOW#{window}", ttl) > SNOW_ATTEMPTS:
            return payload({"error": "later"}, 429)
        body = (
            {"type": "FeatureCollection", "features": [], "when": None}
            if not self._snow
            else snow_or_empty(self._snow)
        )
        response = payload(body)
        response["headers"] = {**response["headers"], "cache-control": "public, max-age=300"}
        return response

    def _list_plans(self, request, user) -> dict:
        return payload({"plans": self._plans.all(user["user_id"])})

    def _save_plan(self, request, user) -> dict:
        try:
            return payload({"plans": self._plans.save(user["user_id"], request.form.get("plan", ""))})
        except InvalidPlan as error:
            return payload({"error": str(error)}, 400)

    def _delete_plan(self, request, user) -> dict:
        return payload({"plans": self._plans.delete(user["user_id"], request.form.get("id", ""))})

    def _activity(self, request, user) -> dict:
        sid = _number(request.path.removeprefix("/api/activity/"))
        if sid is None:
            return payload({"error": "unknown"}, 404)
        try:
            body = self._sync.activity(user["user_id"], sid)
        except OAuthError as error:
            logger.warning("Activity detail failed", exc_info=True)
            return payload({"error": "later" if error.status == 429 else "unavailable"}, 503)
        return compressed(body) if body else payload({"error": "unknown"}, 404)

    def _rename(self, request, user) -> dict:
        sid, name = _number(request.form.get("id", "")), " ".join(request.form.get("name", "").split())
        if not name or len(name) > NAME_LENGTH:
            return payload({"error": "name"}, 400)
        if sid is None:
            return payload({"error": "unknown"}, 404)
        strava, _ = self._connections(user)
        if not (strava and strava.get("can_edit")):
            return payload({"error": "permission"}, 403)
        try:
            saved = self._sync.rename(user["user_id"], sid, name)
        except Busy:
            return payload({"error": "busy"}, 409)
        except OAuthError as error:
            logger.warning("Renaming failed", exc_info=True)
            if error.status in (401, 403):
                return payload({"error": "permission"}, 403)
            return payload({"error": "later" if error.status == 429 else "unavailable"}, 503)
        return payload({"name": saved}) if saved else payload({"error": "unknown"}, 404)

    def _password_page(self, request, user) -> dict:
        return page(pages.password(user))

    def _set_password(self, request, user) -> dict:
        password = request.form.get("password", "")
        if len(password) not in PASSWORD_LENGTH:
            return page(pages.password(user, "Use between 12 and 128 characters."), 400)
        if password != request.form.get("confirm"):
            return page(pages.password(user, "The two passwords are different."), 400)
        self._store.put({"pk": f"EMAIL#{user['email']}", "sk": "PASSWORD", **user, **hash_password(password)})
        return redirect("/account?notice=password")

    def _strava_start(self, request, user) -> dict:
        flow = {"state": new_token(), "user_id": user["user_id"]}
        return redirect(
            self._strava.authorize_url(flow["state"]),
            [cookie(OAUTH, self._signer.sign("strava", flow, OAUTH_SECONDS), OAUTH_SECONDS)],
        )

    def _strava_callback(self, request, user) -> dict:
        clear = [cookie(OAUTH, "", 0)]
        flow = self._flow(request, "strava")
        if not flow or flow["user_id"] != user["user_id"]:
            return redirect("/account?notice=strava-expired", clear)
        if "code" not in request.query:
            return redirect("/account?notice=strava-cancelled", clear)
        granted = set(request.query.get("scope", "").replace(",", " ").split())
        if not self._strava.SCOPES <= granted:
            return redirect("/account?notice=strava-scope", clear)
        try:
            connection = self._strava.connect(request.query["code"])
        except OAuthError:
            logger.exception("Strava connection failed")
            return redirect("/account?notice=strava-failed", clear)
        previous, _ = self._connections(user)
        can_edit = self._strava.EDIT in granted
        self._store.put({"pk": f"USER#{user['user_id']}", "sk": "STRAVA", **connection, "can_edit": can_edit})
        if not previous or previous.get("athlete_id") != connection["athlete_id"]:
            self._sync.forget(user["user_id"], "strava")
        return redirect("/account?notice=strava-connected", clear)

    def _strava_disconnect(self, request, user) -> dict:
        key = (f"USER#{user['user_id']}", "STRAVA")
        connection = self._store.get(*key)
        if connection:
            try:
                connection = self._strava.refresh(connection)
                self._store.put(connection)
                self._strava.disconnect(connection)
            except OAuthError as error:
                if error.status not in (400, 401):
                    logger.exception("Strava disconnection failed")
                    return redirect("/account?notice=strava-failed")
            self._store.delete(*key)
            self._sync.forget(user["user_id"], "strava")
        return redirect("/account?notice=strava-disconnected")

    def _garmin_connect(self, request, user) -> dict:
        try:
            accepted = self._garmin.connect(user["user_id"], request.form.get("api_key", "").strip())
        except OAuthError:
            logger.exception("Garmin connection failed")
            return redirect("/account?notice=garmin-failed")
        if not accepted:
            return redirect("/account?notice=garmin-key")
        self._store.put({"pk": f"USER#{user['user_id']}", "sk": "GARMIN", "connected_at": int(self._clock())})
        self._sync.forget(user["user_id"], "garmin")
        return redirect("/account?notice=garmin-connected")

    def _garmin_disconnect(self, request, user) -> dict:
        self._garmin.disconnect(user["user_id"])
        self._store.delete(f"USER#{user['user_id']}", "GARMIN")
        self._sync.forget(user["user_id"], "garmin")
        return redirect("/account?notice=garmin-disconnected")


def _number(text: str) -> int | None:
    return int(text) if text.isascii() and text.isdigit() and len(text) < 20 else None
