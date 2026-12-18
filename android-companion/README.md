# NutritionHub Android Companion App

The NutritionHub Android Companion App is a Kotlin application that
tracks daily steps using the Android phone's **built-in hardware
step-counter sensor** (`Sensor.TYPE_STEP_COUNTER`) and synchronizes
activity data with the NutritionHub backend.

**This implementation does not use Google Health API, Google Fit,
Fitbit, or Health Connect to count steps.**

## 1. Features

-   Sign in using an existing NutritionHub account.
-   Connect to a locally running NutritionHub backend.
-   Read steps from the phone's built-in hardware step counter.
-   Start tracking only after the user taps **Enable Automatic
    Tracking**, confirms the action, and grants the requested Android
    permissions.
-   Run tracking as a foreground service with a visible notification.
-   Maintain a daily step total and synchronize it with the
    authenticated NutritionHub backend.
-   Pause tracking at any time.
-   Report unavailable hardware sensors or revoked permissions instead
    of displaying fabricated step data.

## 2. Requirements

-   Android Studio.
-   JDK 17.
-   Android SDK Platform 35.
-   A physical Android device running Android 8.0 (API 26) or later.
-   A device with a built-in step-counter sensor
    (`Sensor.TYPE_STEP_COUNTER`).
-   NutritionHub backend running and reachable on port 5000.
-   A registered NutritionHub account.

The project uses `minSdk = 26`, `compileSdk = 35`, and Java/Kotlin JVM
target 17. A physical phone is recommended because some emulators do not
expose a hardware step-counter sensor.

## 3. Start the NutritionHub Backend First

The companion app requires the main backend for login and step
synchronization.

1.  Start MongoDB.

2.  Start the NutritionHub backend from the repository root:

    ``` powershell
    cd D:\nutritionhub
    npm start
    ```

3.  Confirm the backend is reachable in a browser:

    `http://localhost:5000/health`

4.  Keep the backend running while using the Android app.

For a fresh installation, first follow the root repository README to
install Node.js dependencies and configure the root `.env` file.

## 4. Open and Build in Android Studio

1.  Open Android Studio.
2.  Select **Open**.
3.  Select the `android-companion` folder inside the cloned NutritionHub
    repository.
4.  Wait for Gradle sync to finish. Allow Android Studio to download any
    required Gradle, Android Gradle Plugin, Kotlin, and Android SDK
    components.
5.  Connect a physical Android phone with USB debugging enabled, or
    select a compatible emulator.
6.  Select the device in Android Studio.
7.  Click **Run** to build, install, and launch the app.

The Android application ID is:

``` text
com.nutritionhub.companion
```

## 5. Configure the Backend URL

The app needs a backend URL that is reachable **from the Android
device**.

### Option A --- Android Emulator

Use:

``` text
http://10.0.2.2:5000
```

`10.0.2.2` is the Android Emulator's special address for reaching the
host computer's localhost.

### Option B --- Physical Android phone over USB

1.  Connect the phone to the computer and enable USB debugging.

2.  Make sure Android Platform Tools (`adb`) are installed and available
    in the terminal.

3.  Run:

    ``` powershell
    adb reverse tcp:5000 tcp:5000
    ```

4.  Enter this URL in the app:

    ``` text
    http://127.0.0.1:5000
    ```

### Option C --- Physical Android phone over Wi-Fi

1.  Connect the phone and computer to the same trusted Wi-Fi network.

2.  Find the computer's local IPv4 address:

    ``` powershell
    ipconfig
    ```

3.  Find the IPv4 address under the active Wi-Fi adapter.

4.  Enter the address in the app using port 5000. For example:

    ``` text
    http://192.168.1.10:5000
    ```

    Replace the example IP with the actual computer address.

5.  If Windows Firewall blocks the connection, allow the Node.js server
    or TCP port 5000 on the trusted private network.

**Do not enter `http://localhost:5000` on a physical phone.** On the
phone, `localhost` refers to the phone itself, not the computer running
NutritionHub.

## 6. Sign In and Enable Step Tracking

1.  Open the installed NutritionHub Companion App.
2.  Enter the correct backend URL using one of the options above.
3.  Enter the email and password of an existing NutritionHub account.
4.  Tap **Login**.
5.  Tap **Enable Automatic Tracking**.
6.  Read the confirmation prompt and continue only if you want tracking
    enabled.
7.  Grant the Android **Activity Recognition** permission when
    requested.
8.  Grant notification permission when requested on Android versions
    that require it.
9.  Confirm that the app shows tracking as enabled.

Tracking does not start merely because the app is installed or opened.
The user must explicitly enable it.

To stop tracking, tap **Pause Tracking** in the companion app. The
foreground tracking service is stopped.

## 7. Permissions

The app declares and uses Android permissions for:

-   `android.permission.INTERNET` --- communicate with the NutritionHub
    backend.
-   `android.permission.ACTIVITY_RECOGNITION` --- access the device's
    step-counter sensor on supported Android versions.
-   `android.permission.FOREGROUND_SERVICE` --- run the visible tracking
    service.
-   `android.permission.FOREGROUND_SERVICE_HEALTH` --- declare the
    health-related foreground service type on supported Android
    versions.
-   `android.permission.POST_NOTIFICATIONS` --- show the tracking
    notification on Android versions that require notification
    permission.

The user can deny or revoke permissions. In that case, tracking remains
disabled or is stopped, and the app reports the status.

## 8. How Step Counting Works

1.  After the user enables tracking, the app registers a listener for
    Android's `Sensor.TYPE_STEP_COUNTER`.
2.  Android reports the sensor's cumulative step count since the last
    device reboot.
3.  The companion app calculates the current day's increment from the
    saved cumulative baseline.
4.  It preserves the accumulated daily total when tracking is paused and
    resumed, and establishes a new baseline so steps taken while paused
    are not added.
5.  The app resets the daily total when the local calendar date changes.
6.  The app sends authenticated activity updates to the NutritionHub
    backend using the signed-in user's JWT.

The app does not invent step counts. If the device does not provide the
required hardware sensor, tracking cannot operate on that device.

## 9. Build an APK

To build a debug APK from Android Studio:

1.  Open the `android-companion` project.
2.  Select **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
3.  Wait for the build to complete.
4.  Android Studio displays a notification with a link to the generated
    APK.

The usual debug APK output location is:

``` text
android-companion/app/build/outputs/apk/debug/app-debug.apk
```

You can also build from the `android-companion` directory using the
Gradle wrapper on Windows:

``` powershell
.\gradlew.bat assembleDebug
```

The generated APK can be installed on a compatible Android device for
testing.

## 10. Troubleshooting

### Login fails

-   Confirm the main backend is running.
-   Confirm the server URL is reachable from the phone.
-   Confirm the account email and password are correct.
-   Confirm MongoDB is connected to the backend.

### Cannot connect to the server

-   For an emulator, use `http://10.0.2.2:5000`.
-   For a USB-connected phone, run `adb reverse tcp:5000 tcp:5000` and
    use `http://127.0.0.1:5000`.
-   For Wi-Fi, use the computer's LAN IPv4 address and check Windows
    Firewall.

### Step counter is unavailable

-   Use a physical phone that has a hardware step-counter sensor.
-   Some emulators do not provide this sensor.
-   The app cannot count steps if the device does not expose
    `Sensor.TYPE_STEP_COUNTER`.

### Tracking does not start

-   Sign in first.
-   Tap **Enable Automatic Tracking** and confirm.
-   Grant Activity Recognition permission.
-   Grant notification permission if Android requests it.
-   Check that the phone supports the step-counter sensor.

### Steps are not synchronized

-   Confirm the phone can reach the backend URL.
-   Confirm the backend is running and MongoDB is connected.
-   Confirm you are signed in and your session is valid.
-   Keep the app's tracking service enabled.

------------------------------------------------------------------------

## 11. Important Implementation Note

The Android Companion App uses the phone's built-in hardware step
counter and sends step activity to the NutritionHub backend. **Health
Connect permissions and Google Health API OAuth are not part of this
companion app's step-counting workflow.**
