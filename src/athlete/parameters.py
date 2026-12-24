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
