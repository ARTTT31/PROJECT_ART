"""A 429 has to say *when* to retry, not only that it was refused.

The frontend reads `Retry-After` to show a countdown; without it the client
either retried immediately (and stayed blocked) or showed a generic error.
"""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.rate_limit import rate_limit_exceeded_handler, retry_after_seconds


class _Expiry:
    def get_expiry(self) -> int:
        return 42


class _Limit:
    def __init__(self) -> None:
        self.limit = _Expiry()


class _FakeExceeded(Exception):
    def __init__(self) -> None:
        super().__init__("10 per 1 minute")
        self.detail = "10 per 1 minute"
        self.limit = _Limit()


def test_retry_after_comes_from_the_limit_window():
    assert retry_after_seconds(_FakeExceeded()) == 42


def test_retry_after_falls_back_when_the_limit_is_unreadable():
    class Bare(Exception):
        pass

    assert retry_after_seconds(Bare(), fallback=60) == 60


def test_handler_sets_the_header_and_a_readable_message():
    app = FastAPI()
    app.add_exception_handler(_FakeExceeded, rate_limit_exceeded_handler)  # type: ignore[arg-type]

    @app.get("/limited")
    async def limited():  # pragma: no cover - the handler answers instead
        raise _FakeExceeded()

    with TestClient(app) as client:
        response = client.get("/limited")

    assert response.status_code == 429
    assert response.headers["Retry-After"] == "42"
    body = response.json()
    assert body["code"] == "rate_limited"
    assert body["retry_after"] == 42
    # Keep SlowAPI's own field so existing clients/tests keep reading it.
    assert body["error"].startswith("Rate limit exceeded")


@pytest.mark.parametrize("value", [0, -5, None])
def test_a_useless_value_uses_the_fallback(value):
    class Weird:
        detail = "x"

        class limit:  # noqa: N801 - mirrors slowapi's attribute shape
            @staticmethod
            def get_expiry():
                return value

    assert retry_after_seconds(Weird(), fallback=30) == 30
