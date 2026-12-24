# perso.athlete

Health and fitness tracker on `athlete.tonton.company`. For now: sign-in, and connecting a Strava account.

- Anyone can sign in with Google. Each account only sees its own data.
- To also use an email and password, sign in with Google once, then set one from the `Password` page.
- Strava is connected with OAuth2 and read-only scopes. Tokens stay in DynamoDB and never reach the browser.
- Garmin Connect uses each person's own Personal API key, pasted on the home page. Garmin checks it, then it is saved under `/athlete/users/<user id>/garmin` in SSM and never reaches the browser again.

## Setup

SSM parameters in `eu-north-1`, read at runtime:

| Parameter | What |
|---|---|
| `/clients/google/client_id`, `/clients/google/secret` | Google OAuth client, shared between apps |
| `/clients/strava/client_id`, `/clients/strava/secret` | Strava API application, shared with `perso.ayride` |
| `/athlete/users/<user id>/garmin` | Garmin keys, written by the app |
| `/athlete/session-secret` | Signs login cookies, created by `scripts/create-parameters.sh` |

- Google redirect URI: `https://athlete.tonton.company/auth/google/callback`
- Strava authorization callback domain: `tonton.company`

## Development

```bash
uv run pytest -q
```

Pull requests run the tests. A merge to `main` deploys `infra/` with OpenTofu, using a short-lived AWS role. The domain, API and deploy role live in `perso.infra`.
