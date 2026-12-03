# syntax=docker/dockerfile:1
# The demo in one image: the Rust server (which also runs Reverb) and Node for the SSR bundle.
# Build from the repository root: docker build -f deploy/Dockerfile .

FROM node:22-trixie-slim AS web
ENV PNPM_HOME=/pnpm CI=true
RUN corepack enable
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY docs/package.json docs/
COPY packages packages
COPY demo/package.json demo/vite.config.ts demo/tsconfig.json demo/
COPY demo/resources demo/resources
COPY demo/public demo/public
# Only the demo and what it uses (the adapter); installing runs the adapter's `prepare` script, which builds it.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter inertia-ember-demo...
# Browsers reach Reverb through Caddy on the page's own host, over wss on 443. The key is public; the secret isn't.
ENV VITE_REVERB_APP_KEY=inertia-ember-demo VITE_REVERB_SCHEME=https VITE_REVERB_PORT=443
RUN pnpm --filter inertia-ember-demo build:ssr

FROM rust:1.100-slim-trixie AS server
WORKDIR /src
COPY demo/Cargo.toml demo/Cargo.lock demo/build.rs ./
COPY demo/src src
COPY demo/database database
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo build --release --locked && cp target/release/inertia-ember-demo /usr/local/bin/

FROM node:22-trixie-slim
LABEL org.opencontainers.image.source=https://github.com/betocantu93/inertia-ember
# The server's HTTP client, the one that calls the SSR server too, won't start without the system's root certificates.
COPY --from=server /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
WORKDIR /app
COPY --from=server /usr/local/bin/inertia-ember-demo /usr/local/bin/
COPY demo/resources/views resources/views
COPY --from=web /src/demo/public public
COPY --from=web /src/demo/bootstrap/ssr bootstrap/ssr
# The VM's startup script reads its compose file and Caddyfile from here, so they always match the image.
COPY deploy deploy
RUN mkdir -p storage/app storage/logs && chown -R node:node storage
USER node
ENV APP_ENV=production APP_DEBUG=false SERVER_HOST=0.0.0.0 LOG_CHANNEL=stderr INERTIA_SSR=true
EXPOSE 8000 8080
CMD ["sh", "deploy/start.sh"]
