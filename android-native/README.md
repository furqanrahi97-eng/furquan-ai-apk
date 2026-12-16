# FURQUAN AI — Android Native Kotlin Module

This directory contains the native Android Kotlin source files and XML resources for **FURQUAN AI (`com.furquan.ai`)**.

## Included Components
1. `FurquanControlPlugin.kt` — Capacitor 9 `@CapacitorPlugin(name = "FurquanControl")` exposing:
   - `getPermissionStates()` & `requestCorePermissions()` (Camera, Microphone, Notifications, Accessibility & Notification Listener status)
   - `launchApp({ packageName, appName })` (official `PackageManager.getLaunchIntentForPackage` + Camera intent)
   - `openSystemSettings({ section })` (Wi-Fi, Bluetooth, Display, Sound, Accessibility, Notification Access, App Details)
   - `pickDocumentSAF()` & `pickMedia()` (Android Storage Access Framework `ACTION_OPEN_DOCUMENT` & Android 13–16 Photo Picker)
   - `shareText()` (`Intent.ACTION_SEND`)
   - `readClipboard()` & `writeClipboard()` (user-triggered `ClipboardManager`)
   - `getRecentNotifications()` & `performAccessibilityAction()`
2. `FurquanAccessibilityService.kt` — Strictly scoped, user-enabled Accessibility Service (`canRetrieveWindowContent="false"`, no keylogging, no password snooping).
3. `FurquanNotificationService.kt` — Opt-in `NotificationListenerService` activated only when the user enables Notification Access in Android Settings.

## Automated CI Integration
The GitHub Actions workflow (`.github/workflows/build-apk.yml`) automatically runs `npx cap add android`, `npx cap sync android`, copies these Kotlin/XML sources into `android/app/src/main/`, wires `FurquanControlPlugin::class.java` into `MainActivity`, adds required Android 16 `<queries>` and `<service>` declarations into `AndroidManifest.xml`, and compiles `app-debug.apk` with Gradle.
