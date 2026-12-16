# FURQUAN AI

**Personal AI Assistant Workspace for Web, PWA, and Android 16 (Capacitor APK).**

Built with React 19, TypeScript, Vite, Tailwind CSS, Express, Capacitor, IndexedDB, and Firebase (Authentication + Firestore Cloud Sync).

---

## Core Capabilities

- **Command Hub & Voice Orb**: Real-time chat in English, Hindi, and Hinglish with multi-chat history (search, rename, delete, Markdown export), safe Markdown & code block copy, Speech-to-Text, TTS voice selector + Stop Speaking, wake-word listener (`"Hey Furquan"` / `"Jarvis"`), and personalized cyber startup splash screen.
- **10-Agent Specialized Swarm**: Sequential orchestration across *Main Orchestrator, Task Planning Agent, Research Agent, Browser Research Assistant, Coding Agent, Website Builder Agent, Android Developer Agent, File Assistant, Content Creation Agent,* and *Quality Assurance Agent* with presets, live progress bar, cancel/retry, approval gate, and persistent execution history.
- **Web & Native Android App Studio**:
  - **Web Builder**: Generates HTML/CSS/JS/React prototypes with live sandboxed preview, runtime console error capture, Auto-Fix, and ZIP export.
  - **Native Android Kotlin Builder**: Generates real Android 16 / Jetpack Compose Gradle projects (`MainActivity.kt`, `build.gradle.kts`, `AndroidManifest.xml`), Gradle build error diagnostics, and downloadable ZIP with `.github/workflows/build-apk.yml`. *(Native Kotlin apps compile via Android Studio or GitHub Actions — never falsely presented as in-browser HTML.)*
- **AI Content Studio**: Shorts, Reels, YouTube, and Post script packages with hooks, TTS voiceover preview, visual prompts, captions/hashtags, Content Calendar, and a mandatory User Approval gate.
- **Device, Android 16 Permissions & Companion Bridge**: Live runtime permission inspector, hardware diagnostics, Web Share Sheet, Screen Vision OCR, calls/SMS/WhatsApp drafting, and downloadable Node/Python/Termux local Companion Bridge scripts.
- **Firebase Cloud Sync + Local-First Vault**:
  - Works 100% offline with local IndexedDB and Web Crypto AES-256-GCM credential encryption.
  - Optional **Google Sign-In** syncs memories, conversations, content plans, and append-only security audit logs privately across devices via Firebase Firestore.

---

## Local Development

```bash
npm install
cp .env.example .env
# Add your GEMINI_API_KEY in .env (server-side only, never exposed to client bundle)
npm run dev
```

App and backend API run on `http://localhost:3000`.

---

## Firebase Security & Cloud Sync

- Firebase project configuration is stored in `firebase-applet-config.json`.
- Firestore security rules are defined in `firestore.rules` and follow strict owner-only isolation (`/users/{userId}/...`), verified email checks, strict field whitelisting, and append-only audit logs.
- **Important**: Before sharing this app broadly, please review and further harden `firestore.rules` to match your exact production requirements.

---

## Building the Android Debug APK (GitHub Actions)

1. Push this repository to GitHub (`main` branch).
2. GitHub Actions workflow `.github/workflows/build-apk.yml` automatically builds the Vite bundle, syncs Capacitor (`com.furquan.ai`), compiles `app-debug.apk` with Java 21 + Gradle, uploads the Actions artifact, and publishes a downloadable APK under **GitHub Releases**.
3. Open **Settings → AI & Voice → AI Cloud Backend URL** inside the installed Android APK and enter your hosted server URL to connect cloud Gemini features.

---

## Honest Disclosures & Platform Boundaries

- **No Unlimited Free AI**: Built-in Gemini uses free-tier quota-limited models via the server-side proxy (`GEMINI_API_KEY`). Local Ollama runs offline at ₹0 on your own hardware. Commercial APIs (OpenAI, Anthropic, DeepSeek, Perplexity) require paid billing.
- **Android 16 Privacy Boundaries**: Standard Capacitor/Web apps cannot silently override OS settings, read private third-party messages, or run background shell commands without explicit user confirmation or a user-installed Companion Bridge.
- **Explicit Approval Guardrails**: Calls, SMS/WhatsApp sends, laptop commands, and content publishing always enforce user approval and record decisions in the Security Audit Log.
