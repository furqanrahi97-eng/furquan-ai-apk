# Changelog

All notable changes to **FURQUAN AI** are documented in this file.
This project follows [Semantic Versioning](https://semver.org/).

## [2.5.0] - 2026-12-15

### Added
- **Firebase Authentication & Firestore Cloud Sync**: Google Sign-In (`signInWithPopup`) with owner-isolated cross-device sync for memories, multi-chat threads, content projects, and append-only security audit logs while maintaining full offline IndexedDB fallback.
- **10-Agent Specialized Swarm**: Orchestrator, Task Planner, Research, Browser Research, Coding, Website Builder, Android Developer, File Assistant, Content Creator, and Quality Assurance agents with presets, live progress bar, cancel/retry, user approval gate, and persistent history.
- **Multi-Chat Command Hub**: Conversation search, rename, delete, Markdown export, safe React Markdown renderer with one-click code copy, TTS voice selector, and Stop Speaking control.
- **Web + Native Android Kotlin Builder**: Interactive HTML/CSS/JS/React preview with Auto-Fix plus real Kotlin Jetpack Compose Gradle project generation, Gradle error diagnosis, and ZIP export.
- **AI Content Studio**: Shorts, Reels, YouTube, and Post script packages with hooks, TTS voiceover preview, visual prompts, Content Calendar, and mandatory user approval gate.
- **Android 16 Permissions & Hardware Inspector**: Live runtime permission status, device hardware info, and native Web Share Sheet integration.
- **Free AI Image Studio (`FLUX.1 Schnell`, `SDXL Lightning`, `Background Removal`)**: Real Text-to-Image generation and transparent PNG cutout pipelines backed by verified Hugging Face Spaces (`/api/image/*`), Workspace file archival, and seamless handoff to Video Studio Image-to-Video.
- **Free AI Video Generator & Pure Node.js Cloud Run Fallback**: LTX Video & Wan 2.2 Text-to-Video / Image-to-Video via `video_backend/` FastAPI or automatic Node.js Gradio REST/SSE fallback (`server/gradioHttpClient.ts`, `server/videoProxy.ts`) so Cloud Run Node-only containers bind `PORT=3000` cleanly without requiring Python.
- **Downloads & Release Center**: Dedicated release module (`ReleasesHub`) surfacing live GitHub Releases APK/AAB downloads and checksum details.
- **Automated Android Release CI**: GitHub Actions workflow (`.github/workflows/build-apk.yml`) compiling versioned Android APK + AAB artifacts with SHA-256 checksums, optional release keystore signing, and automatic GitHub Release publishing.
- **Repository & Release Documentation**: Updated `README.md`, `RELEASE_NOTES.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, and hardened `.gitignore`.

### Security & Hardening
- Enforced HTTPS-only transport (`cleartext: false`, `allowMixedContent: false`) in `capacitor.config.json`.
- Added `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and disabled `X-Powered-By` in `server.ts`.
- Enforced server-side sliding-window rate limiting (`60 req/min`), strict action allowlist, and mandatory approval policy on consequential actions.
- Deployed hardened `firestore.rules` enforcing owner-only verified-email access, strict schema validation, and immutable append-only audit logs.
- Replaced `innerHTML` in the Dev Studio starter template with `replaceChildren()`.
