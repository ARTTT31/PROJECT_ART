# Backend image for local parity with the deployment (see docker-compose.yml).
#
# The runtime lock is installed with `--require-hashes`, exactly like Render and
# CI do, so a swapped or tampered wheel fails the build instead of running.
FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# libpq is only needed at runtime by asyncpg's dependencies on some platforms;
# the slim image ships without it and asyncpg bundles its own driver, so no
# extra package is installed here.
COPY requirements.lock ./
RUN python -m pip install --upgrade pip && \
    pip install --require-hashes -r requirements.lock

COPY app ./app
COPY alembic ./alembic
COPY alembic.ini ./

EXPOSE 8080

# 0.0.0.0 is correct *inside* a container: it is the only address reachable from
# the compose network. Nothing binds to the host's public interfaces directly
# unless its port is published.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
