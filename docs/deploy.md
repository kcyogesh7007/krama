# Deploying Krama

The setup: **web on Vercel**, **API on Railway or Render** (Docker), **Postgres on Neon**,
**Redis** (Railway/Render add-on or Upstash), **files on Cloudflare R2**, **email through Resend**.
Pick the region closest to Nepal that each provider offers (usually Singapore). Student data
will then be stored outside Nepal; confirm that this is acceptable for you before going live.

```mermaid
flowchart LR
  B[Browser] -->|app.example.com| V[Vercel: web]
  V -->|/api/* rewrite| A[Railway/Render: API container]
  B -->|presigned PUT/GET| R2[(Cloudflare R2)]
  A --> N[(Neon Postgres)]
  A --> RD[(Redis)]
  A --> RS[Resend]
  A --> R2
```

## 1. Database (Neon)

1. Create a project and database `krama`. Copy the **pooled** connection string.
2. Turn on point-in-time restore (see Backups below).

## 2. Files (Cloudflare R2)

1. Create a bucket, e.g. `krama-prod`. Keep it **private** (no public access).
2. Create an API token with _Object Read & Write_ on that bucket only.
3. Add this CORS rule to the bucket (Settings → CORS), with your web domain:

```json
[
  {
    "AllowedOrigins": ["https://app.example.com"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["Content-Type"],
    "MaxAgeSeconds": 600
  }
]
```

## 3. Email (Resend)

Verify your sending domain (SPF and DKIM records) and create an API key.

## 4. API (Railway or Render)

Deploy `apps/api/Dockerfile` with the **repository root** as the build context.

| Setting                  | Value                                                                  |
| ------------------------ | ---------------------------------------------------------------------- |
| Release / pre-deploy cmd | `npx prisma migrate deploy`                                            |
| Start command            | (image default) `node dist/main.js`                                    |
| Health check path        | `/api/v1/health`                                                       |
| Instances                | 1 to start. With more, set `JOBS_ENABLED=false` on all but one of them |

Environment variables (see `apps/api/.env.example` for all of them):

```
NODE_ENV=production
TRUST_PROXY=1
DATABASE_URL=<Neon pooled URL>
JWT_ACCESS_SECRET=<node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))">
CORS_ORIGINS=https://app.example.com
WEB_APP_URL=https://app.example.com
MAIL_DRIVER=resend
MAIL_FROM=Krama <no-reply@example.com>
RESEND_API_KEY=<key>
STORAGE_DRIVER=s3
S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
S3_REGION=auto
S3_BUCKET=krama-prod
S3_ACCESS_KEY_ID=<R2 key id>
S3_SECRET_ACCESS_KEY=<R2 secret>
REDIS_URL=<redis URL>
JOBS_ENABLED=true
```

The API refuses to start with unsafe production settings (console email, memory storage, rate
limits off, a short JWT secret) and lists what to fix, by name only.

## 5. Web (Vercel)

1. Import the repository and set **Root Directory** to `apps/web` (framework: Vite).
2. Edit `apps/web/vercel.json`: replace `REPLACE-WITH-YOUR-API-HOST` with the API's host.
   This rewrite is what keeps the sign-in cookie first-party. Without it, Safari and other
   browsers drop the cookie and users get signed out.
3. Add your domain (e.g. `app.example.com`).

After the first deploy, check that response headers include `frame-ancestors 'none'` on app
pages and `frame-ancestors *` on `/f/...` (the embeddable enquiry form).

## 6. First run

1. Open the web app and create the consultancy at `/signup`.
2. In **Settings → Organisation**, add the Ministry of Education registration number (agreements
   can't be sent without it).
3. Create an agreement template (start from the example, then have your lawyer review it) and
   destination checklists.
4. Never run `pnpm db:seed` against production: it creates a demo organisation, and it refuses to
   run when `NODE_ENV=production`.

## Backups and restore

- **Database:** Neon keeps a point-in-time history (the window depends on your plan; 7 days or
  more is recommended). To restore, create a branch at a timestamp before the incident, check it,
  then point `DATABASE_URL` at it or restore over the primary.
- **Extra off-site copy:** a nightly logical dump, kept encrypted somewhere other than Neon:

  ```bash
  pg_dump --format=custom --no-owner "$DATABASE_URL" > krama-$(date +%F).dump
  # restore into an empty database:
  pg_restore --no-owner --dbname "$RESTORE_URL" krama-YYYY-MM-DD.dump
  ```

  The dump contains student personal data. Encrypt it (e.g. `age` or `gpg`) and limit who can
  read it.

- **Files:** turn on R2 object versioning (or a scheduled copy to a second bucket). Agreement
  PDFs and receipts are referenced by key from the database, so restore both to the same point.
- **Test a restore** at least every quarter: restore into a scratch database, run
  `npx prisma migrate status`, and open a few cases, agreements and receipts.
- Triggers and constraints (immutability of agreements, payments and the complaints register)
  live in the migrations, so a restored database enforces them too.
