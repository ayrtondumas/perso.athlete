import logging
import os
import time

import boto3

from athlete.app import App
from athlete.garmin import Garmin
from athlete.oauth import Google, Strava
from athlete.parameters import Parameters, Vault
from athlete.security import Signer
from athlete.store import DynamoStore

logging.getLogger().setLevel(logging.INFO)

_base_url = os.environ["BASE_URL"]
_ssm = boto3.client("ssm")
_parameters = Parameters(_ssm)
_app = App(
    _base_url,
    DynamoStore(boto3.resource("dynamodb").Table(os.environ["TABLE_NAME"])),
    Signer(lambda: _parameters("/athlete/session-secret"), time.time),
    Google(_parameters, f"{_base_url}/auth/google/callback", time.time),
    Strava(_parameters, f"{_base_url}/strava/callback", time.time),
    Garmin(Vault(_ssm)),
    time.time,
)


def handler(event, context):
    return _app.handle(event)
