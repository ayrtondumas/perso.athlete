import base64
import hashlib
import hmac
import json
import secrets

SCRYPT = {"n": 2**15, "r": 8, "p": 3, "maxmem": 64 * 1024 * 1024, "dklen": 32}


def new_token() -> str:
    return secrets.token_urlsafe(32)


def pkce_challenge(verifier: str) -> str:
    return encode(hashlib.sha256(verifier.encode()).digest())


def encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


class Signer:
    def __init__(self, secret, clock):
        self._secret = secret
        self._clock = clock

    def sign(self, kind: str, data: dict, ttl: int) -> str:
        body = encode(json.dumps({"kind": kind, "exp": int(self._clock()) + ttl, "data": data}).encode())
        return f"{body}.{self._mac(body)}"

    def read(self, kind: str, token: str | None) -> dict | None:
        body, _, mac = (token or "").partition(".")
        if not hmac.compare_digest(mac.encode(), self._mac(body).encode()):
            return None
        payload = json.loads(decode(body))
        if payload["kind"] != kind or self._clock() >= payload["exp"]:
            return None
        return payload["data"]

    def _mac(self, body: str) -> str:
        return hmac.new(self._secret().encode(), body.encode(), hashlib.sha256).hexdigest()


def hash_password(password: str) -> dict:
    salt = secrets.token_bytes(16)
    return {"salt": encode(salt), "hash": encode(hashlib.scrypt(password.encode(), salt=salt, **SCRYPT))}


# Hashes even without a stored password, so the response time does not reveal whether one is set.
def verify_password(password: str, record: dict | None) -> bool:
    salt = decode(record["salt"]) if record else bytes(16)
    actual = hashlib.scrypt(password.encode(), salt=salt, **SCRYPT)
    return record is not None and hmac.compare_digest(actual, decode(record["hash"]))
