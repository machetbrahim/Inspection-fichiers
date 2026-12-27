# Security Specification — BM ACADEMY AI Textbook Studio

## 1. Data Invariants
1. **Identity Integrity**: Every book, page, finding, revision, visual asset, team member, and notification must carry a valid `ownerId` (or `recipientUid`) matching the authenticated verified user's UID (or admin override).
2. **PII Isolation**: User email addresses are isolated in `/users/{userId}/private/info` and are only readable by the document owner or the verified studio admin (`machetbrahim1980@gmail.com`).
3. **Master Gate Relational Sync**: Every subcollection document under `/books/{bookId}` (`pages`, `findings`, `revisions`) verifies parent book ownership via `get()` against `/books/{bookId}`.
4. **Immutable Audit Trail**: Entries in `/books/{bookId}/revisions` cannot be modified or deleted by standard clients.
5. **Bounded Sizes**: All strings, arrays (`standards <= 10`, `fonts <= 15`, `svgOverlayLabels <= 12`), and IDs (`<= 128`, regex `^[a-zA-Z0-9_\-]+$`) enforce strict size caps to stay far below Firestore's 1MB limit.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must match `request.time`.
7. **Market Segregation**: Books strictly enforce `market in ['USA', 'Quebec']`, `language in ['en-US', 'fr-CA']`, and `pageFormat in ['US_LETTER', 'A4']`.

## 2. The "Dirty Dozen" Attack Payloads (Must All Return `PERMISSION_DENIED`)
1. Unauthenticated read of `/books/book_1`.
2. Email spoofing: `email == 'machetbrahim1980@gmail.com'` with `email_verified == false`.
3. Cross-user read of `/users/{otherUid}/private/info`.
4. Blanket list query on `/books` without `where('ownerId', '==', uid)`.
5. Shadow field injection on `/books` create (`{ ...validBook, isApprovedOverride: true }`).
6. Self-assigned privilege escalation on `/users/{uid}` create (`{ role: 'owner' }` for non-admin user).
7. ID poisoning on `/books/{longInvalidId}` with a 200-char ID or spaces/slashes.
8. Client-spoofed `ownerId` on `/books` create (`ownerId: 'someone_else'`).
9. Client-spoofed timestamp on `/books` create (`createdAt: '2020-01-01T00:00:00Z'`).
10. Unbounded array injection on `/books` create (`standards` with 50 elements).
11. Unauthorized modification of `/books/{bookId}/revisions/{revId}` (immutable log).
12. Value poisoning on `/books/{bookId}/findings/{findingId}` update (`confidence: 999` or non-integer).
