# Deploy to Render

## 1) Push this backend to GitHub
Render deploys from your repo.

## 2) Create from Blueprint
In Render dashboard:
- New + -> Blueprint
- Select your repo
- Render will detect `render.yaml` and create:
  - Web service: `attendance-system-server`
  - Postgres DB: `attendance-system-db`

## 3) First-time database schema init
After deploy succeeds, open your web service shell and run:

```bash
npm run db:init
```

This applies `schema.sql` to the Render Postgres database.

## 4) Verify
- Health check: `https://<your-render-domain>/health`
- Should return JSON with `status: "ok"`.

## Notes
- App supports `DATABASE_URL` (used on Render).
- If your Render Postgres requires SSL, keep `DB_SSL=true`.
- If you rotate DB credentials, redeploy service so new vars are applied.
