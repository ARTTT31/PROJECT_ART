"""Image holiday imports: the model's answer is parsed, and the path is gated."""

import io

import pytest

from app.api.v1.endpoints import planner as planner_module
from app.services.ai_provider import AIProvider
from app.services.holiday_vision import parse_vision_holidays
from tests.conftest import TEST_USER_EMAIL, TEST_USER_PASSWORD, _login, seed_account


def _png() -> bytes:
    from PIL import Image

    buffer = io.BytesIO()
    Image.new("RGB", (4, 4), "white").save(buffer, format="PNG")
    return buffer.getvalue()


class TestParseVisionHolidays:
    def test_json_inside_a_code_fence_is_read(self):
        items, warnings = parse_vision_holidays(
            '```json\n[{"date":"2027-01-01","title":"วันขึ้นปีใหม่"},'
            '{"date":"2027-04-13","title":"วันสงกรานต์"}]\n```'
        )
        assert warnings == []
        assert [item["date"] for item in items] == ["2027-01-01", "2027-04-13"]

    def test_impossible_date_is_skipped_with_a_warning(self):
        items, warnings = parse_vision_holidays('[{"date":"2027-02-31","title":"ผิด"}]')
        assert items == []
        assert warnings

    def test_same_day_keeps_the_longer_title(self):
        items, _ = parse_vision_holidays(
            '[{"date":"2027-04-13","title":"สงกรานต์"},'
            '{"date":"2027-04-13","title":"วันสงกรานต์"}]'
        )
        assert len(items) == 1
        assert items[0]["title"] == "วันสงกรานต์"

    def test_an_answer_without_json_is_reported(self):
        items, warnings = parse_vision_holidays("ขอโทษครับ ผมอ่านภาพไม่ชัด")
        assert items == []
        assert warnings

    def test_trailing_bracket_note_does_not_break_json_array(self):
        items, warnings = parse_vision_holidays(
            '[{"date":"2027-01-01","title":"วันขึ้นปีใหม่"}] [หมายเหตุ: อ้างอิงประกาศ]'
        )
        assert warnings == []
        assert items == [{"date": "2027-01-01", "title": "วันขึ้นปีใหม่"}]


@pytest.mark.asyncio
async def test_image_import_needs_an_ai_provider(client, db_session) -> None:
    user = await seed_account(db_session, email=TEST_USER_EMAIL, role="user")
    await _login(client, user.email, TEST_USER_PASSWORD)

    response = await client.post(
        "/api/v1/planner/holidays/import",
        files={"file": ("announcement.png", _png(), "image/png")},
    )

    assert response.status_code == 422, response.text
    assert "AI" in response.json()["detail"]


@pytest.mark.asyncio
async def test_image_import_returns_the_dates_the_model_read(
    client, db_session, monkeypatch
) -> None:
    user = await seed_account(db_session, email=TEST_USER_EMAIL, role="user")
    await _login(client, user.email, TEST_USER_PASSWORD)

    monkeypatch.setattr(
        planner_module,
        "resolve_ai_provider",
        lambda: AIProvider("gemini", "test-key", model="gemini-3.8-flash"),
    )

    async def fake_read(_data: bytes, _provider: AIProvider):
        return [{"date": "2027-01-01", "title": "วันขึ้นปีใหม่"}], []

    monkeypatch.setattr(planner_module, "read_holiday_image", fake_read)

    response = await client.post(
        "/api/v1/planner/holidays/import",
        files={"file": ("announcement.png", _png(), "image/png")},
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["year"] == 2027
    assert len(body["items"]) == 1
    assert body["items"][0]["date"] == "2027-01-01"
    assert body["items"][0]["title"] == "วันขึ้นปีใหม่"


@pytest.mark.asyncio
async def test_a_disguised_image_is_rejected(client, db_session) -> None:
    user = await seed_account(db_session, email=TEST_USER_EMAIL, role="user")
    await _login(client, user.email, TEST_USER_PASSWORD)

    response = await client.post(
        "/api/v1/planner/holidays/import",
        files={"file": ("announcement.png", b"not an image", "image/png")},
    )

    assert response.status_code == 400, response.text


@pytest.mark.asyncio
async def test_scanned_pdf_falls_back_to_embedded_images(client, db_session, monkeypatch) -> None:
    from PIL import Image

    pdf_buf = io.BytesIO()
    Image.new("RGB", (40, 40), "white").save(pdf_buf, format="PDF")
    pdf_bytes = pdf_buf.getvalue()

    user = await seed_account(db_session, email=TEST_USER_EMAIL, role="user")
    await _login(client, user.email, TEST_USER_PASSWORD)

    monkeypatch.setattr(
        planner_module,
        "resolve_ai_provider",
        lambda: AIProvider("gemini", "test-key", model="gemini-3.8-flash"),
    )

    async def fake_read(_data: bytes, _provider: AIProvider):
        return [{"date": "2027-01-01", "title": "วันขึ้นปีใหม่"}], []

    monkeypatch.setattr(planner_module, "read_holiday_image", fake_read)

    response = await client.post(
        "/api/v1/planner/holidays/import",
        files={"file": ("scan.pdf", pdf_bytes, "application/pdf")},
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["year"] == 2027
    assert body["items"][0]["title"] == "วันขึ้นปีใหม่"
