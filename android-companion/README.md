# NutritionHub Android Health Connect Companion App

Web browsers cannot invoke Android's native `HealthConnectClient` SDK directly. This companion app uses the official Jetpack Health Connect SDK (`androidx.health.connect:connect-client`) to read **aggregated daily step records** (`StepsRecord.COUNT_TOTAL`) with `READ_STEPS` permission and sync them securely to your NutritionHub backend.

## Features Implemented
- Checks Health Connect availability (`SDK_AVAILABLE`, `SDK_UNAVAILABLE`, `SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED`).
- Explains permission rationale and requests `android.permission.health.READ_STEPS`.
- Handles permission denial, revoked permissions, unavailable Health Connect, and 0-record days gracefully.
- Reads daily aggregated steps (`aggregateGroupByPeriod`) so overlapping pedometer/wearable apps on the same phone are never double-counted.
- Authenticates via `POST /api/auth/login` (JWT) and syncs to `POST /api/activity/health-connect/sync`.

## Build & Installation Instructions
1. Open `d:\nutritionhub\android-companion\` in **Android Studio (Ladybug / Hedgehog or newer)** with JDK 17 and Android SDK 35.
2. Let Gradle sync download `androidx.health.connect:connect-client`.
3. Connect a physical Android device (Android 9+ with Health Connect installed, or Android 14+ where Health Connect is built in) or launch an Android Emulator with Google Play & Health Connect enabled.
4. Network endpoint setup:
   - **Android Emulator**: Keep `http://10.0.2.2:5000` (maps directly to Windows host port `5000`).
   - **Physical Android Phone via USB**: Run `adb reverse tcp:5000 tcp:5000` and set URL to `http://127.0.0.1:5000`, or use your Windows LAN IP (e.g. `http://192.168.x.x:5000`).
5. Click **Run** in Android Studio, sign in with your NutritionHub account, tap **Grant Health Connect Step Permission**, and tap **Sync Today's Steps Now**.
