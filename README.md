# perso.athlete

Health and fitness tracker on `athlete.tonton.company`. It combines Garmin and Strava into three pages: today's advice, long-term progress, and every activity with a 3D map. The Map tab is public: anyone can plan a route without signing in.

- Anyone can sign in with Google. Each account only sees its own data.
- Without an account, planned routes stay in that browser. Sign in to save them on the account and use them on another device.
- To also use an email and password, sign in with Google once, then set one from the `Password` page.
- Strava is connected with OAuth2. The `activity:write` scope is optional and only used by `POST /api/rename`, when someone edits an activity's name. Tokens stay in DynamoDB and never reach the browser.
- Garmin Connect uses each person's own Personal API key, pasted on the account page. Garmin checks it, then it is saved under `/athlete/users/<user id>/garmin` in SSM and never reaches the browser again.

## How the data flows

- The page opens with what is already saved, then calls `POST /api/sync` in short steps. The first load reads a year of health and up to 1,000 activities; later ones read the last few weeks.
- It refreshes when the page opens or comes back into view, at most every 15 minutes, or when someone presses a refresh button.
- `merge.py` counts a session recorded on both services once. Garmin's numbers win, and Strava adds the name, route and recording.
- Everything is stored per person in the private bucket `athlete-data-<account id>`. Details of an activity are fetched when it is opened and expire after 7 days. Disconnecting an account deletes what it shared.
- Strava allows 100 reads per 15 minutes for the whole application, so the power history stops early and resumes at a later refresh.
- Activity maps have two looks: Relief, drawn as contour lines from AWS terrain data, and Nature, with images from swisstopo, IGN and EOX. Roads, places and peak names come from OpenFreeMap. The Map tab uses the same images. They see the area viewed, never the route.
- The Map tab also uses OpenFreeMap for the paths, Valhalla (run by FOSSGIS) to follow them, swisstopo in Switzerland and IGN in France for the topographic map and slopes over 30°, swisstopo for ski tours, and Photon to find places. Ski touring can also show current snow depth from MeteoSwiss stations on geo.admin.ch, SLF IMIS and study-plot stations, and Météo-France mountain stations. The SLF and Météo-France readings are fetched by the site, because those sources are not available as browser map tiles. That snow endpoint is public, cached for a few minutes, and limited per address. Valhalla and swisstopo receive the points of the route being planned, and Photon the text searched for. Signed-in routes stay in the private bucket. Unsigned routes stay in the browser.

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
npm ci && npm run build   # bundles web/ into src/athlete/static
uv run pytest -q
```

Pull requests run the tests. A merge to `main` deploys `infra/` with OpenTofu, using a short-lived AWS role. The domain, API, data bucket and deploy role live in `perso.infra`.

The blurred background is [Sunset over Lake Sils](https://commons.wikimedia.org/wiki/File:Alps_of_Switzerland_Sunset_over_Lake_Sils_(23506913123).jpg) by Michael Kuhn, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/). Fitness is a 42-day EWMA of daily Garmin `activityTrainingLoad` (with the site’s existing estimates when heart rate is missing). Fatigue is a 7-day EWMA of the same load. Form is fitness minus fatigue.
