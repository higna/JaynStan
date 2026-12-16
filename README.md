# JaynStan

JaynStan is a creative services portfolio, being upgraded into a platform where creatives can manage profiles, promote services, and share work.

## Monorepo layout

- `apps/client` - TypeScript React and Vite client (port 2000)
- `apps/server` - TypeScript NestJS API (port 2500)
- `docker-compose.yml` - local PostgreSQL (port 2555) and Redis (port 2525)

All environment configuration lives in the repository root. The API loads `./.env` from the root, and Vite reads its environment variables from the same location.

## Local development

1. Install Node.js and Docker Desktop.
2. Copy `.env.example` to `.env` in the repository root and update the values.
3. Install dependencies with `npm install`.
4. Start PostgreSQL, Redis, the API and client with `npm run dev`.

`npm run dev` starts PostgreSQL and Redis, waits for them to become healthy, then starts the API and client. Use `npm run dev:server` or `npm run dev:client` to start one app separately. `npm run db:up` and `npm run db:down` manage only PostgreSQL and Redis.

Database migrations are numbered SQL files in `apps/server/src/database/migrations` and are applied automatically when the API starts. You can apply pending migrations directly with `npm run migration:run`, inspect them with `npm run migration:show`, or create a numbered SQL template with `npm run migration:generate -- AddInvoiceTables`. SQL migrations do not have automatic rollback; add and review a forward migration for schema changes.

The dashboard includes a business invoice and rate-card workspace. Invited users start a three-day trial when they activate their account; administrator roles have access automatically, and admins can grant additional access from user management. The superadmin sets monthly and annual Paystack membership prices in the dashboard. Amounts are entered in naira and sent to Paystack in kobo. Set `PAYSTACK_CALLBACK_URL` to the production frontend URL plus `/dashboard/invoices` (or leave it unset to derive that URL from `PUBLIC_URL`). Configure the Paystack webhook URL as `${BACKEND_URL}/api/invoices/membership/paystack-webhook`; the endpoint verifies Paystack's SHA-512 signature using `PAYSTACK_WEBHOOK_SIGNING_SECRET`, falling back to `PAYSTACK_SECRET_KEY`, and processes successful charge events. This uses Paystack-hosted checkout, so a browser public key is not required.

The API welcome page is `http://localhost:2500/`, Swagger is at `/api/docs`, and the health dashboard is at `/health` (with `/health/live`, `/health/ready`, and `/health/data`). Admins can manage keep-alive from the admin overview using the authenticated `/api/health/keep-alive` endpoints. The client runs at `http://localhost:2000` and proxies `/api` requests to the API during development. Keep-alive is off by default; when enabled it persists the setting in Redis and pings the API every ten minutes.

Cloudinary and Brevo credentials are reserved in the root environment template for image and email features. Account creation, uploads, and the superadmin seed workflow are planned next.

Authentication is planned to support Google OAuth and three application roles: `user`, `admin`, and `superadmin`.

See [the platform flow document](docs/platform-flows.md) for the agreed signup, provider review, service contact, messaging, support, and listing flows.

## VPS deployment with Docker Compose

The Docker Compose production stack runs the API, static client, PostgreSQL, and Redis on one VPS. Put Caddy or another HTTPS reverse proxy in front of the web and API containers.

1. Create a Linux VPS with Docker Engine and the Docker Compose plugin. Point DNS records for `example.com` and `api.example.com` to the VPS. Allow SSH, HTTP, and HTTPS through the firewall; the app ports are bound to loopback.
2. Clone the repository, copy `.env.example` to `.env`, and set production values for `NODE_ENV`, `FRONTEND_URL`, `PUBLIC_URL`, `BACKEND_URL`, `VITE_API_URL`, `JWT_SECRET`, and `POSTGRES_PASSWORD`. Set the Google OAuth callback URL to `https://api.example.com/api/auth/google/callback`. Configure mail and Cloudinary values when those features are enabled. Use a URL-safe PostgreSQL password because Compose builds `DATABASE_URL` from the PostgreSQL credentials.
3. Build and start the stack:

   ```sh
   docker compose up -d --build
   docker compose ps
   docker compose logs -f server
   ```

   The API applies pending SQL migrations during startup. PostgreSQL and Redis data live in named volumes. The client embeds `VITE_API_URL` at build time; rebuild the web image after changing it.
4. Configure Caddy with the public domains:

   ```caddyfile
   example.com {
       reverse_proxy 127.0.0.1:2000
   }

   api.example.com {
       reverse_proxy 127.0.0.1:2500
   }
   ```

   Caddy provisions HTTPS certificates automatically once DNS points to the VPS and ports 80 and 443 are reachable. Check `https://api.example.com/health/live` and `https://example.com`.
5. Deploy updates with `git pull` followed by `docker compose up -d --build --remove-orphans`. Back up PostgreSQL before schema changes and copy backups off the VPS; named volumes are persistent storage, not backups.

## Deploying to Vercel and Render

The client is a static Vite app for Vercel. The NestJS API runs as a Docker web service on Render and needs PostgreSQL and Redis. Keep this repository's root `package-lock.json` as the lockfile for both deployments.

### Render API

Create a Render Web Service from this repository with the repository root as its Root Directory:

- Runtime: Docker
- Dockerfile path: `ops/server/Dockerfile`
- Docker build context: repository root (`.`)
- Docker command: leave blank to use the Dockerfile command
- Health check path: `/health/live`

Create a Redis service (Render Key Value) and a Supabase project. In the Supabase dashboard, open **Connect**, choose **Session pooler**, and copy its connection string into Render's `DATABASE_URL`. Use the supplied host, username, and port (session mode uses port `5432`); don't substitute the direct database endpoint or transaction pooler URL. Add `sslmode=require` to the URL query if Supabase's copied string does not already require SSL. URL-encode special characters in the database password. The Render server can use Supabase's shared pooler over IPv4.

For `REDIS_URL`, copy the **Internal URL** from the Render Key Value service's **Connect** menu. It must be a URL such as `redis://red-xxxxxxxxxxxxxxxxxxxx:6379` (or `rediss://...` when using the external URL), not just the Render service ID. Keep the API and Key Value service in the same Render region to use the internal URL.

Set these API environment variables in Render:

- `NODE_ENV=production`
- `DATABASE_URL` to the Supabase **Session pooler** connection string
- `REDIS_URL` to the Render Key Value internal URL
- `JWT_SECRET` to a long random secret
- `FRONTEND_URL` and `PUBLIC_URL` to the deployed Vercel site origin, with no trailing slash
- `BACKEND_URL` to the public Render service URL, with no trailing slash
- `SWAGGER_ENABLED=false`

Add optional integration variables when those features are configured: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` (the Render URL plus `/api/auth/google/callback`), Cloudinary credentials, Brevo credentials, and Paystack membership billing (`PAYSTACK_SECRET_KEY`). For account invitation emails, also set `MAIL_ENABLED=true`, `BREVO_API_KEY`, and `BREVO_SENDER_EMAIL`. Set the OAuth provider's callback URL to the same callback URL. Render supplies `PORT`; the API uses it automatically. Database migrations are applied when the API starts.

### Vercel client

Import this repository as a Vercel project and set Root Directory to `apps/client`. Enable access to files outside the root directory so the workspace lockfile and packages can be used. Configure:

- Install command: `cd ../.. && npm ci`
- Build command: `cd ../.. && npm run build:client`
- Output directory: `dist`
- Environment variable: `VITE_API_URL` set to the public Render service URL, with no trailing slash

The existing `apps/client/vercel.json` rewrite supports client side routes. Vite embeds `VITE_API_URL` during the build, so redeploy the Vercel project after changing it. Check the Render health endpoint at `/health/live` and the site API connection after both deployments finish.

After building locally, `npm run start:server` starts the production API and `npm run start:client` serves the built client preview. For development, use `npm run dev:server` and `npm run dev:client`.
