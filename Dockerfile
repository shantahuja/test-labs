# CI base image — pre-installs Playwright + Chromium so every build does
# not re-download ~111 Debian packages.
#
# Build once per Playwright version and cache. The Jenkinsfile's
# 'Ensure CI Base Image' stage handles rebuilds automatically when the
# Playwright version in pnpm-lock.yaml changes.
#
# Usage:
#   docker build \
#     --build-arg PLAYWRIGHT_VERSION=1.58.2 \
#     --build-arg PNPM_VERSION=10.33.0 \
#     -t test-labs-ci-base:pw-1.58.2-pnpm-10.33.0-r1 \
#     .

ARG NODE_VS=node:24-slim
ARG PLATFORM=linux/amd64

FROM --platform=$PLATFORM $NODE_VS

ARG PLAYWRIGHT_VERSION
RUN test -n "$PLAYWRIGHT_VERSION" || \
    (echo "Error: PLAYWRIGHT_VERSION build arg is required" && exit 1)

ARG PNPM_VERSION=10.33.0
RUN test -n "$PNPM_VERSION" || \
    (echo "Error: PNPM_VERSION build arg is required" && exit 1)

RUN corepack enable && corepack prepare pnpm@${PNPM_VERSION} --activate

# Install Playwright Chromium + system deps (fonts, libdrm, etc.)
RUN npx playwright@${PLAYWRIGHT_VERSION} install --with-deps chromium

# System packages needed at runtime:
#   git   - branch detection
#   curl  - health-checks the instance
RUN apt-get update && \
    apt-get install -y --no-install-recommends git curl && \
    rm -rf /var/lib/apt/lists/*
