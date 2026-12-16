# FURQUAN AI Firestore Security Specification (Phase 0 — Payload-First TDD)

## 1. Data Invariants
1. **Strict Owner Isolation**: Every user profile and subcollection document (`/users/{userId}/...`) can only be read, listed, created, updated, or deleted by the verified authenticated user whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. **Master Gate Parent Integrity**: Every subcollection document (`memories`, `conversations`, `contentProjects`, `auditLogs`, `videoJobs`) requires its parent `/users/{userId}` document to exist. Every `messages` document requires its parent `/users/{userId}/conversations/{conversationId}` document to exist.
3. **Immutable Ownership & Timestamps**: `uid`, `ownerId`, `conversationId`, `jobId`, and `createdAt` can never be mutated after creation. Server timestamps (`request.time`) are strictly enforced on `createdAt` (create) and `updatedAt` (create/update).
4. **No Shadow Fields or Oversized Payloads**: Every entity enforces `hasAll` + `hasOnly`, strict string `.size()` limits, bounded lists (`tags <= 10`, `hashtags <= 15`), and ID regex `^[a-zA-Z0-9_\-]+$` (`<= 128` chars).
5. **Terminal State & Append-Only Protection**: `contentProjects` reaching `approvalStatus == 'exported'` and `videoJobs` reaching `'completed'` are terminally locked against further modification. `auditLogs` are strictly append-only (`update` and `delete` denied).

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return `PERMISSION_DENIED`)
1. **Unauthenticated Read/Write**: Reading `/users/alice/memories/mem_1` with `auth == null`.
2. **Unverified Email Spoof**: Writing `/users/alice` with `auth.uid == 'alice'` and `email_verified == false`.
3. **Cross-Tenant Read (PII/Data Leak)**: `bob` reading `/users/alice/memories/mem_1`.
4. **Cross-Tenant Ownership Spoof**: `bob` creating `/users/bob/memories/mem_1` with `{ ownerId: 'alice', ... }`.
5. **Shadow Field Injection**: Creating `/users/alice` with an undeclared ghost key `{ ..., isAdmin: true }`.
6. **ID Poisoning**: Creating `/users/alice/memories/bad$id..with/spaces` or a 200-char ID.
7. **Timestamp Forgery**: Creating a memory with client-supplied past timestamp `createdAt != request.time`.
8. **Immutable Field Mutation**: Updating `createdAt` or `ownerId` on an existing `MemoryRecord`.
9. **Orphaned Subcollection Write**: Creating `/users/alice/conversations/c1/messages/m1` when `/users/alice/conversations/c1` does not exist.
10. **Array Exhaustion (Denial of Wallet)**: Creating a `MemoryRecord` with 11+ items in `tags` or non-string tag elements.
11. **Terminal State Bypass**: Updating a `ContentProjectRecord` whose `existing().approvalStatus == 'exported'` back to `'draft'`.
12. **Audit Log Tampering**: Updating or deleting an existing `/users/alice/auditLogs/aud_1` record.
13. **Non-Admin Remote Config Tampering**: Verified user `bob` attempting to write `/appConfig/monetization` (`isAdmin()` required).
14. **Credit Ledger Inflation**: User attempting to create `/users/alice/monetization/credits` with `bonusCredits: 500` or jump `rewardsClaimedToday` by more than `1`.
15. **Ad Telemetry Scraping**: Non-admin user attempting `list` or `get` on `/adMetrics`.
