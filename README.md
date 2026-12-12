# wattSplit

Split a shared flat's electricity bill fairly from sub-meter readings, common units and DG charges. Track recharges and running balances, and export monthly Excel reports.

## Stack
- **Backend**: Python 3.11+, FastAPI, Pandas, OpenPyXL, psycopg
- **Frontend**: React, Vite, Tailwind CSS, supabase-js
- **Auth & storage**: Supabase (email one-time-code login, Postgres)

## How it works
- Users sign in with a one-time code emailed by Supabase Auth (no passwords; the account is created on first sign-in). Each user creates a **household** (a flat) or joins one with its 8-character invite code; all roommates, months, readings and recharges belong to a household.
- The frontend sends the Supabase access token and the chosen household (`X-Household-Id`) with every API call. FastAPI verifies the token and checks membership before touching any data.
- Tables have Row Level Security enabled, so the public anon key cannot read another household's data through Supabase's REST API. Bill data is read-only there: every write goes through the backend and its checks.
- **Deploying a schema change**: apply it to the database before merging to `main`, which Render deploys automatically.

## Supabase setup (once)
1. Copy `.env.example` to `.env` and fill in, from your Supabase project:
   - `SUPABASE_URL` and `SUPABASE_ANON_KEY`: **Project Settings → API**
   - `DATABASE_URL`: **Connect → Session pooler** connection string, with your database password filled in
   - `SUPABASE_JWT_SECRET`: only if the project still uses the legacy JWT secret; leave it empty for JWT signing keys
2. Create the tables (safe to re-run after schema changes):
   ```bash
   cd backend
   pip install -r requirements.txt
   python -m app.init_schema
   ```
   Or paste `backend/app/schema.sql` into the Supabase SQL editor.
3. Send sign-in codes through Mailtrap. Supabase's built-in email can't use custom templates on the free plan, so Mailtrap is set as the project's SMTP provider:
   - In Mailtrap, add and verify a sending domain (or use the demo domain for testing), then copy its API token.
   - Fill `MAILTRAP_API_TOKEN`, `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME` and `SUPABASE_ACCESS_TOKEN` in `.env`.
   - Run:
     ```bash
     cd backend
     python -m app.mailer you@example.com   # test email via the Mailtrap SDK
     python -m app.setup_auth_email         # Mailtrap SMTP + code templates in Supabase
     ```
   - Remove `SUPABASE_ACCESS_TOKEN` from `.env` and revoke it afterwards.
   - Sent emails show up at https://mailtrap.io/sending/email_logs

`.env` is git-ignored because `DATABASE_URL` contains your database password. Never commit it.

## Run with Docker
```bash
docker compose up -d --build
```
Open **http://wattsplit.localhost** (also available at `http://localhost:5173`).
The URL and port are set in `.env` (`LOCAL_HOST_URL`, `LOCAL_HOST_PORT`).

## Run locally without Docker
```bash
# Backend (reads the repo-root .env)
cd backend
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload

# Frontend, in another terminal (proxies /api to the backend)
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`.

### Sign in without email (local development)
In `npm run dev` and the Android dev app, sign in with code **123456**: no email is sent. Add to `.env` (never to Render):
```
SUPABASE_SERVICE_ROLE_KEY=...      # Supabase > Project Settings > API Keys (service_role / secret). Full admin access: keep it secret
DEV_LOGIN_EMAILS=you@example.com   # who may use it: emails, @domain, or *
```
Then restart the backend (`docker compose up -d backend`). The backend asks Supabase's admin API for a sign-in token instead of emailing a code. It is off when either setting is missing. Production builds leave it out, the Docker nginx blocks `/api/dev/`, and the backend port is bound to 127.0.0.1, so only this PC can use it.

### Tests
```bash
cd backend
pip install pytest httpx
python -m pytest
```

## Android app (APK)
The React app is wrapped with [Capacitor](https://capacitorjs.com/) (`frontend/android/`). The APK can't use the local `/api` proxy, so it calls a **deployed** backend.

### 1. Deploy the backend (Render, free)
1. On [render.com](https://render.com), **New → Blueprint**, connect this GitHub repo. It reads `render.yaml`.
2. Enter the secrets it asks for: `SUPABASE_URL`, `DATABASE_URL` (Session pooler), `MAILTRAP_API_TOKEN`, `MAIL_FROM_EMAIL`, and optionally `SIXTYDB_API_KEY` (voice payments). Leave `SUPABASE_JWT_SECRET` empty for JWT signing keys.
3. When it's live, check `https://<your-service>.onrender.com/api/health` returns `{"status":"ok"}`.

The free plan sleeps after 15 minutes idle; the first request after that takes up to a minute.

### 2. Build the APK
Needs JDK 21 and the Android SDK (platform 35) with `JAVA_HOME` and `ANDROID_HOME` set.
```bash
# .env: MOBILE_API_URL=https://<your-service>.onrender.com/api
cd frontend
npm install
npm run apk
```
The APK is written to `frontend/android/app/build/outputs/apk/debug/app-debug.apk`. Copy it to the phone and open it (allow "install unknown apps" for the file manager / browser you open it with).

### Publish a signed APK to GitHub

The in-app updater looks for `wattSplit.apk` on the latest stable GitHub release. Publish the APK as a release asset and push the source commit and version tag through Git.

#### Build and verify the release APK

Use the deployed backend URL in `MOBILE_API_URL` in the repo-root `.env` and the same Android signing key as the previous APK. Gradle reads the signing settings from `~/.wattsplit/keystore.properties` or the file specified by `WATTSPLIT_KEYSTORE_PROPERTIES`.

From the repo root on the branch you want to release, run `git fetch origin --tags`. Pick an unused version higher than the [latest published release](https://github.com/GorangMalvi/wattSplit/releases/latest). If your branch still needs changes from a previous release, merge that tag, for example `git merge v1.4.3`, and resolve any conflicts before building.

Build the signed APK in PowerShell.

```powershell
$releaseVersion = '1.4.4' # Replace with the next version you want to publish.
$releaseTag = "v$releaseVersion"

cd frontend
npm.cmd version $releaseVersion --no-git-tag-version
npm.cmd ci
npm.cmd run build:android

cd android
.\gradlew.bat assembleRelease
$apkPath = '.\app\build\outputs\apk\release\app-release.apk'
$assetFolder = Join-Path $env:TEMP "wattsplit-$releaseTag"
New-Item -ItemType Directory -Path $assetFolder -Force | Out-Null
Copy-Item $apkPath (Join-Path $assetFolder 'wattSplit.apk')
cd ..\..
```

Use the Android SDK Build Tools' `apksigner verify --print-certs` to confirm the APK is signed with the same certificate as the previous release. Test installing it over the existing GitHub APK before publishing. [Android APK verification](https://developer.android.com/tools/apksigner#verify)

#### Push the version and tag

Continue in the same PowerShell session from the repo root. The version bump updates `frontend/package.json` and `frontend/package-lock.json`. Android's build reads the version from `package.json`.

```powershell
git add -- frontend/package.json frontend/package-lock.json
git commit -m "Release wattSplit $releaseTag"
git push
git tag -a $releaseTag -m "wattSplit $releaseTag"
git push origin $releaseTag
```

#### Upload the APK

1. Open [New wattSplit release](https://github.com/GorangMalvi/wattSplit/releases/new) and select the tag you just pushed.
2. Add release notes and attach `wattSplit.apk` from `$assetFolder`.
3. Publish it as the latest stable release, then test the [latest APK download](https://github.com/GorangMalvi/wattSplit/releases/latest/download/wattSplit.apk). [GitHub release instructions](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository#creating-a-release)

### Google Play build
```bash
# .env: MOBILE_API_URL=https://<your-service>.onrender.com/api
cd frontend
npm run aab
```
Needs Android 7.0 or newer (minimum SDK 24), which Play's automatic protection requires. Writes `frontend/android/app/build/outputs/bundle/release/app-release.aab`, signed with the same release key. It's the same app without the GitHub update banner (Play only allows updates through Play). Google's reviewers sign in with **Have a password? Sign in with it**, using an account you create in Supabase (Authentication → Users → Add user, with a password).

### 3. Develop on a phone or emulator (live reload)
No push or release needed: the app on the device loads the Vite dev server on this PC, and saved changes show up straight away.

1. Start the local backend: `docker compose up -d backend`, or `cd backend && uvicorn app.main:app --reload --port 8000`.
2. Start an emulator (Android Studio > Device Manager > ▶), or plug in a phone with USB debugging on.
3. Run:
   ```bash
   cd frontend
   npm run android:dev                 # build + install "wattSplit Dev", launch it, start Vite
   npm run android:dev -- --no-install # later runs, when only web code changed
   ```
- It installs **wattSplit Dev** (app id `com.gorangmalvi.wattsplit.dev`), a debug build that sits next to the real app instead of replacing it. Sign in to it once.
- `adb reverse` maps the device's `localhost:5180` to this PC, so it works the same on an emulator and on a USB phone. The microphone works too, because `localhost` counts as a secure page.
- Console, network and errors: open `chrome://inspect` in Chrome on the PC.
- Run it again without `--no-install` after native changes: Capacitor plugins, `AndroidManifest.xml` or `build.gradle`.
- Release builds (`npm run apk:release`) re-sync the config, so they never point at the dev server.

## Public web app and invites (wattsplit.jugadu.tech)

Invite links and emails to flatmates need a public web address and a verified sending domain.

1. **Web app on Render**: New -> Static Site from this repo (or use `render.yaml`): root `frontend`, build `npm ci && npm run build`, publish `dist`, rewrite `/*` -> `/index.html`, env `VITE_API_URL=https://wattsplit-api.onrender.com/api`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Add the custom domain `wattsplit.jugadu.tech` and a DNS `CNAME wattsplit -> <site>.onrender.com`.
2. **Backend on Render**: set `APP_URL=https://wattsplit.jugadu.tech`, `CORS_ORIGINS=https://wattsplit.jugadu.tech`, `MAIL_FROM_EMAIL=wattsplit@jugadu.tech`.
3. **Mailtrap**: add `jugadu.tech` as a sending domain and add its DNS records. Keep a single SPF record that includes both mail services, e.g. `v=spf1 include:spf.titan.email include:_spf.smtp.mailtrap.live ~all`.
4. **Supabase sign-in emails**: rerun `python -m app.setup_auth_email` with `APP_URL` and `MAIL_FROM_EMAIL` set (it needs a temporary `SUPABASE_ACCESS_TOKEN`; revoke it afterwards), or set the SMTP sender and Site URL in the Supabase dashboard.

## Features
- Passwordless sign-in with an emailed one-time code; households with invite codes
- **Invite roommates by email**: the owner adds a roommate with an email (or clicks Invite). They get a link and a personal code; signing in with that email joins the household and links them to that roommate. The owner can copy the link/code, resend or revoke; invites expire after 14 days
- Manage roommates (join/leave months, active flag). Unticking Active sets the leave month to their last month with a reading, so past bills stay the same
- Create months; the main meter start reading carries over from the previous month
- **Prepaid meter balances by hand**: each month can take the meter's opening balance, recharge and closing balance; the Monthly Bill is then worked out as opening + recharge − closing, and a new month's opening balance carries over from the last closing balance
- **Import meter report**: the owner uploads the prepaid meter's Monthly Consumption Report (.xlsx); each month's main meter readings and bill are filled in. Bill = opening balance + recharge − closing balance (everything the meter deducted), rate = bill ÷ main units; the closing balance carries forward
- **Voice payments**: on My dashboard, tap *Say it* and say the payment in English, Hindi or Hinglish ("500 rupees yesterday, DG", "kal dedh hazaar ka recharge kiya"). [60db](https://docs.60db.ai) transcribes it and the app fills in the amount, date and meter; nothing is saved until you check it and tap *Add payment*. Needs `SIXTYDB_API_KEY` on the backend (the button is hidden without it); limited to 5 recordings a minute per person. Try the parser alone: `python -m app.voice "maine kal paanch sau ka DG recharge kiya"`
- Sub-meter readings carry forward: last month's reading is this month's start. For a first month (no reading last month) enter a **start reading**, so only the units used that month are billed. After a skipped month, units count from the last known reading unless a start reading is entered. A reading that would make a meter run backwards is rejected, and so is a first month-end reading without a start reading (a start of 0 has to be confirmed as a brand-new meter)
- **Replaced meters**: tap *Meter replaced?* by the reading and enter the old meter's last reading, the new meter's start and its month-end reading; that month bills both parts, later months count from the new meter
- Enter per-room meter readings and recharges/payments; each payment is for the **Main** meter or the **DG**, and balances are tracked per meter (energy charge vs main payments, DG share vs DG payments)
- Auto-calculate the split, including common units and DG charges
- **My dashboard**: each flatmate links their login to their roommate (the owner picks their own name; anyone else joins an existing name with the owner's invite, or adds themselves as a new one), then sees their own units, bills, payments and balance to date, and submits their own meter reading and payments
- **Account**: delete your account (your sign-in, email and memberships; households only you are in go with it, shared ones keep your name and records). An owner hands a shared household over first with *Make owner*. Privacy policy at `/privacy.html`, deletion help at `/delete-account.html`
- Permissions: the household owner edits everything except confirming a payment for someone else; other members edit only their own readings and payments
- **Settle up with verification**: shows who pays whom, up to the last month with a bill and everyone's readings. The payer enters an amount (part payments are fine) and taps *I paid*; it stays **In verification**, reserved but not counted, until the receiver signs in on their own login and marks it received, or not received with a reason. Nobody else can confirm it, the owner included. A receiver without a login confirms after joining with the owner's invite. Undoing a received payment takes both roommates. Both are emailed, and with `SETTLEMENT_REMINDERS=1` (live server only) the receiver is reminded every 3 days, up to 5 times
- **Delete a month or the household** (owner). Deleting a month keeps payments; the month after carries on from the one before, or keeps the readings it started from when there is none
- Balances to date (all bills so far minus all received payments)
- Download a monthly Excel report

## Project Structure
```
Electricity_bill_dist/
├── backend/
│   └── app/
│       ├── main.py         # API routes
│       ├── auth.py         # Supabase token verification
│       ├── db.py           # Postgres access, household-scoped
│       ├── calc.py         # Bill split math
│       ├── settlements.py  # Who may confirm, cancel or undo a settle-up payment
│       ├── settlement_mail.py # Settle-up emails and reminders
│       ├── export.py       # Excel report
│       ├── schema.sql      # Tables + RLS policies
│       └── init_schema.py  # Applies schema.sql
├── frontend/               # React + Tailwind dashboard
├── .env.example            # Settings template
├── SPEC.md                 # Business rules and formulas
└── README.md
```
