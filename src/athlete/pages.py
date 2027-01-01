from html import escape

from athlete.web import link

LOGIN_ERRORS = {
    "password": "Wrong email or password.",
    "locked": "Too many attempts. Wait 15 minutes, or use Google.",
    "expired": "That sign-in expired. Please try again.",
    "cancelled": "Google sign-in was cancelled.",
    "google": "Google sign-in failed. Please try again.",
}
NOTICES = {
    "password": "Password saved. You can now sign in with your email.",
    "strava-connected": "Strava is connected.",
    "strava-disconnected": "Strava is disconnected.",
    "strava-cancelled": "Strava connection was cancelled.",
    "strava-expired": "That Strava request expired. Please try again.",
    "strava-scope": "Strava needs every box ticked to share your activities. Please try again.",
    "strava-failed": "Strava did not answer as expected. Please try again.",
    "garmin-connected": "Garmin Connect is connected.",
    "garmin-disconnected": "Garmin Connect is disconnected and your key is deleted here.",
    "garmin-key": "Garmin refused that key. Check that you copied all of it and that it has not expired.",
    "garmin-failed": "Garmin did not answer as expected. Please try again.",
}


CREDIT = (
    '<p class="credit">Background: <a href="https://commons.wikimedia.org/wiki/File:Alps_of_Switzerland_Sunset_over_Lake_Sils_(23506913123).jpg" rel="noopener">Sunset over Lake Sils</a> by Michael Kuhn, '
    '<a href="https://creativecommons.org/licenses/by/2.0/" rel="noopener">CC BY 2.0</a>, blurred and darkened.</p>'
)


def _document(title: str, content: str, user: dict | None = None) -> str:
    menu = (
        """<nav><a href="/account">Account</a><a href="/password">Password</a>
      <form method="post" action="/logout"><button class="link">Sign out</button></form></nav>"""
        if user
        else ""
    )
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <meta name="theme-color" content="#d2eef0">
  <title>{escape(title)} · Athlete</title>
  <link rel="icon" href="{link("favicon.svg")}" type="image/svg+xml">
  <link rel="stylesheet" href="{link("app.css")}">
</head>
<body>
  <div class="scene" aria-hidden="true"></div>
  <header><a class="mark" href="/"><i aria-hidden="true">t</i>Athlete</a>{menu}</header>
  <main>{content}</main>
  {CREDIT}
</body>
</html>"""


def _alert(text: str | None) -> str:
    return f'<p class="alert" role="status">{escape(text)}</p>' if text else ""


def message(title: str, text: str) -> str:
    return _document(title, f'<h1>{escape(title)}</h1><p class="lead">{escape(text)}</p><a class="btn solid" href="/">Back home</a>')


def login(error: str | None = None, email: str = "") -> str:
    return _document(
        "Sign in",
        f"""
    <div class="split">
      <div><h1>Every ride, run<br>and rest day.</h1>
        <p class="lead">Your training and health, in one place.</p></div>
      <section class="card">
        {_alert(LOGIN_ERRORS.get(error or ""))}
        <a class="btn solid wide" href="/auth/google">Continue with Google</a>
        <p class="or">or</p>
        <form method="post" action="/login">
          <label>Email<input type="email" name="email" value="{escape(email)}" autocomplete="username" required></label>
          <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
          <button class="btn ghost wide">Sign in</button>
        </form>
        <p class="after"><a href="/">Open the map without signing in</a></p>
      </section>
    </div>""",
    )


GARMIN_KEYS = "https://connect.garmin.com/app/settings/personalApiToken"


def _garmin_card(garmin: dict | None) -> str:
    if garmin:
        state = '<span class="tag on">Connected</span>'
        content = """<p>Your key is saved, encrypted, for your account only. Garmin emails you before it expires.</p>
        <form method="post" action="/garmin/disconnect"><button class="btn ghost">Disconnect</button></form>"""
    else:
        state = '<span class="tag">Not connected</span>'
        content = f"""<p>Sleep, heart rate, stress and recovery.
          <a href="{GARMIN_KEYS}" target="_blank" rel="noopener">Create a key in Garmin Connect</a>, then paste it here.</p>
        <form class="wide" method="post" action="/garmin/connect">
          <label>Personal API key<input type="password" name="api_key" maxlength="2048" autocomplete="off" required></label>
          <button class="btn solid">Connect Garmin</button>
        </form>"""
    return f'<section class="card"><div class="head"><h2>Garmin Connect</h2>{state}</div>{content}</section>'


def _strava_card(strava: dict | None) -> str:
    if strava:
        state = '<span class="tag on">Connected</span>'
        text = f"Linked to {escape(strava['athlete_name'])}. " + (
            "Athlete can read your activities and rename them."
            if strava.get("can_edit")
            else "Read-only access. To rename activities here, allow it on Strava."
        )
        allow = "" if strava.get("can_edit") else '<a class="btn strava" href="/strava/connect">Allow renaming</a>'
        action = f'{allow}<form method="post" action="/strava/disconnect"><button class="btn ghost">Disconnect</button></form>'
    else:
        state = '<span class="tag">Not connected</span>'
        text = "Rides, runs and every other activity. Athlete only changes a name when you edit it."
        action = '<a class="btn strava" href="/strava/connect">Connect with Strava</a>'
    return f'<section class="card"><div class="head"><h2>Strava</h2>{state}</div><p>{text}</p>{action}</section>'


def account(user: dict, strava: dict | None, garmin: dict | None, problems: dict, notice: str | None) -> str:
    refused = [name for key, name in (("garmin", "Garmin"), ("strava", "Strava")) if problems.get(key) == "reconnect"]
    if strava or garmin:
        lead = '<p class="lead">Your accounts, and the data they share with Athlete.</p>'
        action = '<p class="open"><a class="btn solid" href="/">Open my dashboard</a></p>'
    else:
        lead, action = '<p class="lead">Connect your accounts to see your health and training.</p>', ""
    return _document(
        "Account",
        f"""
    {_alert(NOTICES.get(notice or ""))}
    {_alert(f"{' and '.join(refused)} refused the saved access. Disconnect, then connect again." if refused else None)}
    <h1>Hello {escape(user["name"])}.</h1>
    {lead}{action}
    <div class="cards">
      {_strava_card(strava)}
      {_garmin_card(garmin)}
    </div>
    <p class="after">Disconnecting deletes the data that account shared.</p>""",
        user,
    )


def _screen(title: str, script: str, content: str, guest: bool = False) -> str:
    return f"""<!DOCTYPE html>
<html lang="en"{" data-guest" if guest else ""}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>{title}</title>
  <link rel="icon" href="{link("favicon.svg")}" type="image/svg+xml">
  <link rel="stylesheet" href="{link("sky.css")}">
  <script src="{link("theme-start.js")}"></script>
  <script type="module" src="{link(script)}"></script>
</head>
<body{" class=\"guest\"" if guest else ""}>
  <div class="scene" aria-hidden="true"></div>
  <header><a class="mark" href="/"><i aria-hidden="true">t</i>Athlete</a>{content}
  {CREDIT}
</body>
</html>"""


def app(can_rename: bool = False) -> str:
    return _screen(
        "Athlete",
        "sky.js",
        f"""<nav></nav>
    <div class="actions"><button id="refresh" class="icon" type="button" title="Get the latest from Garmin and Strava" aria-label="Refresh"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 12a8.5 8.5 0 1 1-2.4-5.9"/><path d="M20.5 4.5v5h-5"/></svg></button>
      <button id="theme" class="icon" type="button"></button><a href="/account">Account</a></div></header>
  <div id="notice" role="status" hidden></div>
  <main class="full" id="app"{" data-rename" if can_rename else ""}><noscript><p class="wait">Athlete needs JavaScript to draw your data.</p></noscript></main>""",
    )


def guest() -> str:
    return _screen(
        "Map, Athlete",
        "guest.js",
        """<nav></nav>
    <div class="actions"><button id="theme" class="icon" type="button"></button><a href="/login">Sign in</a></div></header>
  <main class="full" id="app"><noscript><p class="wait">The map needs JavaScript.</p></noscript></main>""",
        guest=True,
    )


def loading() -> str:
    return _screen(
        "Loading, Athlete",
        "loading.js",
        """<div class="actions"><a href="/account">Account</a></div></header>
  <main class="wait"><h1>Loading your data</h1>
    <p class="muted" id="step" role="status">Starting</p>
    <progress id="progress" max="1" value="0.02" aria-label="Loading"></progress>
    <p class="muted">The first time takes about a minute. Keep this page open.</p>
    <button class="btn" id="again" hidden>Try again</button>
    <noscript><p>Athlete needs JavaScript to load your data.</p></noscript></main>""",
    )


def password(user: dict, error: str | None = None) -> str:
    return _document(
        "Password",
        f"""
    <h1>Password</h1>
    <p class="lead">Set one to sign in as {escape(user["email"])} without Google.</p>
    <section class="card narrow">{_alert(error)}
      <form method="post" action="/password">
        <input type="hidden" name="username" value="{escape(user["email"])}" autocomplete="username">
        <label>New password<input type="password" name="password" minlength="12" maxlength="128" autocomplete="new-password" required></label>
        <label>Same again<input type="password" name="confirm" minlength="12" maxlength="128" autocomplete="new-password" required></label>
        <button class="btn solid">Save password</button>
      </form>
    </section>""",
        user,
    )
