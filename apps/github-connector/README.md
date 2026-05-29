# Glide GitHub Connector

Standalone central GitHub App connector for Glide self-hosted instances.

This app is intended to run independently, for example on Vercel or a small
central server. It stores connector sessions and installation connections in
PostgreSQL/Neon and returns short-lived GitHub installation tokens to
authenticated Glide instances.

## Environment

See `.env.example`.

`GITHUB_APP_PRIVATE_KEY` may contain escaped newlines (`\n`), which are
normalized before signing GitHub App JWTs.

## Routes

- `GET /`
- `GET /api/health`
- `GET /connect`
- `GET /api/github/callback`
- `POST /api/repos`
- `POST /api/token`
- `POST /api/disconnect`
