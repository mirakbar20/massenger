# QA matrix — Sprint 0 baseline

## Automated checks

| Check | Command | Current result |
|---|---|---|
| TypeScript | `npm run typecheck` | Passed during audit |
| Web export | `npm run export:web` | Passed in latest verified build |
| Android release | `npm run android:apk` | Previous release passed; rerun after P0 changes |
| Git whitespace | `git diff --check` | Existing dirty-worktree warnings remain; do not rewrite unrelated files |

## Manual two-account smoke

| Scenario | Expected | Status |
|---|---|---|
| Login A/B | Both sessions establish | Not verified in this cycle |
| Search B | B appears without leaking private fields | Not verified |
| Create DM | One chat row per pair | Partially implemented; idempotency needed |
| Text send | Exactly one row and one UI bubble | Code path exists; needs live DB test |
| Photo upload | Upload and message row reconcile | Blocked until `chat-media` is present |
| File upload | Same as photo with metadata | Direct path, no durable outbox |
| Voice upload | Android-compatible ArrayBuffer path | Code fixed; live backend still blocked by bucket |
| Reconnect | Queue drains exactly once | Text partial; media missing |
| Reaction race | No lost updates | Current JSONB read-modify-write is risky |
| Group permissions | Member/admin behavior enforced server-side | Migration-dependent |
| Calls | Two-device connect/reconnect | Not verified |

## P0 regression cases

- expired session;
- network disabled during text insert;
- network disabled during upload;
- app killed during upload;
- duplicate send tap;
- timeout after server accepted message;
- missing bucket;
- 413 file too large;
- permission denied for microphone/gallery;
- malformed realtime payload;
- deleted chat while screen is open;
- revoked account session.
