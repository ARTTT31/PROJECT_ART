"""Per-page audience: which accounts may open one workspace page.

The card's switch answers "is the page open at all"; this endpoint answers "who
gets it" by writing each account's `accessible_pages`, the same column the
backend page gate reads.
"""

import json

from sqlalchemy import select

from conftest import seed_account
from app.models.user import User

ADMIN_EMAIL = "admin.audience@example.com"
PASSWORD = "SecretPass123"


async def _login(client, email):
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert resp.status_code == 200, resp.text
    token = client.cookies.get("csrf_token")
    if not token:
        token = (await client.get("/api/v1/auth/csrf")).json()["data"]["csrf_token"]
    client.headers["X-CSRF-Token"] = token


async def _make_admin(client, db_session):
    await seed_account(db_session, ADMIN_EMAIL, PASSWORD, name="Admin")
    admin = (await db_session.execute(select(User).where(User.email == ADMIN_EMAIL))).scalar_one()
    admin.role = "admin"
    await db_session.commit()
    await _login(client, ADMIN_EMAIL)


async def _pages_of(db_session, email):
    user = (await db_session.execute(select(User).where(User.email == email))).scalar_one()
    await db_session.refresh(user)
    return json.loads(user.accessible_pages) if user.accessible_pages else None


async def test_admin_grants_one_page_to_chosen_accounts(client, db_session):
    await _make_admin(client, db_session)
    chosen = await seed_account(db_session, "chosen@example.com", PASSWORD, name="Chosen")
    other = await seed_account(db_session, "other@example.com", PASSWORD, name="Other")

    resp = await client.put(
        "/api/v1/system/pages/camera/audience",
        json={"user_ids": [chosen.id]},
    )

    assert resp.status_code == 200, resp.text
    assert "camera" in (await _pages_of(db_session, "chosen@example.com"))
    # Untouched accounts keep whatever they had; nothing is granted by accident.
    assert "camera" not in (await _pages_of(db_session, "other@example.com"))
    assert other.id not in resp.json()["user_ids"]


async def test_empty_selection_takes_the_page_back(client, db_session):
    await _make_admin(client, db_session)
    chosen = await seed_account(db_session, "revoked@example.com", PASSWORD, name="Revoked")
    assert (
        await client.put("/api/v1/system/pages/camera/audience", json={"user_ids": [chosen.id]})
    ).status_code == 200

    resp = await client.put("/api/v1/system/pages/camera/audience", json={"user_ids": []})

    assert resp.status_code == 200, resp.text
    assert "camera" not in (await _pages_of(db_session, "revoked@example.com"))


async def test_a_required_page_cannot_be_assigned(client, db_session):
    await _make_admin(client, db_session)
    account = await seed_account(db_session, "required@example.com", PASSWORD, name="Req")

    resp = await client.put(
        "/api/v1/system/pages/dashboard/audience",
        json={"user_ids": [account.id]},
    )

    assert resp.status_code == 400, resp.text
    assert "ทุกบัญชี" in resp.json()["detail"]


async def test_unknown_page_and_plain_user_are_refused(client, db_session):
    await _make_admin(client, db_session)

    unknown = await client.put("/api/v1/system/pages/nope/audience", json={"user_ids": []})
    assert unknown.status_code == 404, unknown.text

    await seed_account(db_session, "plain.audience@example.com", PASSWORD, name="Plain")
    await client.post("/api/v1/auth/logout")
    await _login(client, "plain.audience@example.com")

    forbidden = await client.put("/api/v1/system/pages/camera/audience", json={"user_ids": []})
    assert forbidden.status_code == 403, forbidden.text
