import hmac
import logging

from athlete import pages
from athlete.oauth import OAuthError
from athlete.security import hash_password, new_token, verify_password
from athlete.web import Request, asset, cookie, page, redirect

SESSION = "__Host-athlete_session"
OAUTH = "__Host-athlete_oauth"
SESSION_SECONDS = 7 * 24 * 3600
OAUTH_SECONDS = 600
LOGIN_WINDOW_SECONDS = 900
LOGIN_ATTEMPTS = 10
PASSWORD_LENGTH = range(12, 129)
EMAIL_LENGTH = 254

logger = logging.getLogger(__name__)


class App:
    def __init__(self, base_url, store, signer, google, strava, garmin, clock):
        self._base_url = base_url
        self._store = store
        self._signer = signer
        self._google = google
        self._strava = strava
        self._garmin = garmin
        self._clock = clock
        self._public = {
            ("GET", "/health"): self._health,
            ("GET", "/login"): self._login_page,
            ("POST", "/login"): self._login,
            ("GET", "/auth/google"): self._google_start,
            ("GET", "/auth/google/callback"): self._google_callback,
        }
        self._private = {
            ("GET", "/"): self._home,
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
            return page(pages.message("Something broke", "Please try again in a moment."), 500)

    def _route(self, request: Request) -> dict:
        if request.method == "GET" and request.path.startswith("/static/"):
            return asset(request.path.removeprefix("/static/")) or self._not_found()
        if request.method == "POST" and request.headers.get("origin") != self._base_url:
            return page(pages.message("Request refused", "This form was not sent from this site."), 403)
        route = (request.method, request.path)
        if route in self._public:
            return self._public[route](request)
        if route in self._private:
            user = self._user(request)
            return self._private[route](request, user) if user else redirect("/login")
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

    def _home(self, request, user) -> dict:
        strava = self._store.get(f"USER#{user['user_id']}", "STRAVA")
        garmin = self._store.get(f"USER#{user['user_id']}", "GARMIN")
        return page(pages.home(user, strava, garmin, request.query.get("notice")))

    def _password_page(self, request, user) -> dict:
        return page(pages.password(user))

    def _set_password(self, request, user) -> dict:
        password = request.form.get("password", "")
        if len(password) not in PASSWORD_LENGTH:
            return page(pages.password(user, "Use between 12 and 128 characters."), 400)
        if password != request.form.get("confirm"):
            return page(pages.password(user, "The two passwords are different."), 400)
        self._store.put({"pk": f"EMAIL#{user['email']}", "sk": "PASSWORD", **user, **hash_password(password)})
        return redirect("/?notice=password")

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
            return redirect("/?notice=strava-expired", clear)
        if "code" not in request.query:
            return redirect("/?notice=strava-cancelled", clear)
        if not self._strava.SCOPES <= set(request.query.get("scope", "").replace(",", " ").split()):
            return redirect("/?notice=strava-scope", clear)
        try:
            connection = self._strava.connect(request.query["code"])
        except OAuthError:
            logger.exception("Strava connection failed")
            return redirect("/?notice=strava-failed", clear)
        self._store.put({"pk": f"USER#{user['user_id']}", "sk": "STRAVA", **connection})
        return redirect("/?notice=strava-connected", clear)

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
                    return redirect("/?notice=strava-failed")
            self._store.delete(*key)
        return redirect("/?notice=strava-disconnected")

    def _garmin_connect(self, request, user) -> dict:
        try:
            accepted = self._garmin.connect(user["user_id"], request.form.get("api_key", "").strip())
        except OAuthError:
            logger.exception("Garmin connection failed")
            return redirect("/?notice=garmin-failed")
        if not accepted:
            return redirect("/?notice=garmin-key")
        self._store.put({"pk": f"USER#{user['user_id']}", "sk": "GARMIN", "connected_at": int(self._clock())})
        return redirect("/?notice=garmin-connected")

    def _garmin_disconnect(self, request, user) -> dict:
        self._garmin.disconnect(user["user_id"])
        self._store.delete(f"USER#{user['user_id']}", "GARMIN")
        return redirect("/?notice=garmin-disconnected")
