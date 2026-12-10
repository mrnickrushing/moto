# syntax=docker/dockerfile:1

# ---------- Stage 1: build the React frontend ----------
FROM node:26-bookworm-slim@sha256:367679cf9792759492a486e4aa4b421764d71a9546a6dae8aab81a99eb797b3e AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/yarn.lock ./
RUN npm install --global yarn@1.22.22 \
    && yarn install --frozen-lockfile --network-timeout 600000
COPY frontend/ ./
# Same-origin API: empty base URL makes the app call "/api" relative to its own host.
ARG REACT_APP_SENTRY_DSN=""
ARG RAILWAY_GIT_COMMIT_SHA=""
ARG REACT_APP_SENTRY_RELEASE=${RAILWAY_GIT_COMMIT_SHA}
ENV REACT_APP_BACKEND_URL=""
ENV REACT_APP_SENTRY_DSN=${REACT_APP_SENTRY_DSN}
ENV REACT_APP_SENTRY_ENVIRONMENT=production
ENV REACT_APP_SENTRY_RELEASE=${REACT_APP_SENTRY_RELEASE}
ENV CI=false
ENV NODE_ENV=production
RUN yarn build

# ---------- Stage 2: Python runtime that serves API + built frontend ----------
FROM python:3.14-slim@sha256:cea0e6040540fb2b965b6e7fb5ffa00871e632eef63719f0ea54bca189ce14a6 AS runtime
WORKDIR /app/backend
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    ENVIRONMENT=production
COPY backend/requirements-deploy.txt ./
RUN pip install -r requirements-deploy.txt
RUN addgroup --system app && adduser --system --ingroup app app
COPY --chown=app:app backend/ ./
# The waiver and rules wording, shared with the site (see backend/agreements.py).
COPY --chown=app:app frontend/src/data/agreements.json ./agreements.json
COPY --from=frontend --chown=app:app /app/frontend/build /app/frontend/build
USER app
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["python", "-c", "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:' + os.environ.get('PORT', '8000') + '/api/', timeout=3)"]
CMD ["sh", "-c", "uvicorn server:app --host 0.0.0.0 --port ${PORT:-8000} --no-server-header --no-access-log"]
