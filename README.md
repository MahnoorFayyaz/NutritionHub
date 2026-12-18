# NutritionHub – Your Health. In Harmony.
### AI-Powered Wellness & Lifestyle Management Platform

---

## 1. Project Overview & Architecture

**NutritionHub** is an individual wellness and lifestyle management platform built with the **MERN** stack (**M**ongoDB, **E**xpress.js, **R**eact.js, **N**ode.js). It unifies daily health logging (steps, calories, hydration, sleep, habits) into a single database, provides contextual AI guidance via **Google Gemini**, and connects with **n8n**, **WAHA (WhatsApp HTTP API)**, and **Chatwoot** for WhatsApp notifications and customer support.

```
                           ┌────────────────────────────┐
                           │   React 18 SPA Frontend    │
                           │  (Dashboard, Hub, Charts)  │
                           └─────────────┬──────────────┘
                                         │ REST API
                                         ▼
                           ┌────────────────────────────┐
                           │   Node.js / Express API    │
                           │        (Port 5000)         │
                           └──────┬───────────────┬─────┘
                                  │               │
            ┌─────────────────────┼───────────────┼──────────────────┐
            ▼                     ▼               ▼                  ▼
     ┌─────────────┐       ┌─────────────┐ ┌─────────────┐    ┌─────────────┐
     │   MongoDB   │       │     n8n     │ │    WAHA     │    │  Chatwoot   │
     │  (Port      │       │  Workflows  │ │  WhatsApp   │    │  Customer   │
     │   27017)    │       │ (Port 5678) │ │ (Port 3000) │    │ (Port 3009) │
     └─────────────┘       └─────────────┘ └─────────────┘    └─────────────┘
```

---

## 2. Technology Stack Breakdown

| Layer | Component | Description |
| :--- | :--- | :--- |
| **M** – Database | **MongoDB & Mongoose** | NoSQL document database storing user profiles, goals, meals, hydration, activity logs, habits, and weekly reports. |
| **E** – Backend | **Express.js** | Node.js web framework powering REST API routes, authentication, and integration webhooks. |
| **R** – Frontend | **React.js 18** | Single Page Application (SPA) with reactive hooks, modal controls, and Chart.js visualizations. |
| **N** – Runtime | **Node.js 20+** | JavaScript server runtime environment. |
| **AI Engine** | **Google Gemini API** | Context-aware personal wellness coach generating daily insights and weekly reviews. |
| **Automations** | **n8n** | Workflow orchestration for scheduled reminders and event-driven WhatsApp triggers. |
| **WhatsApp Engine** | **WAHA** | *WhatsApp HTTP API* for outbound WhatsApp message delivery via n8n. |
| **Customer Support** | **Chatwoot** | Omnichannel live support widget and customer conversation management. |
| **Activity Tracking** | **NutritionHub Android Companion App** | Uses the device built-in step counter to track steps and synchronize activity data with the backend. |

---

## 3. Directory Structure

```text
d:\nutritionhub\
├── backend/                    # Node.js + Express.js API
│   ├── config/
│   │   └── db.js               # MongoDB connection
│   ├── middleware/
│   │   └── auth.js             # JWT bearer authentication middleware
│   ├── models/                 # Mongoose Data Schemas
│   │   ├── User.js
│   │   ├── Profile.js
│   │   ├── Goal.js
│   │   ├── DailyActivity.js
│   │   ├── Meal.js
│   │   ├── WaterLog.js
│   │   ├── ExerciseLog.js
│   │   ├── Habit.js
│   │   ├── HabitLog.js
│   │   ├── NotificationPreference.js
│   │   ├── HealthConnection.js
│   │   └── WeeklyReport.js
│   ├── routes/                 # REST API endpoints
│   │   ├── authRoutes.js       # /api/auth (Register, Login, Me, Onboarding)
│   │   ├── dashboardRoutes.js  # /api/dashboard (Rings, Progress, Nutrition)
│   │   ├── wellnessRoutes.js   # /api/wellness (Meals, Water, Exercise, Habits)
│   │   ├── activityRoutes.js   # /api/activity (Google Health sync)
│   │   ├── assistantRoutes.js  # /api/assistant/chat (Gemini AI assistant)
│   │   ├── reportsRoutes.js    # /api/reports/weekly (7-day analytics)
│   │   ├── n8nRoutes.js        # /api/n8n/* (Automation check endpoints)
│   │   └── profileRoutes.js    # /api/profile (Goals, WhatsApp settings)
│   ├── services/
│   │   ├── aiService.js        # Gemini AI prompt engine & fallback
│   │   ├── wahaService.js      # WAHA (WhatsApp HTTP API) client
│   │   ├── chatwootService.js  # Chatwoot widget & webhook
│   │   ├── automationService.js# n8n trigger evaluation rules
│   │   └── healthService.js    # Google Health OAuth flow
│   ├── seed.js                 # Sample wellness data seeder
│   └── server.js               # Express application entry point
│
├── frontend/                   # React Single Page Application (SPA)
│   ├── index.html              # Mounts React 18, Bootstrap 5 & Chart.js
│   ├── package.json            # Frontend package manifest
│   ├── css/
│   │   └── style.css           # Wellness design system
│   └── src/
│       └── App.jsx             # React component tree, state & views
│
├── docker-compose.yml          # Container stack definition
├── Dockerfile                  # Production container definition
├── package.json                # Root project scripts
├── .env.example                # Environment configuration template
└── README.md                   # Project documentation
```

---

## 4. Setup & Running Instructions (Windows & PowerShell)

### Step 1: Navigate to Project Directory
```powershell
cd d:\nutritionhub
```

### Step 2: Configure Environment
Copy `.env.example` to `.env` (if you do not already have a `.env`) and populate your secrets:
```powershell
Copy-Item .env.example .env
```

### Step 3: Install Dependencies
```powershell
npm install
```

### Step 4: Start the Application
```powershell
npm start
```

Open **`http://localhost:5000`** in your browser.

---

## 5. Automation & Customer Support Architecture

- **n8n (`http://localhost:5678`)**: Orchestrates scheduled and event-driven wellness reminders (`NutritionHub Backend → n8n → WAHA → WhatsApp`). Note that when n8n runs inside Docker on Windows, it reaches the host backend via `http://host.docker.internal:5000`.
- **WAHA (`http://localhost:3000`)**: WhatsApp HTTP API engine used by n8n to deliver opt-in WhatsApp notifications.
- **Chatwoot (`http://localhost:3009`)**: Customer support platform for website support widget and conversation management.

---

## 6. Verification

Run the MERN verification script:
```powershell
npm test
```
