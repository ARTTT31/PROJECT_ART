#!/usr/bin/env python
"""Dump the database to a gzipped file and prune dumps older than N days.

Why this exists: the hosted deployment runs on a plan with no automatic
database backups, and every row a user owns (accounts, cameras, finance,
reminders) lives in that one database. A dump scheduled daily is the difference
between "restore from yesterday" and "everything is gone".

Usage:

    DATABASE_URL=postgresql://... python backend/scripts/ops/dump_db.py \
        --output-dir backups --keep-days 14

``pg_dump`` is used for PostgreSQL (the client binary is preinstalled on the
GitHub runner). SQLite — the local development database — is copied with
SQLite's own online-backup API so a running dev server cannot produce a torn
copy. Dumps are named ``workspace-YYYYmmddTHHMMSSZ.sql.gz`` and pruning only
ever touches files that match that pattern.
"""

from __future__ import annotations

import argparse
import gzip
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable
from urllib.parse import unquote, urlsplit

DUMP_PREFIX = "workspace-"
DUMP_SUFFIX = ".sql.gz"


def parse_database_url(database_url: str) -> tuple[str, dict[str, str]]:
    """Return ``("postgres", env)`` or ``("sqlite", {"path": ...})``.

    The driver suffix (``+asyncpg``, ``+aiosqlite``) is not part of what
    ``pg_dump`` wants, so it is stripped before the URL is split.
    """
    raw = (database_url or "").strip()
    if not raw:
        raise SystemExit("DATABASE_URL is not set")

    scheme, _, rest = raw.partition("://")
    if not rest:
        raise SystemExit(f"DATABASE_URL is not a URL: {raw[:20]}…")
    base_scheme = scheme.split("+", 1)[0].lower()

    if base_scheme.startswith("sqlite"):
        # sqlite:///relative.db / sqlite:////absolute.db
        path = rest
        if path.startswith("/") and not path.startswith("//"):
            path = path[1:]
        path = path.split("?", 1)[0]
        return "sqlite", {"path": path}

    if base_scheme not in ("postgres", "postgresql"):
        raise SystemExit(f"Unsupported database scheme: {scheme}")

    parts = urlsplit(f"postgresql://{rest}")
    database = (parts.path or "").lstrip("/")
    if not database:
        raise SystemExit("DATABASE_URL has no database name")
    env = {
        "PGHOST": parts.hostname or "localhost",
        "PGPORT": str(parts.port or 5432),
        "PGDATABASE": database,
    }
    if parts.username:
        env["PGUSER"] = unquote(parts.username)
    if parts.password:
        env["PGPASSWORD"] = unquote(parts.password)
    return "postgres", env


def dump_name(now: datetime) -> str:
    stamp = now.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    return f"{DUMP_PREFIX}{stamp}{DUMP_SUFFIX}"


def prune(output_dir: Path, keep_days: int, now: datetime | None = None) -> list[Path]:
    """Delete dumps older than ``keep_days``; returns what was removed.

    Only files this script wrote are considered, so a stray file in the output
    directory is never deleted.
    """
    now = now or datetime.now(timezone.utc)
    cutoff = now - timedelta(days=keep_days)
    removed: list[Path] = []
    for path in sorted(output_dir.glob(f"{DUMP_PREFIX}*{DUMP_SUFFIX}")):
        stamp = path.name[len(DUMP_PREFIX) : -len(DUMP_SUFFIX)]
        try:
            written = datetime.strptime(stamp, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
        except ValueError:
            continue
        if written < cutoff:
            path.unlink(missing_ok=True)
            removed.append(path)
    return removed


def _dump_postgres(env: dict[str, str], target: Path, runner: Callable[..., object]) -> None:
    if shutil.which("pg_dump") is None:
        raise SystemExit("pg_dump is not on PATH; install the PostgreSQL client")
    full_env = {**os.environ, **env}
    with tempfile.TemporaryFile() as raw:
        result = runner(
            ["pg_dump", "--no-owner", "--no-privileges", "--clean", "--if-exists"],
            env=full_env,
            stdout=raw,
            stderr=subprocess.PIPE,
        )
        # subprocess.run returns a CompletedProcess; a caller-supplied runner in
        # tests returns None and is trusted.
        returncode = getattr(result, "returncode", 0)
        stderr = getattr(result, "stderr", b"") or b""
        if returncode != 0:
            raise SystemExit(
                "pg_dump failed: " + stderr.decode("utf-8", "replace").strip()[:500]
            )
        raw.seek(0)
        with gzip.open(target, "wb") as out:
            shutil.copyfileobj(raw, out)


def _dump_sqlite(path: str, target: Path) -> None:
    source = Path(path)
    if not source.exists():
        raise SystemExit(f"SQLite database not found: {path}")
    with tempfile.TemporaryDirectory() as tmp:
        fresh = Path(tmp) / "snapshot.db"
        # SQLite's own backup API: safe even while a dev server is writing.
        # `closing` (not the bare `with`, which only wraps a transaction) so both
        # handles are released before the file is opened on Windows.
        with closing(sqlite3.connect(source)) as src, closing(sqlite3.connect(fresh)) as dst:
            src.backup(dst)
        with gzip.open(target, "wb") as out, open(fresh, "rb") as handle:
            shutil.copyfileobj(handle, out)


def dump(
    database_url: str,
    output_dir: Path,
    keep_days: int = 14,
    now: datetime | None = None,
    runner: Callable[..., object] = subprocess.run,
) -> Path:
    """Write one dump and prune old ones; returns the new file's path."""
    now = now or datetime.now(timezone.utc)
    output_dir.mkdir(parents=True, exist_ok=True)
    target = output_dir / dump_name(now)

    kind, info = parse_database_url(database_url)
    if kind == "postgres":
        _dump_postgres(info, target, runner)
    else:
        _dump_sqlite(info["path"], target)

    if not target.exists() or target.stat().st_size == 0:
        target.unlink(missing_ok=True)
        raise SystemExit("dump produced an empty file")

    prune(output_dir, keep_days, now)
    return target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output-dir",
        default=os.environ.get("BACKUP_DIR", "backups"),
        help="where dumps are written (default: ./backups)",
    )
    parser.add_argument(
        "--keep-days",
        type=int,
        default=int(os.environ.get("BACKUP_KEEP_DAYS", "14")),
        help="delete dumps older than this many days (default: 14)",
    )
    args = parser.parse_args(argv)

    target = dump(
        os.environ.get("DATABASE_URL", ""),
        Path(args.output_dir),
        keep_days=args.keep_days,
    )
    print(f"[backup] wrote {target} ({target.stat().st_size / 1024:.1f} KiB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
