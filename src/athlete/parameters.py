import time
from typing import Callable


class Parameters:
    def __init__(self, ssm, ttl_seconds: float = 300, clock: Callable[[], float] = time.monotonic):
        self._ssm = ssm
        self._ttl = ttl_seconds
        self._clock = clock
        self._cache: dict[str, tuple[str, float]] = {}

    def __call__(self, name: str) -> str:
        now = self._clock()
        value, expires_at = self._cache.get(name, ("", 0.0))
        if now >= expires_at:
            value = self._ssm.get_parameter(Name=name, WithDecryption=True)["Parameter"]["Value"].strip()
            self._cache[name] = (value, now + self._ttl)
        return value


class Vault:
    def __init__(self, ssm):
        self._ssm = ssm

    def save(self, user_id: str, name: str, value: str) -> None:
        self._ssm.put_parameter(Name=self._path(user_id, name), Value=value, Type="SecureString", Overwrite=True)

    def read(self, user_id: str, name: str) -> str | None:
        try:
            return self._ssm.get_parameter(Name=self._path(user_id, name), WithDecryption=True)["Parameter"]["Value"]
        except self._ssm.exceptions.ParameterNotFound:
            return None

    def delete(self, user_id: str, name: str) -> None:
        try:
            self._ssm.delete_parameter(Name=self._path(user_id, name))
        except self._ssm.exceptions.ParameterNotFound:
            pass

    def _path(self, user_id: str, name: str) -> str:
        return f"/athlete/users/{user_id.replace(':', '-')}/{name}"
