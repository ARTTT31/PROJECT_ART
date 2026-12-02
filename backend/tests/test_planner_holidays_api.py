"""Per-account holiday calendar API and isolation tests."""

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app
from tests.conftest import TEST_USER_EMAIL, TEST_USER_PASSWORD, _login, seed_account


@pytest.mark.asyncio
async def test_regular_user_can_save_and_remove_a_holiday_year(client, db_session) -> None:
    # seed_account defaults to role="user": no admin rights.
    user = await seed_account(db_session, email=TEST_USER_EMAIL, role="user")
    await _login(client, user.email, TEST_USER_PASSWORD)

    saved = await client.put(
        "/api/v1/planner/holidays",
        json={
            "year": 2027,
            "items": [
                {"date": "2027-01-01", "title": "วันขึ้นปีใหม่"},
                {"date": "2027-04-13", "title": "สงกรานต์"},
            ],
        },
    )
    assert saved.status_code == 200, saved.text
    assert len(saved.json()["years"]["2027"]) == 2

    listed = await client.get("/api/v1/planner/holidays")
    assert [item["title"] for item in listed.json()["years"]["2027"]] == [
        "วันขึ้นปีใหม่",
        "สงกรานต์",
    ]

    removed = await client.delete("/api/v1/planner/holidays/2027")
    assert removed.status_code == 200, removed.text
    assert "2027" not in removed.json()["years"]


@pytest.mark.asyncio
async def test_company_holidays_are_isolated_per_user(client, db_session) -> None:
    owner = await seed_account(db_session, email=TEST_USER_EMAIL, role="admin")
    other = await seed_account(
        db_session, email="user01@example.com", username="User01", role="user"
    )

    await _login(client, owner.email, TEST_USER_PASSWORD)
    saved = await client.put(
        "/api/v1/planner/holidays",
        json={
            "year": 2027,
            "items": [{"date": "2027-01-01", "title": "หยุดบริษัทของแอดมิน"}],
        },
    )
    assert saved.status_code == 200, saved.text

    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="https://testserver.local"
    ) as client_b:
        await _login(client_b, other.email, TEST_USER_PASSWORD)
        other_cal = await client_b.get("/api/v1/planner/holidays")
        assert other_cal.status_code == 200
        assert other_cal.json()["years"] == {}

        # Another account cannot delete or modify the owner's calendar.
        delete_attempt = await client_b.delete("/api/v1/planner/holidays/2027")
        assert delete_attempt.status_code == 404

    owner_cal = await client.get("/api/v1/planner/holidays")
    assert [item["title"] for item in owner_cal.json()["years"]["2027"]] == [
        "หยุดบริษัทของแอดมิน"
    ]


@pytest.mark.asyncio
async def test_holiday_import_stays_signed_in_only(client) -> None:
    response = await client.post(
        "/api/v1/planner/holidays/import",
        files={"file": ("holidays.pdf", b"%PDF-1.4 test", "application/pdf")},
    )
    assert response.status_code == 401
