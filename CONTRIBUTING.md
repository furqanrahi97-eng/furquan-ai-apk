# Contributing to FURQUAN AI

Thank you for your interest in contributing to **FURQUAN AI**.

## Development Setup

1. Fork the repository and clone your fork locally.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env` and add your local `GEMINI_API_KEY` (never commit `.env`).
4. Start the local full-stack development server:
   ```bash
   npm run dev
   ```

## Code Quality Checks

Before opening a pull request, verify that both TypeScript type-checking and production builds succeed cleanly:

```bash
npm run lint
npm run build
```

If you modify `firestore.rules`, also lint the security rules:

```bash
npx eslint firestore.rules
```

## Pull Request Guidelines

- Keep PRs focused on a single feature, bug fix, or documentation improvement.
- Never commit API keys, `.env` files, keystores (`.keystore`, `.jks`), or personal credentials.
- Avoid `dangerouslySetInnerHTML`, raw `innerHTML`, or client-side secret exposure.
- Preserve explicit user approval guardrails on sensitive actions (calls, SMS/WhatsApp, shell commands, file deletions, content publishing).

## Reporting Security Issues

If you discover a security vulnerability, please do not open a public issue with exploit details. Contact the repository maintainer directly via GitHub so the issue can be assessed and patched responsibly.
