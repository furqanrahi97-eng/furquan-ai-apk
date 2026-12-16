# FURQUAN AI v2.5.0

**Release Date:** 2026-12-15  
**Package ID:** `com.furquan.ai`  
**Version:** `2.5.0`  
**Minimum Android Version:** Android 7.0 (API 24) · **Target:** Android 16 (API 36)

FURQUAN AI is a personal AI assistant workspace for Android and Web featuring voice interaction (English, Hindi & Hinglish), 10 specialized AI agents, live Web & Native Android Kotlin builders, AI Content Studio, local-first IndexedDB storage, and optional Firebase Google Cloud Sync.

---

## What's New in v2.5.0

- **Firebase Authentication & Firestore Cloud Sync**: Sign in with Google to sync memories, conversations, content plans, and append-only security audit logs privately across your phone and desktop while staying 100% usable offline.
- **10-Agent Specialized Swarm**: Real multi-step orchestration across Orchestrator, Planner, Research, Browser Research, Coder, Web Builder, Android Dev, File Assistant, Content Creator, and QA & Security Reviewer with cancel/retry and approval gate.
- **Web + Native Android Kotlin Studio**: Build interactive web apps with live preview and Auto-Fix, or generate real Kotlin Jetpack Compose Android projects with Gradle error diagnosis and ZIP export.
- **AI Content Studio & Calendar**: Generate Shorts, Reels, YouTube, and Post packages with TTS voiceover preview, visual prompts, captions/hashtags, and a mandatory approval gate.
- **Android 16 Release Hardening**: Enforced HTTPS-only transport in Capacitor, added HTTP security headers on Express, hardened `.gitignore`, and automated versioned APK + AAB + `SHA256SUMS.txt` builds via GitHub Actions.

---

## Main Features

- Multi-chat history with search, rename, delete, Markdown export, and safe code block copy
- Speech-to-Text, selectable TTS voices, Stop Speaking, and `"Hey Furquan"` wake-word support
- Personalized cyber startup splash screen with custom portrait & greeting
- Live Android/Web runtime permission inspector, hardware diagnostics, Screen Vision OCR, and Web Share Sheet
- Honest AI provider registry (quota-limited Gemini server engine, ₹0 offline Ollama, optional encrypted third-party profiles)
- Emergency Kill Switch & immutable Security Audit Log

---

## Installation Guide (Android)

1. Open the **Assets** section on the [GitHub Release page](https://github.com/furqanrahi97-eng/furquan-ai-apk/releases/latest) from your Android phone.
2. Download **`furquan-ai-v2.5.0-release.apk`** (if release signing secrets are configured) or **`furquan-ai-v2.5.0-debug.apk`**.
3. Tap the downloaded APK and allow **Install unknown apps** if prompted by Android.
4. Launch **FURQUAN AI** and configure **Settings → AI & Voice → AI Cloud Backend URL** with your hosted server URL to connect cloud Gemini features.
5. Optionally verify the download checksum against `SHA256SUMS.txt`.

---

## Compatibility

- **Android:** Android 7.0 (API 24) through Android 16 (API 36)
- **Web / Desktop:** Chrome, Edge, Brave, Safari (PWA installable)
- **APK & AAB Artifacts:** Built automatically by `.github/workflows/build-apk.yml` on GitHub Actions (`ubuntu-latest`, Java 21, Capacitor 9.2.0)

---

## Known Limitations

- Installed Android APKs require your hosted FURQUAN AI server URL (or local Ollama) for cloud AI inference because `GEMINI_API_KEY` is never bundled into client apps.
- Built-in Gemini uses quota-limited models and is not unlimited free AI.
- Standard Android 16 apps cannot silently override system radios or intercept third-party app messages without explicit user consent or the optional local Companion Bridge.
- Release signing requires adding your private Android keystore secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) in GitHub Repository Secrets.
