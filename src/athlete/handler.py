import logging
import os
import time

import boto3

from athlete.app import App
from athlete.blobs import Blobs
from athlete.garmin import Garmin
from athlete.garmin_data import GarminData
from athlete.oauth import Google, Strava
from athlete.plans import Plans
from athlete.parameters import Parameters, Vault
from athlete.security import Signer
from athlete.snow import Snow
from athlete.store import DynamoStore
from athlete.strava_data import StravaData
from athlete.sync import Sync

logging.getLogger().setLevel(logging.INFO)

_base_url = os.environ["BASE_URL"]
_ssm = boto3.client("ssm")
_parameters = Parameters(_ssm)
_store = DynamoStore(boto3.resource("dynamodb").Table(os.environ["TABLE_NAME"]))
_blobs = Blobs(boto3.client("s3"), os.environ["DATA_BUCKET"])
_strava = Strava(_parameters, f"{_base_url}/strava/callback", time.time)
_garmin = Garmin(Vault(_ssm), time.time)
_app = App(
    _base_url,
    _store,
    Signer(lambda: _parameters("/athlete/session-secret"), time.time),
    Google(_parameters, f"{_base_url}/auth/google/callback", time.time),
    _strava,
    _garmin,
    Sync(_store, _blobs, _garmin, GarminData(), _strava, StravaData(), time.time),
    Plans(_blobs),
    time.time,
    Snow(clock=time.time),
)


def handler(event, context):
    return _app.handle(event)
