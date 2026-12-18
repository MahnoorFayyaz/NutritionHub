# NutritionHub -- Your Health. In Harmony.

### AI-Powered Wellness & Lifestyle Management Platform

NutritionHub is a personal nutrition and wellness platform for recording
daily wellness activity, reviewing progress, and receiving AI-assisted
guidance. The main web application uses React, Node.js, Express, and
MongoDB. Supporting integrations include Gemini AI, n8n workflow
automation, WAHA WhatsApp messaging, and Chatwoot customer support.

> **Activity tracking clarification:** Step tracking is implemented
> through the separate NutritionHub Android Companion App. The app reads
> the phone's built-in hardware step-counter sensor after the user
> explicitly enables tracking. It does not require Google Health API or
> Fitbit to track steps.

------------------------------------------------------------------------

## 1. Main Features

-   User registration, login, and authenticated dashboard.
-   Meal logging and calorie/nutrition tracking.
-   Water/hydration tracking.
-   Daily activity and wellness progress.
-   Gemini-powered NutriCoach (requires a Gemini API key).
-   Daily health tips.
-   Android Companion App for automatic step tracking using the device's
    built-in step counter.
-   Optional n8n workflows for event-based and scheduled notifications.
-   Optional WhatsApp message delivery through WAHA.
-   Optional customer-support widget and conversation management through
    Chatwoot.

Some integrations require separate accounts, credentials, and services.
The main web application can be started separately from those optional
integrations.

## 2. Technology Stack

  ----------------------------------------------------------------------------
  Area                    Technology                   Purpose
  ----------------------- ---------------------------- -----------------------
  Frontend                React 18                     Interactive single-page
                                                       user interface.

  UI and charts           Bootstrap 5, Bootstrap       Responsive layout,
                          Icons, Chart.js              icons, and data
                                                       visualizations.

  Backend                 Node.js 20+, Express.js      HTTP server and REST
                                                       API.

  Database                MongoDB, Mongoose            Persistent user,
                                                       profile, meal,
                                                       activity, and wellness
                                                       data.

  Authentication          JSON Web Tokens (JWT),       Authenticated sessions
                          bcryptjs                     and password hashing.

  AI                      Google Gemini API            AI-powered NutriCoach
                                                       responses and related
                                                       AI features.

  Android companion       Kotlin, Android SDK          Companion application
                                                       for phone-based step
                                                       tracking.

  Step sensor             Android                      Reads cumulative steps
                          `Sensor.TYPE_STEP_COUNTER`   from the phone's
                                                       built-in hardware
                                                       sensor.

  Automation              n8n                          Optional scheduled and
                                                       event-driven workflows.

  WhatsApp                WAHA                         Optional WhatsApp
                                                       message delivery.

  Customer support        Chatwoot                     Optional support widget
                                                       and conversation
                                                       management.

  Containers              Docker, Docker Compose       Optional local
                                                       container setup for
                                                       supporting services.
  ----------------------------------------------------------------------------

## 3. Repository Structure

``` text
NutritionHub/
â”œâ”€â”€ backend/                  # Express API, routes, models, and services
â”œâ”€â”€ frontend/                 # React application served by Express
â”œâ”€â”€ android-companion/        # Kotlin Android step-tracking app
â”œâ”€â”€ n8n/
â”‚   â”œâ”€â”€ workflows/            # Importable workflow JSON files
â”‚   â””â”€â”€ README.md             # n8n setup guide
â”œâ”€â”€ tests/                    # Integration/security verification scripts
â”œâ”€â”€ .env.example              # Environment-variable template (no real secrets)
â”œâ”€â”€ .gitignore
â”œâ”€â”€ docker-compose.yml        # Optional supporting-service configuration
â”œâ”€â”€ package.json              # Main application scripts and dependencies
â””â”€â”€ README.md
```

The Express server serves the frontend from the `frontend/` directory.
You do **not** need to start a separate Vite or frontend development
server for the normal local run.

------------------------------------------------------------------------

| Layer | Component | Description |
| :--- | :--- | :--- |
| **M** â€“ Database | **MongoDB & Mongoose** | NoSQL document database storing user profiles, goals, meals, hydration, activity logs, habits, and weekly reports. |
| **E** â€“ Backend | **Express.js** | Node.js web framework powering REST API routes, authentication, and integration webhooks. |
| **R** â€“ Frontend | **React.js 18** | Single Page Application (SPA) with reactive hooks, modal controls, and Chart.js visualizations. |
| **N** â€“ Runtime | **Node.js 20+** | JavaScript server runtime environment. |
| **AI Engine** | **Google Gemini API** | Context-aware personal wellness coach generating daily insights and weekly reviews. |
| **Automations** | **n8n** | Workflow orchestration for scheduled reminders and event-driven WhatsApp triggers. |
| **WhatsApp Engine** | **WAHA** | *WhatsApp HTTP API* for outbound WhatsApp message delivery via n8n. |
| **Customer Support** | **Chatwoot** | Omnichannel live support widget and customer conversation management. |
| **Activity Tracking** | **NutritionHub Android Companion App** | Uses the device built-in step counter to track steps and synchronize activity data with the backend. |


These instructions are for a clean local setup using Windows 10/11 and
PowerShell.

### Step 1 --- Install prerequisites

Install the following:

1.  **Git for Windows** -- to clone the repository.
2.  **Node.js 20 or later (LTS recommended)** -- includes npm.
3.  **MongoDB Community Server 7 or a compatible supported local MongoDB
    version** -- the application uses MongoDB for persistent data.
4.  A modern browser such as Chrome or Edge.

After installing Git and Node.js, open a **new PowerShell window** and
verify:

``` powershell
git --version
node --version
npm --version
```

The Node.js version should be 20 or later.

### Step 2 --- Download the project

Open PowerShell and run:

``` powershell
git clone https://github.com/MahnoorFayyaz/NutritionHub.git
Set-Location .\NutritionHub
```

If the project has already been downloaded, navigate to its root folder
instead:

``` powershell
Set-Location "D:\nutritionhub"
```

You should be in the folder that contains the root `package.json`,
`.env.example`, `backend`, and `frontend` directories.

### Step 3 --- Create the local environment file

Create `.env` from the supplied template. Do not overwrite an existing
`.env` file:

``` powershell
if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
}
```

Generate a private JWT secret:

``` powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Copy the generated value. Open the local environment file:

``` powershell
notepad .env
```

At minimum, configure the core settings:

``` env
PORT=5000
NODE_ENV=development
APP_BASE_URL=http://localhost:5000
JWT_SECRET=paste_your_generated_random_secret_here
MONGODB_URI=mongodb://127.0.0.1:27017/nutrisync
```

Save the file and close Notepad.

**Important:** The backend loads the root-level file
`NutritionHub/.env`. Do not create a separate `backend/.env` file. Never
commit `.env` or share real API keys, passwords, or tokens.

### Step 4 --- Start MongoDB

Install MongoDB Community Server and ensure its local service is
running.

You can check the service from PowerShell:

``` powershell
Get-Service *Mongo*
```

If the service is listed as `MongoDB` and is stopped, start it in an
elevated PowerShell window:

``` powershell
Start-Service MongoDB
```

If the service has a different name, start that service instead. You can
also start MongoDB using the Windows Services application
(`services.msc`).

The default connection used by the template is:

``` text
mongodb://127.0.0.1:27017/nutrisync
```

The database is created automatically when the application first writes
data.

### Step 5 --- Install Node.js dependencies

From the project root (`NutritionHub`), run:

``` powershell
npm install
```

Wait for npm to finish. If installation reports an error, resolve it
before starting the server.

### Step 6 --- Start NutritionHub

Run:

``` powershell
npm start
```

Keep this PowerShell window open while using the application. The
Express server starts on port `5000` by default and serves the frontend
itself.

Open the following address in your browser:

**http://localhost:5000**

You can check the backend health endpoint at:

**http://localhost:5000/health**

The health endpoint reports whether the backend can currently connect to
MongoDB.

### Step 7 --- Create an account and use the application

1.  Open `http://localhost:5000`.
2.  Register a new account.
3.  Log in using that account.
4.  Complete the onboarding/profile steps if shown.
5.  Use the dashboard to access the available wellness features.

### Step 8 --- Stop the application

Return to the PowerShell window running the server and press:

``` text
Ctrl + C
```

To start it again later, navigate to the project root and run
`npm start`.

------------------------------------------------------------------------

## 5. Android Companion App --- Step Tracking

The Android Companion App is a separate application in
`android-companion/`. It uses the phone's built-in hardware step counter
(`Sensor.TYPE_STEP_COUNTER`). It does **not** use Google Health API,
Google Fit, Fitbit, or Health Connect for its step-counting mechanism.

### Android prerequisites

-   Android Studio.
-   JDK 17.
-   Android SDK Platform 35.
-   A physical Android phone running Android 8.0 (API 26) or later.
-   A device that provides the hardware step-counter sensor.
-   A running NutritionHub backend and a registered NutritionHub
    account.

A physical phone is recommended because some emulators do not provide a
hardware step-counter sensor.

### Build and run

1.  Start MongoDB and the NutritionHub backend using the instructions
    above.
2.  Open Android Studio.
3.  Select **Open** and choose the repository's `android-companion`
    folder.
4.  Allow Android Studio to complete Gradle sync. Allow it to download
    the required Android Gradle and Kotlin dependencies.
5.  Enable Developer Options and USB debugging on the physical Android
    phone, then connect it to the computer with USB.
6.  Select the phone as the run target in Android Studio.
7.  Click **Run** to build, install, and launch the companion app.

### Connect the companion app to the backend

The app asks for the NutritionHub server URL.

-   **Android Emulator:** use `http://10.0.2.2:5000`.
-   **Physical phone connected by USB:** run
    `adb reverse tcp:5000 tcp:5000` from a terminal where Android
    Platform Tools are available, then use `http://127.0.0.1:5000` in
    the app.
-   **Physical phone over the same Wi-Fi network:** use the computer's
    local IPv4 address, for example `http://192.168.1.10:5000`. Replace
    the example with the computer's actual LAN address and allow inbound
    TCP port 5000 through Windows Firewall on a trusted private network.

The phone and backend must be able to reach each other. `localhost` on a
physical phone refers to the phone itself, not the computer.

### Enable step tracking

1.  Make sure the main NutritionHub backend is running and MongoDB is
    connected.
2.  Open the Android Companion App.
3.  Enter the correct backend URL.
4.  Sign in using the same NutritionHub account used on the website.
5.  Tap **Enable Automatic Tracking**.
6.  Review and grant the Android Activity Recognition permission and
    notification permission when requested.
7.  Confirm enabling tracking.

Tracking starts only after the user explicitly enables it and grants the
required permissions. The app displays its tracking status and
synchronizes activity data with the authenticated backend. Use **Pause
Tracking** to stop tracking.

**Sensor limitation:** The phone must contain a hardware step-counter
sensor. If the device does not provide one, the app cannot read steps
from that device.

------------------------------------------------------------------------

## 6. Optional Integrations

These services are not required just to start the main web application.
Configure them only when you want to demonstrate the related feature.

  --------------------------------------------------------------------------
  Service                 Purpose                  Local address used in
                                                   this project
  ----------------------- ------------------------ -------------------------
  n8n                     Workflow automation and  `http://localhost:5678`
                          scheduled/event-driven   
                          tasks.                   

  WAHA                    WhatsApp HTTP API used   `http://localhost:3000`
                          for message delivery.    

  Chatwoot                Customer support widget  `http://localhost:3009`
                          and conversation         
                          management.              

  Gemini API              AI NutriCoach and        External Google API
                          AI-related               
                          functionality.           
  --------------------------------------------------------------------------

The repository includes workflow definitions under `n8n/workflows/` and
setup notes in `n8n/README.md`. Import and activate the required
workflows in n8n, then configure matching credentials and webhook
secrets in the backend and the relevant services.

For WhatsApp notifications, configure the user's notification consent
and the relevant WAHA/n8n settings. A successful backend request to n8n
alone does not prove that a WhatsApp message was delivered; verify the
n8n execution and the received message.

Chatwoot requires its own account/inbox configuration and tokens. Do not
paste credentials into source code or commit them to Git.

### Environment variables

The full variable template is in `.env.example`. The most important
groups are:

-   **Core application:** `PORT`, `NODE_ENV`, `APP_BASE_URL`,
    `JWT_SECRET`, `MONGODB_URI`.
-   **Gemini AI:** `GEMINI_API_KEY`, `GEMINI_MODEL`,
    `GEMINI_EMBEDDING_MODEL`, `EMBEDDING_PROVIDER`,
    `MEAL_SEARCH_MIN_SCORE`.
-   **n8n:** `N8N_BASE_URL`, `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET`,
    `N8N_API_KEY`, `N8N_TIMEOUT_MS`.
-   **WAHA:** `WAHA_API_URL`, `WAHA_API_KEY`, `WAHA_SESSION`,
    `WAHA_WEBHOOK_SECRET`, `WAHA_TIMEOUT_MS`.
-   **Chatwoot:** `CHATWOOT_BASE_URL`, `CHATWOOT_WEBSITE_TOKEN`,
    `CHATWOOT_IDENTITY_TOKEN`, `CHATWOOT_ACCOUNT_ID`,
    `CHATWOOT_API_ACCESS_TOKEN`, `CHATWOOT_INBOX_ID`,
    `CHATWOOT_WHATSAPP_INBOX_ID`, `CHATWOOT_WAHA_BRIDGE_ENABLED`,
    `CHATWOOT_WEBHOOK_SECRET`, `CHATWOOT_TIMEOUT_MS`, and the
    `CHATWOOT_AGENT_BOT_*` settings.
-   **Optional OAuth/provider settings:** Google and Fitbit variables
    are present in the template for related optional backend code. They
    are not prerequisites for the Android Companion App's built-in step
    counter.
-   **Legacy/supporting Python application:** `SECRET_KEY`, `DB_TYPE`,
    `MYSQL_*`, and `WHATSAPP_*` variables are for the separate Python
    application/configuration, not required to start the main Node.js
    web application.

Only configure the optional variables for services you actually run. Use
unique, strong secrets and real credentials in your private local `.env`
file.

------------------------------------------------------------------------

## 7. Tests

From the project root, run:

``` powershell
npm test
```

This runs the root project's configured MERN verification script.

------------------------------------------------------------------------

## 8. Troubleshooting

### Browser says it cannot connect to `localhost:5000`

-   Confirm the PowerShell window running `npm start` is still open.
-   Check that the server did not exit with an error.
-   Confirm port 5000 is not already being used by another process.
-   Open `http://localhost:5000/health` to check the API.

### MongoDB connection warning

-   Confirm MongoDB Community Server is installed and running.
-   Confirm `MONGODB_URI` in the root `.env` points to the correct host
    and port.
-   The default local URI is `mongodb://127.0.0.1:27017/nutrisync`.

### Login or registration does not work

-   Confirm MongoDB is connected.
-   Confirm `JWT_SECRET` is set in the root `.env`.
-   Restart the backend after changing `.env`.

### AI NutriCoach does not return AI responses

-   Confirm `GEMINI_API_KEY` is configured with a valid key.
-   Restart the backend after changing `.env`.
-   AI functionality may be unavailable until a valid API key and
    supported model are configured.

### Android app cannot connect to the backend

-   Confirm the backend is running on port 5000.
-   Use `10.0.2.2` for the Android Emulator, not `localhost`.
-   For a physical phone, use `adb reverse` or the computer's LAN IP.
-   Confirm Windows Firewall permits the connection on a trusted private
    network.

### Android app reports that the step counter is unavailable

-   Test on a physical Android device with a hardware step-counter
    sensor.
-   Confirm Activity Recognition permission is granted.
-   Confirm tracking was explicitly enabled in the companion app.

------------------------------------------------------------------------

## 9. Security Notes

-   Never commit `.env`, `.env.local`, real API keys, access tokens,
    passwords, signing keys, or private certificates.
-   Keep `.env.example` populated only with safe placeholders.
-   Use a unique random `JWT_SECRET` for each local installation.
-   Do not publish personal test-account credentials.
-   Configure external integrations with their own credentials and
    webhook secrets.

------------------------------------------------------------------------

## 10. Repository

GitHub: https://github.com/MahnoorFayyaz/NutritionHub
