import io

import pytest

from athlete.blobs import Blobs


class NoSuchKey(Exception):
    pass


class FakeS3:
    class exceptions:
        NoSuchKey = NoSuchKey

    def __init__(self):
        self.files = {}

    def put_object(self, Bucket, Key, Body, **_):
        self.files[Key] = Body

    def get_object(self, Bucket, Key):
        if Key not in self.files:
            raise NoSuchKey
        return {"Body": io.BytesIO(self.files[Key])}

    def get_paginator(self, _):
        return self

    def paginate(self, Bucket, Prefix):
        return [{"Contents": [{"Key": key} for key in self.files if key.startswith(Prefix)]}, {}]

    def delete_objects(self, Bucket, Delete):
        for item in Delete["Objects"]:
            del self.files[item["Key"]]


@pytest.fixture
def s3():
    return FakeS3()


@pytest.fixture
def blobs(s3):
    return Blobs(s3, "bucket")


def test_what_is_saved_can_be_read_back(blobs, s3):
    # given
    blobs.put("google:1", "data", {"steps": 9000})

    # when
    found = blobs.get("google:1", "data")

    # then
    assert found == {"steps": 9000} and blobs.get("google:2", "data") is None
    assert list(s3.files) == ["users/google-1/data.json.gz"]


def test_clearing_stays_inside_one_folder(blobs, s3):
    # given
    for user in ("google:1", "google:11"):
        for name in ("strava-activities", "garmin-health", "detail/90"):
            blobs.put(user, name, {})

    # when
    blobs.clear("google:1", "strava-")
    blobs.clear("google:1", "detail/")

    # then
    assert sorted(s3.files) == [
        "details/google-11/90.json.gz",
        "users/google-1/garmin-health.json.gz",
        "users/google-11/garmin-health.json.gz",
        "users/google-11/strava-activities.json.gz",
    ]
