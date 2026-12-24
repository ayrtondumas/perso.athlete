# perso.athlete

Private health and fitness tracker on `athlete.tonton.company`. For now: sign-in, and connecting a Strava account.

- Sign in with Google, or with an email and password. Only the emails in `/athlete/allowed-emails` get in.
- There is no sign-up: sign in with Google once, then set a password from the `Password` page.
- Strava is connected with OAuth2 and read-only scopes. Tokens stay in DynamoDB and never reach the browser.
- Garmin Connect needs Garmin's approval for API access, so it is not available yet.

## Setup

SSM parameters in `eu-north-1`, read at runtime:

| Parameter | What |
|---|---|
| `/athlete/google/client_id`, `/athlete/google/secret` | Google OAuth client |
| `/athlete/strava/client_id`, `/athlete/strava/secret` | Strava API application |
| `/athlete/session-secret`, `/athlete/allowed-emails` | Created by `scripts/create-parameters.sh` |

- Google redirect URI: `https://athlete.tonton.company/auth/google/callback`
- Strava authorization callback domain: `athlete.tonton.company`

## Development

```bash
uv run pytest -q
```

Pull requests run the tests. A merge to `main` deploys `infra/` with OpenTofu, using a short-lived AWS role. The domain, API and deploy role live in `perso.infra`.
