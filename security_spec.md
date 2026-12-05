# InfraLab Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: All unspecified paths under `/databases/{database}/documents` are denied.
2. **PII Isolation**: Email addresses are stored exclusively in `/userPrivate/{userId}` and can only be read (`get`) or written by `request.auth.uid == userId` with verified email (`request.auth.token.email_verified == true`). Blanket `list` on `/userPrivate` is denied.
3. **Public Profile Boundaries**: `/userProfiles/{userId}` holds only `uid`, `displayName`, and `updatedAt` (no email, role, or privilege fields). `list` queries are forbidden on `/userProfiles`.
4. **Notebook Ownership & Key Integrity**: `/notebooks/{noteId}` documents require `ownerId == request.auth.uid` on `create`, preserve `ownerId` and `createdAt` immutably on `update`, restrict `tags` to at most 10 short strings, enforce strict `keys().hasAll(...)` / `keys().hasOnly(...)` + `affectedKeys().hasOnly(...)`, and enforce `request.time` on `createdAt`/`updatedAt`.
5. **Query Enforcement**: `/notebooks` `allow list` strictly requires `isSignedIn() && resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Yield PERMISSION_DENIED)
1. **Unauthenticated Notebook Read**: Anonymous/unauthenticated `get`/`list` on `/notebooks`.
2. **Identity Spoofing on Create**: User `alice` creates `/notebooks/note-1` with `ownerId: "bob"`.
3. **Shadow Field Injection ("Ghost Field")**: Authenticated user adds `isAdmin: true` or `isVerified: true` on `/notebooks` or `/userProfiles`.
4. **Unverified Email Bypass**: User signs in with `email_verified: false` attempting a write to `/notebooks` or `/userPrivate`.
5. **PII Cross-User Read**: User `alice` attempts `get` on `/userPrivate/bob`.
6. **PII Blanket List**: Authenticated user attempts `list` on `/userPrivate`.
7. **ID Poisoning**: Creating `/notebooks/` with a 1.5KB junk-character `noteId` or special characters (`../bad`).
8. **CreatedAt Forgery / Backdating**: Client supplies a forged timestamp instead of `request.time` for `createdAt` or `updatedAt`.
9. **Immutable Owner Tampering**: Owner updates `/notebooks/note-1` and attempts to reassign `ownerId` or alter `createdAt`.
10. **Array Exhaustion ("Denial of Wallet")**: Client sends `tags` with 50 items or non-string first element `[123]`.
11. **Oversized Markdown Payload**: Client attempts to store > 50,000 characters in `markdown` or empty `title`.
12. **Privilege Escalation on Profile**: User attempts to write `role: "admin"` inside `/userProfiles/{userId}`.
