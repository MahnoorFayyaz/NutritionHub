# NutritionHub n8n Workflows

These importable workflow files connect the Windows-hosted NutritionHub Express backend (`http://localhost:5000`) with Dockerized **n8n** (`http://localhost:5678`) and **WAHA** (`http://localhost:3000`).

## Docker Networking Notes
Because **n8n** and **WAHA** run in Docker Desktop while the NutritionHub backend runs on Windows:
- **Windows backend → n8n**: `http://localhost:5678`
- **Windows backend → WAHA**: `http://localhost:3000`
- **Docker n8n → Windows backend**: `http://host.docker.internal:5000`
- **Docker n8n → Docker WAHA**: `http://host.docker.internal:3000` (verified reachable from inside the `n8n` container)

## Workflow Files
1. `01-nutritionhub-event-receiver.json` — Unified webhook receiver (`/webhook/nutritionhub-events`) that handles `user.registered`, `calorie.limit_exceeded`, `fitness.milestone_achieved`, and `food.no_food_logged_today`. **Recommended as your primary `N8N_WEBHOOK_URL` target.**
2. `02-whatsapp-welcome-notification.json` — Dedicated webhook workflow (`/webhook/nutritionhub-welcome`) for `user.registered`.
3. `03-daily-no-food-logged-reminder.json` — Hourly Schedule Trigger calling `GET http://host.docker.internal:5000/api/n8n/check-calorie-reminders?respectTime=true`, checking users' local timezones, sending WhatsApp reminders via WAHA, and reporting delivery status back to NutritionHub to prevent duplicate sends.
4. `04-calorie-limit-alert.json` — Dedicated webhook workflow (`/webhook/nutritionhub-calorie-limit`) for `calorie.limit_exceeded`.
5. `05-fitness-milestone-notification.json` — Dedicated webhook workflow (`/webhook/nutritionhub-fitness-milestone`) for `fitness.milestone_achieved`.

## Required n8n Environment Variables / Credentials
The workflows reference:
- `N8N_WEBHOOK_SECRET` — Must match `N8N_WEBHOOK_SECRET` in NutritionHub's `.env`.
- `N8N_API_KEY` — Must match `N8N_API_KEY` in NutritionHub's `.env`.
- `WAHA_API_KEY` — Must match the API key configured on your `waha-new` container.
- `WAHA_SESSION` — Optional (defaults to `default`).

If your `n8n` container blocks `$env` expressions (`N8N_BLOCK_ENV_ACCESS_IN_NODE=true`), either pass those environment variables to the `n8n` container with `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`, OR create **Header Auth** credentials in the n8n UI and select them in the HTTP Request / Webhook nodes.

## How to Import & Activate
1. Open n8n at `http://localhost:5678`.
2. Click **Add workflow** → **⋯ (Menu)** → **Import from File...**.
3. Import `01-nutritionhub-event-receiver.json` and `03-daily-no-food-logged-reminder.json` (plus `02`, `04`, `05` if you prefer separate per-event webhook endpoints).
4. Verify credentials / environment values in each node (`X-N8N-Secret`, `X-N8N-Api-Key`, `X-Api-Key`).
5. Toggle **Active** to **ON** for the imported workflows.
6. Set `N8N_WEBHOOK_URL=http://localhost:5678/webhook/nutritionhub-events` in NutritionHub's `.env` and restart the backend.
