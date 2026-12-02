"""Tests for the scheduled database dump (scripts/ops/dump_db.py).

The script is what stands between a lost database and "restore yesterday", so
the parts that can be wrong without anyone noticing are pinned here: URL
parsing (a wrong host silently dumps nothing), pruning (a wrong cutoff deletes
the newest dump), and the SQLite path used by local runs.
"""

import gzip
import importlib.util
import sqlite3
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "ops" / "dump_db.py"
spec = importlib.util.spec_from_file_location("dump_db", SCRIPT)
assert spec and spec.loader
dump_db = importlib.util.module_from_spec(spec)
sys.modules["dump_db"] = dump_db
spec.loader.exec_module(dump_db)


def test_postgres_url_is_split_into_pg_env():
    kind, env = dump_db.parse_database_url(
        "postgresql+asyncpg://app:p%40ss@db.example.com:6543/workspace?ssl=require"
    )

    assert kind == "postgres"
    assert env == {
        "PGHOST": "db.example.com",
        "PGPORT": "6543",
        "PGDATABASE": "workspace",
        "PGUSER": "app",
        "PGPASSWORD": "p@ss",
    }


def test_a_blank_url_refuses_instead_of_dumping_an_empty_file():
    with pytest.raises(SystemExit):
        dump_db.parse_database_url("")


def test_sqlite_url_keeps_the_path_only():
    kind, info = dump_db.parse_database_url("sqlite+aiosqlite:///./workspace.db")

    assert kind == "sqlite"
    assert info == {"path": "./workspace.db"}


def test_sqlite_dump_is_a_readable_copy(tmp_path):
    source = tmp_path / "dev.db"
    with sqlite3.connect(source) as conn:
        conn.execute("CREATE TABLE t (value TEXT)")
        conn.execute("INSERT INTO t VALUES ('kept')")

    target = dump_db.dump(f"sqlite:///{source.as_posix()}", tmp_path / "out")

    assert target.name.startswith("workspace-")
    restored = tmp_path / "restored.db"
    with gzip.open(target, "rb") as handle, open(restored, "wb") as out:
        out.write(handle.read())
    with sqlite3.connect(restored) as conn:
        assert conn.execute("SELECT value FROM t").fetchone()[0] == "kept"


def test_prune_removes_only_dumps_older_than_the_window(tmp_path):
    now = datetime(2026, 12, 2, 3, 0, tzinfo=timezone.utc)
    old = tmp_path / dump_db.dump_name(now - timedelta(days=20))
    fresh = tmp_path / dump_db.dump_name(now - timedelta(days=1))
    stranger = tmp_path / "notes.txt"
    for path in (old, fresh, stranger):
        path.write_bytes(b"x")

    removed = dump_db.prune(tmp_path, keep_days=14, now=now)

    assert removed == [old]
    assert fresh.exists()
    assert stranger.exists()


def test_a_failed_pg_dump_leaves_no_partial_file(tmp_path):
    class Result:
        returncode = 1
        stderr = b"connection refused"

    with pytest.raises(SystemExit):
        dump_db.dump(
            "postgresql://app:secret@db.example.com/workspace",
            tmp_path,
            runner=lambda *args, **kwargs: Result(),
        )

    assert list(tmp_path.glob("workspace-*")) == []
