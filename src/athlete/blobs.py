import gzip
import json


class Blobs:
    """Each person's health data, as compressed JSON under a folder of their own."""

    def __init__(self, s3, bucket: str):
        self._s3 = s3
        self._bucket = bucket

    def put(self, user_id: str, name: str, value) -> bytes:
        body = gzip.compress(json.dumps(value, separators=(",", ":"), default=float).encode(), 6, mtime=0)
        self._s3.put_object(
            Bucket=self._bucket,
            Key=self._key(user_id, name),
            Body=body,
            ContentType="application/json",
            ContentEncoding="gzip",
        )
        return body

    def raw(self, user_id: str, name: str) -> bytes | None:
        try:
            return self._s3.get_object(Bucket=self._bucket, Key=self._key(user_id, name))["Body"].read()
        except self._s3.exceptions.NoSuchKey:
            return None

    def get(self, user_id: str, name: str, default=None):
        body = self.raw(user_id, name)
        return default if body is None else json.loads(gzip.decompress(body))

    def clear(self, user_id: str, prefix: str) -> None:
        pages = self._s3.get_paginator("list_objects_v2").paginate(
            Bucket=self._bucket, Prefix=self._key(user_id, prefix, "")
        )
        for found in pages:
            keys = [{"Key": item["Key"]} for item in found.get("Contents", [])]
            if keys:
                self._s3.delete_objects(Bucket=self._bucket, Delete={"Objects": keys, "Quiet": True})

    # Details live under their own top folder, so the bucket can expire them after a week.
    def _key(self, user_id: str, name: str, suffix: str = ".json.gz") -> str:
        folder = "details" if name.startswith("detail/") else "users"
        return f"{folder}/{user_id.replace(':', '-')}/{name.removeprefix('detail/')}{suffix}"
