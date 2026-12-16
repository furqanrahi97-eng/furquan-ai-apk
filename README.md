# FURQUAN AI

**Personal AI Assistant Workspace for Android (Capacitor APK/AAB) & Responsive Web/PWA.**

- **Version:** `2.5.0`
- **Android Package ID:** `com.furquan.ai`
- **Minimum Android Version:** Android 7.0 (API 24)
- **Target Android Version:** Android 16 (API 36)
- **Repository:** [furqanrahi97-eng/furquan-ai-apk](https://github.com/furqanrahi97-eng/furquan-ai-apk)
- **Latest Releases:** [GitHub Releases](https://github.com/furqanrahi97-eng/furquan-ai-apk/releases)

---

## Features

- **Command Hub & Voice Orb**: Real-time chat in English, Hindi, and Hinglish with multi-chat history (search, rename, delete, Markdown export), safe Markdown rendering with one-click code copy, Speech-to-Text, TTS voice selector + Stop Speaking, wake-word listener (`"Hey Furquan"` / `"Jarvis"`), and personalized cyber startup splash screen.
- **10-Agent Specialized Swarm**: Sequential orchestration across *Main Orchestrator, Task Planning Agent, Research Agent, Browser Research Assistant, Coding Agent, Website Builder Agent, Android Developer Agent, File Assistant, Content Creation Agent,* and *Quality Assurance Agent* with presets, progress bar, cancel/retry, approval gate, and persistent execution history.
- **Web & Native Android App Studio**:
  - **Web Builder**: Generates HTML/CSS/JS/React prototypes with live sandboxed preview, runtime console error capture, Auto-Fix, and ZIP export.
  - **Native Android Kotlin Builder**: Generates Android 16 / Jetpack Compose Gradle projects (`MainActivity.kt`, `build.gradle.kts`, `AndroidManifest.xml`), Gradle build error diagnostics, and downloadable ZIP with CI workflow.
- **AI Image Studio (₹0 Free Spaces)**: Text-to-Image generation and PNG background removal powered by verified public Hugging Face Spaces (`black-forest-labs/FLUX.1-schnell`, `ByteDance/SDXL-Lightning`, `not-lain/background-removal`) with live Space health checks, Custom Space ID override, workspace file archival, and one-click transfer into Video Studio.
- **AI Video Studio & Free AI Video Generator**: Real Text-to-Video and Image-to-Video powered by free public Hugging Face Spaces (**LTX Video** and **Wan 2.2**) via a modular Python FastAPI backend (`video_backend/`) proxied at `/api/video/*` with automatic pure-Node.js Gradio REST/SSE fallback on Cloud Run / Node-only containers, Custom Space ID override, MP4 playback & download, Timeline Video Editor, Scripts, Voiceover preview, and Content Calendar.
- **Downloads & Release Center**: Dedicated release hub displaying GitHub APK/AAB artifacts, SHA-256 verification status, and direct install guidance.
- **Device, Android 16 Permissions & Companion Bridge**: Live runtime permission inspector, hardware diagnostics, Web Share Sheet, Screen Vision OCR, calls/SMS/WhatsApp drafting, and downloadable Node/Python/Termux local Companion Bridge scripts.
- **Firebase Cloud Sync + Local-First Vault**: Works 100% offline with IndexedDB and Web Crypto AES-256-GCM local encryption; optional Google Sign-In syncs memories, chats, video jobs, content plans, and append-only audit logs privately via Firebase Firestore.

---

## Screenshots

| Startup Identity Splash | Workspace Modules |
| --- | --- |
| Personalized cyber boot splash with custom portrait & greeting | Command Hub · 10-Agent Swarm · App Studio · Content Studio · Device Control · Memory Vault · AI Brain |

> Add live device screenshots inside `docs/screenshots/` after installing the Android APK from GitHub Releases and embed them here.

---

## Android APK Installation

1. Open the [**GitHub Releases**](https://github.com/furqanrahi97-eng/furquan-ai-apk/releases/latest) page on your Android phone.
2. Under **Assets**, download `furquan-ai-v2.5.0-release.apk` (if release signing secrets are configured) or `furquan-ai-v2.5.0-debug.apk`.
3. Tap the downloaded APK and grant **Install unknown apps** permission when prompted by Android.
4. Open **FURQUAN AI**, go to **Settings → AI & Voice → AI Cloud Backend URL**, and enter your hosted server URL to enable cloud Gemini AI features.
5. Verify download integrity using the attached `SHA256SUMS.txt` file.

---

## Local Build Instructions

### Prerequisites
- Node.js 22+
- Python 3.10+ (required for the FastAPI AI Video Generator backend in `video_backend/`)
- Java 21 (Temurin JDK) & Android SDK (only required for local Android APK/AAB compilation)

### 1. Run Web + API Server Locally
```bash
npm install
pip install -r video_backend/requirements.txt
cp .env.example .env
# Edit .env and set GEMINI_API_KEY (and optional HF_TOKEN for higher Hugging Face Space quotas)
npm run dev
```
The Express gateway starts on `http://localhost:3000` and supervises the Python FastAPI video service on `127.0.0.1:8001`.

### 2. Type Check & Production Web Build
```bash
npm run lint
npm run build
```

### 3. Build Android APK & AAB Locally (Optional)
```bash
npx cap add android
npx cap sync android
cd android
./gradlew :app:assembleDebug
./gradlew :app:bundleRelease
```

---

## Automated GitHub Actions Release & Signing Setup

Every push to `main` or tag push matching `v*.*.*` triggers `.github/workflows/build-apk.yml`, which automatically:
1. Runs `npm run lint` and `npm run build`.
2. Syncs Capacitor (`com.furquan.ai`) and injects `versionName` and `versionCode` from `package.json`.
3. Compiles and verifies `furquan-ai-v<version>-debug.apk` and `furquan-ai-v<version>-*.aab`.
4. Computes `SHA256SUMS.txt` and publishes a full **GitHub Release** with downloadable assets.

### Optional: Production Release Signing (Play Store Ready)
Never commit your keystore or passwords to Git. To enable signed Release APK and signed AAB builds in GitHub Actions, add these four secrets under **Repository Settings → Secrets and variables → Actions**:

| Secret Name | Description |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded `.keystore` / `.jks` file (`base64 -w0 release.keystore`) |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore store password |
| `ANDROID_KEY_ALIAS` | Key alias inside the keystore |
| `ANDROID_KEY_PASSWORD` | Key password |

Also verify **Settings → Actions → General → Workflow permissions** is set to **Read and write permissions**.

---

## API & Firebase Configuration

- **Gemini API**: Configured exclusively via server-side environment variable `GEMINI_API_KEY` (see `.env.example`). Never placed in browser bundles or committed to Git.
- **Provider Cost Transparency**: Built-in Gemini uses free-tier quota-limited models via the server proxy (not unlimited free AI). Local Ollama runs offline at ₹0 on your own hardware. Commercial cloud APIs (OpenAI, Anthropic, DeepSeek, Perplexity) require paid provider accounts.
- **Firebase Auth & Firestore**: Web app identifiers live in `firebase-applet-config.json`. Access control is enforced server-side by `firestore.rules` (strict owner-only `/users/{userId}/...`, verified email required, append-only audit logs). Please review and harden `firestore.rules` before sharing the app broadly.

---

## Known Issues & Limitations

- **Standalone APK Requires Backend URL**: Because Gemini API keys are kept strictly server-side, the installed Android APK needs your hosted backend URL configured in **Settings → AI & Voice** for cloud AI calls. Local IndexedDB vault and offline features work without a backend.
- **Android 16 Privacy Restrictions**: Standard Capacitor/Web apps cannot silently toggle OS radios, read third-party app messages, or execute background shell commands without explicit user confirmation or the optional user-installed Companion Bridge.
- **Build-Time Dev Tooling Advisories**: `bun audit` currently reports 4 moderate advisories strictly inside build-time/dev transitive CLI dependencies (`glob`, `minimatch` via `@capacitor/cli`, `vite-plugin-pwa`, `eslint`); none are bundled into the runtime web app, Android WebView, or Express server.

---

## Documentation

- [Changelog](./CHANGELOG.md)
- [Release Notes](./RELEASE_NOTES.md)
- [Contributing Guidelines](./CONTRIBUTING.md)


## Download Latest APK

- **[Download Latest APK](https://github.com/furqanrahi97-eng/furquan-ai-apk/releases/latest)**
- [View all versions and release notes](https://github.com/furqanrahi97-eng/furquan-ai-apk/releases)

The APK download appears after the GitHub Actions Android build succeeds and publishes a release. For reliable in-place app updates, configure the same persistent Android release keystore for every release build.
