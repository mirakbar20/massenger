# Production Readiness Audit & Roadmap — 2026-12-08

Scope: `messenger-app` (Expo SDK 57 / React Native 0.86 / Expo Router / Zustand /
Supabase + LiveKit). Evidence was collected from source code, a read-only probe
of the live Supabase PostgREST schema (anon/publishable key), `npm run
typecheck`, and the new unit suite. No destructive command was run against
production, and no DDL was applied: this workspace has no Supabase management
token or service-role credential.

## 1. Verified architecture

```text
Expo Router screens (47 routes)
  → UI components (38)
  → Zustand stores (11; useChatStore is the messaging core)
  → Supabase Auth / Postgres+RLS / Realtime / Storage
  → Edge Functions (8) + LiveKit
```

Message flow: optimistic message → persistent outbox (`pendingMutations`) →
idempotent `messages` upsert (`sender_id,client_message_id`) → Realtime event →
dedupe/reconcile. Media: local file → `chat-media` Storage → URL in `messages`.

Live schema probe (2026-12-08) confirmed that production already has:
`chats.pinned_message_id`, `chats.wallpaper_url`, `chat_participants.is_pinned`,
`is_archived`, `is_muted`, `last_read_at`, canonical `messages` columns,
`user_sessions`, `chat_folders`, `blocked_users`, `polls`, `stories`. `push_tokens`
and `call_participants` exist (the probe used the wrong PK column `id`; both are
composite-key tables). `profiles` columns exist but direct SELECT is denied to
`anon`, which is expected after the presence-hardening migration.

## 2. Baseline checks

| Check | Result |
|---|---|
| `npm run typecheck` | PASS (after this pass) |
| `npm test` | PASS — 13 tests |
| `npm run export:web` | PASS — 51 static routes bundled |
| Android release build | not re-run in this environment |

## 3. Fixed in this pass

### Core messaging
- **2026-12-09 follow-up:** chat-list compatibility fallback covers all three
  preference columns; forwarding preserves rich message types; failed chrono
  capsules are retryable and double-tap-safe; voice-room polling is focus-aware;
  encrypted history decrypts with one key pass per page instead of N+1 lookups.
- **Archive is real now**: `chat_participants.is_archived` is loaded, persisted,
  filtered out of normal lists, and exposed as an “Архив (N)” chip.
  (`store/useChatStore.ts`, `app/(tabs)/chats.tsx`, `types/index.ts`).
- **Pins are server-backed**: `is_pinned` replaces the previous local-only state;
  the swipe action and a new long-press menu persist it.
- **Per-chat mute** is available from the long-press menu (already available in
  the user profile sheet).
- **Forwarding is offline-safe/idempotent and URI-safe**: forwarding text/media
  now goes through the same optimistic outbox as normal sends, keeps attachment
  type/metadata, and renders a “Пересланное сообщение” marker. Uploadable
  attachments may only reference this project's `chat-media` objects (or
  https Giphy/sticker URLs), so a crafted message cannot make the client read a
  local file or fetch an internal host. The previous direct insert could lose the
  message offline and had no `client_message_id`.
- **Chrono messages use the outbox**: offline/failed capsules keep a retry
  payload instead of being deleted.
- **Persisted history is capped** at 120 messages per chat to bound AsyncStorage.

### Security and correctness
- **OAuth cannot bypass TOTP in the app shell**: the root layout computes AAL for
  every session, blocks rendering/data effects while the check is pending, fails
  closed on assurance errors, and routes AAL1 sessions with a verified factor
  through the MFA screen. Server-side `aal` enforcement is still a residual risk
  (see below).
- **Own encrypted messages can be decrypted after reload**: ECDH decryption now
  uses the recipient's public key for outgoing messages; group encrypted chats
  use the group key, and missing keys produce an explicit state instead of a
  wrong-key failure.
- **Group E2EE never stores plaintext keys**: `initGroupEncryption` aborts before
  writing anything if a participant has no public key.
- **Voice-room access codes are server-only**: the client no longer selects or
  compares `access_code`; `livekit-token` validates it with the service role.
  The table is also removed from the Realtime publication (Realtime sends full
  rows regardless of column grants) and the room directory polls every 15s.
- **Forwarding cannot leak secret-chat text**: messages from an encrypted chat
  are blocked from forwarding; forwarding into an encrypted chat uses the
  encrypted send path for text and rejects attachments.
- **LiveKit namespace confusion closed**: call tokens are only issued for
  `call-…` rooms, voice rooms only for `room-…` rooms.
- **Uploads**: avatar/cover upload uses the same native-safe reader as chat
  media (fixes Android `content://`/`file://` failures) and enforces a 50 MB cap.
- **Session persistence**: Supabase sessions are chunked across SecureStore
  entries, avoiding Android's ~2 KB per-value limit.
- **Edge functions**: `auto-delete-inactive` fails closed without `CRON_SECRET`,
  requires POST, uses constant-time comparison and no longer returns deleted-user
  PII; `ai-chat` moved the Gemini key out of the query string; `jira-webhook`
  no longer accepts a secret query parameter; `send-notification` now respects
  per-chat `is_muted` for message pushes (calls still ring).
- Removed permanent fake “NEW” sidebar badges, fixed the profile counter label,
  fixed the fallback call button (it previously opened a non-existent room), and
  disabled the fake group-invite fallback.

### Engineering quality
- Pure message helpers extracted to `lib/messageUtils.ts`.
- SecureStore chunk helpers in `lib/secureStoreChunks.ts`.
- Node test suite (`tests/`) + `scripts/run-tests.mjs`; `npm test` / `npm run verify`.
- GitHub Actions workflow `.github/workflows/ci.yml` (typecheck + tests).
- `scripts/verify-supabase-chat-schema.ps1` now checks the new preference columns
  and that `voice_rooms.access_code` is not readable by the anon key.
- Idempotent hardening migration
  `supabase/migrations/202612080001_production_hardening.sql`.

## 4. Server steps

1. **`202612080001_production_hardening.sql` is applied (2026-12-09).**
   Verified in production: `chat_participants_protect_identity` and
   `chat_participants_insert_guard` exist, only the admin INSERT policy remains,
   `messages/calls` identity triggers exist, `voice_rooms.access_code` is not
   readable by `authenticated`, and premium/bot profile updates are revoked.
2. **Deploy the changed Edge Functions**:
   `auto-delete-inactive`, `ai-chat`, `jira-webhook`, `livekit-token`.
3. **Configure `CRON_SECRET`** before invoking auto-delete; the function now
   returns 503 when the secret is missing.
4. **Apply the client build** and run device QA (two accounts, Android + web).

## 5. Remaining roadmap

### Phase 0 — release gate (blocking)
- Apply the SQL migration and deploy functions; verify with the queries at the
  bottom of the migration.
- Android/web two-account smoke: text, image, voice, file, GIF, forward,
  offline queue, reconnect, read badges, pin/archive, mute.
- Push delivery with FCM/APNs credentials on a physical device.
- Two-device LiveKit call and voice room (including private-room code path).
- Build a signed release APK/AAB and record the version.

### Phase 1 — product completion (highest user value)
- Saved Messages: implemented 2026-12-09 on top of the existing
  `create_saved_messages` RPC; the mobile chat list has an “Избранное” cell and
  the self-only chat hides calls/profile actions.
- Group invites toggle + “who can message me” enforcement in RPC/RLS.
- Channels: create, post, subscribe (only a `ChannelCard` shell exists today).
- Bots runtime: command dispatch, replies and callback queries (BotFather only
  writes rows; nothing executes them).
- Per-chat notification exceptions and mute already support `is_muted`; add
  server filtering for muted chats in `send-notification`.
- Photo editor / multi-photo albums and video thumbnails.

### Phase 2 — hardening and scale
- `chat-media` privacy: resolved 2026-12-10 (private bucket, membership-scoped
  access, signed URLs in all render paths).
- Remove `phone` from ordinary profile SELECT (currently visible to every
  authenticated user) and expose it through an owner-only RPC.
- Per-user/IP rate limits for `ai-chat`, `send-notification`, `livekit-token`;
  restrict CORS to known origins.
- Multi-device E2EE key recovery/verification (the current model is a useful
  foundation, not a complete Signal-style protocol).
- Group E2EE key distribution is not implemented: encrypted group sends fail
  closed instead of storing plaintext keys. Wire wrapped-key import/export
  before exposing encrypted groups in the UI.
- Message search server-side and unread/read-receipt semantics for groups.

### Phase 3 — cleanup
- Projects/Integrations/Vault placeholders: either wire real data or remove the
  screens (`app/projects.tsx`, `app/integrations.tsx`, profile vault tab).
- Split `useChatStore` into message/outbox/realtime modules; add integration
  tests against a local Supabase instance.

## 6. Commands

```bash
npm run typecheck     # TypeScript
npm test              # pure unit tests (no device/Supabase required)
npm run verify        # typecheck + tests
npm run export:web    # web bundle check
npm run android:apk   # local release APK
```

Apply SQL:
`supabase/migrations/202612080001_production_hardening.sql`

Deploy functions (with Supabase CLI linked):
```bash
supabase functions deploy auto-delete-inactive --no-verify-jwt
supabase functions deploy ai-chat
supabase functions deploy jira-webhook --no-verify-jwt
supabase functions deploy livekit-token
```

## 7. Residual risks not fixable in this workspace

- **Compliance:** see `COMPLIANCE.md`. Legal documents/operator details are
  templates, production registration is gated by `LEGAL_DOCS_READY`, and
  data-residency/moderation/DPA work is required before launch.

- The hardening migration is applied and a project-scoped PAT is stored locally
  for the Supabase MCP server (not in git/config). No service-role credential is
  available; server-side work still goes through SQL migrations.
- MFA is enforced by the app shell; PostgREST/Realtime policies do not check
  `auth.jwt()->>'aal'`. A stolen AAL1 access token can still call the API
  directly. Add AAL checks to sensitive RPC/edge-function paths (and consider
  restrictive RLS for accounts with verified factors) before treating 2FA as a
  server-side security boundary.
- Media access mappings exist for attachments; run the media audit when adding
  new upload paths so every object is registered to a chat.
- Push delivery and bidirectional audio/video require physical devices and
  FCM/APNs credentials.
- `npm audit --omit=dev` reports 27 advisories (11 moderate, 14 high,
  2 critical), almost all transitive Expo/CLI/build-tool packages (zod,
  xml-dom, ws, node-forge, cross-spawn). No `npm audit fix --force` was applied
  because it would jump outside the pinned Expo 57 / RN 0.86 matrix; schedule an
  Expo SDK upgrade and re-audit instead.
- Migration history in production is incomplete (older files were applied
  manually); do not run `supabase db push` blindly.
