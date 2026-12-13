# Production Readiness Audit & Roadmap — 2026-12-13

Scope: `messenger-app` (Expo SDK 57 / React Native 0.86 / Expo Router / Zustand /
Supabase + LiveKit). Evidence was collected from source code, the applied
migrations, the read-only Supabase PostgREST schema probe (anon/publishable key),
`npm run typecheck`, `npm test`, `npm run license:check`, and
`scripts/verify-supabase-chat-schema.ps1`. No destructive command was run. The
2026-12-12/13 schema changes were applied as forward migrations 006–013.

## 1. Verified architecture

```text
Expo Router screens (~60 route modules)
  → UI components (44)
  → Zustand stores (13; useChatStore is the messaging core)
  → Supabase Auth / Postgres+RLS / Realtime / Storage
  → Edge Functions (11) + LiveKit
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

The 2026-12-12/13 security migrations add `storage_object_metering`,
`chats.workspace_id`, Stories policy/length constraints and the key-backup KDF
bound; earlier channel migrations added comments, private channels, scheduled
posts and analytics. The 2026-12-13 read-only schema check passes for the
required tables/columns and private buckets.

## 2. Baseline checks

| Check | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm test` | PASS — 18/18 tests |
| `npm run export:web` | PASS — static web export |
| `npm run license:check` | PASS — no strong-copyleft in `node_modules` |
| `scripts/verify-supabase-chat-schema.ps1` | PASS — tables/columns and private buckets |
| `npx expo-doctor` | PASS — 21/21 checks; Expo SDK 57 patch packages aligned |
| Android release build / device QA | not run in this environment |

## 3. Fixed in this pass

### Security pass (2026-12-12/13, applied)
- **Storage metering is server-derived**: `storage_object_metering` keeps one row
  per object path, so forwarding one upload into several chats does not multiply
  usage. A Storage trigger derives the chat and workspace from the upload path,
  verifies membership, deduplicates and enforces quota under a transaction-scoped
  advisory lock. Chats not bound to a workspace fall under a per-user 5 GB safety
  cap. `check_chat_storage_quota`, `check_storage_quota` and
  `get_workspace_storage_usage` expose the reads; the billing screen shows the
  meter.
- **Bucket size limits are enforced by the server**: `chat-media` and
  `project-files` 50 MB, `avatars`/`covers` 10 MB. A direct Storage API call
  cannot bypass the client cap.
- **Chats bind to workspaces explicitly**: `chats.workspace_id` plus
  `set_chat_workspace()`, which requires both chat-admin and workspace-admin
  rights. New channels and groups bind the active workspace, so uploads are
  attributed server-side. Legacy chats remain unbound.
- **Stories hardened**: insert requires an HTTPS image URL (≤2048), 1–500
  content and expiry within 24h; select is limited to self, shared-chat authors
  and excludes either-direction blocks; view counts are owner-only. Legacy
  permissive story policies were removed so they cannot OR with the new checks.
- **Scheduled channel posts**: only the author may edit content/time; other
  admins may only cancel; identity fields and legal holds are immutable; the
  publisher skips held posts.
- **Retention with legal holds**: stories, reports, workspace audit log and
  scheduled posts carry `legal_hold`; daily cleanup uses closure/update time and
  never deletes held rows.
- **Key backup**: PBKDF2-SHA256 600k for new backups (200k–2M accepted for old
  ones) + AES-256-GCM with a fresh salt/IV; encrypt/decrypt is round-trip
  verified; restore never overwrites a local key or replaces a different server
  public key without explicit confirmation.
- **Product work shipped**: Stories (24h), channel comments, scheduled posts,
  private channels, channel analytics, workspace/RBAC/billing foundations,
  copyright takedown flow, license guard, and accessibility labels/touch
  targets/announcements.

### Authenticated web QA (2026-12-13)
- `npm run smoke:web`: 5/5 public routes pass; legal pages are now public.
- Two QA accounts created in the production project; a DM with a sent message,
  one channel post and one story were created through PostgREST.
- Authenticated screenshots captured at 390, 820 and 1280 px:
  `build-output/true-mobile-chats.png`, `true-mobile-chat.png`,
  `true-mobile-channel.png`, `web-chats-tablet.png`,
  `web-chats-desktop.png`, `web-stories-mobile.png`.
- Verified message delivery between QA users, story feed/block filtering and
  the story owner's own-feed block exemption. Test accounts and tokens are in
  `%TEMP%\kilo\qa-accounts.json` (local only).

### Android QA build (2026-12-13)
- `build-output/messenger-release.apk`, version 1.1.1 (versionCode 3), ABIs
  `arm64-v8a` + `x86_64`, 107,516,886 bytes, SHA-256
  `A0CAE19AAC840973C9E75DC6753925DB56291A494C989956CAD8359E09F0EF47`,
  signed with a local QA release key (not a Play key).
- Fixed release configuration: media-projection foreground-service permission,
  `ic_notification` drawable for react-native-webrtc, `allowBackup=false`,
  blocked `SYSTEM_ALERT_WINDOW`, corrected EAS project ID, ASCII staging root.
- R8 minification/resource shrinking enabled through `expo-build-properties`;
  keep rules cover WebRTC, LiveKit, Reanimated and the media-projection icon.
- `apksigner` verifies v2 with `CN=Messenger QA`; manifest has no
  `SYSTEM_ALERT_WINDOW`, `FOREGROUND_SERVICE_MEDIA_PROJECTION` is present.
- Push is still not testable: `google-services.json`/FCM credentials are
  absent. Play requires an AAB and a production signing key.
- No Android device or emulator was available (`adb devices` was empty), so
  installation, calls, screen share and push were not run on Android.

### Deep-link / route audit fixes (2026-12-13)
- Password recovery now exchanges the PKCE `code` or sets the recovery
  session from hash tokens before enabling the form.
- Public `legal`, `channel/join`, `workspace/join` and `user/<name>` routes are
  reachable without a session; workspace/channel invite state is preserved.
- `netlify.toml` rewrites dynamic Expo export paths (`/chat/*`,
  `/channel/join/*`, `/workspace/join/*`, `/user/*`, `/call/*`, `/join/*`) to
  their `[param].html` files.
- Workflow push notifications route to Projects; unknown notification types
  route to Notifications; the cold-start response is cleared after handling.
- QR profile links use `Linking.createURL` so they work on web and native.

### Billing audit fixes (2026-12-13)
- Checkout reuses the stored Stripe customer and refuses to create a second
  subscription for a workspace that already has a live one; the client is sent
  to the Billing Portal instead.
- `get_workspace_billing` now displays the same effective plan as
  `get_workspace_plan_limit`: past_due/unpaid/paused shows Free limits, while the
  portal remains reachable.
- The mock standalone Premium screen was removed and redirects to workspace
  billing; per-seat copy was corrected to per-workspace.
- The webhook derives the plan from the configured price first, matches async
  failures to the stored subscription, handles `checkout.session.expired`, and
  the durable `verify_jwt = false` setting is in `supabase/config.toml`.
- `workspace_subscriptions` provider IDs are admin-only; `billing-checkout`,
  `billing-portal` and `billing-webhook` were redeployed.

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
  media (fixes Android `content://`/`file://` failures) and enforces a 10 MB cap,
  matching the server bucket limit.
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
- Node test suite (`tests/`) + `scripts/run-tests.mjs`; `npm test` /
  `npm run verify` — 18 tests passing.
- GitHub Actions workflow `.github/workflows/ci.yml` (typecheck + tests + license
  check).
- `scripts/verify-supabase-chat-schema.ps1` now checks the new preference columns
  and that `voice_rooms.access_code` and private profile fields are not readable
  by the anon key.
- Idempotent hardening migration
  `supabase/migrations/202612080001_production_hardening.sql`.

## 4. Server steps

1. **Migrations applied**: `202612080001_production_hardening.sql` on
   2026-12-09; `202612120006_security_review_fixes.sql`,
   `202612120007_story_policy_fix.sql`,
   `202612120008_chat_workspace_binding.sql`,
   `202612120009_storage_bucket_limits.sql` and
   `202612120010_billing_effective_plan.sql` on 2026-12-13. Verified with the
   read-only schema check.
2. **Deploy the changed Edge Functions**:
   `auto-delete-inactive`, `ai-chat`, `jira-webhook`, `livekit-token` (and the
   `billing-*` functions once Stripe credentials exist).
3. **Configure `CRON_SECRET`** before invoking auto-delete; the function now
   returns 503 when the secret is missing.
4. **Apply the client build** and run device QA (two accounts, Android + web).

## 5. Remaining roadmap

### Phase 0 — release gate (blocking)
- Android/web two-account smoke: text, image, voice, file, GIF, forward,
  offline queue, reconnect, read badges, pin/archive, mute.
- Push delivery with FCM/APNs credentials on a physical device.
- Two-device LiveKit call and voice room (including private-room code path).
- Build a signed release APK/AAB and record the version.

### Phase 1 — product completion (highest user value)
- Bots runtime: command dispatch, replies and callback queries (BotFather only
  writes rows; nothing executes them).
- Photo editor / multi-photo albums and video thumbnails.
- Story audience controls are limited to shared-chat + block filtering; add
  explicit lists/close-friends if product needs them.

### Phase 2 — hardening and scale
- `chat-media` privacy: resolved 2026-12-10 (private bucket, membership-scoped
  access, signed URLs in all render paths).
- Per-user/IP rate limits for `ai-chat`, `send-notification`, `livekit-token`;
  restrict CORS to known origins.
- Multi-device E2EE: key backup exists, but there is no trusted-device sync or
  full Signal-style key verification/recovery.
- E2EE media is not encrypted: attachments remain server-side objects in the
  private bucket. Either encrypt before upload or state the limit in product
  copy.
- Story images can point at any HTTPS host; add a proxy/allowlist or upload them
  into our storage to stop third-party hosts learning viewer IP/referrer.
- Group read-receipt and unread-counter semantics.

### Phase 3 — cleanup
- Figma inspector and Vault are still placeholders: either wire real data or
  remove the screens.
- Split `useChatStore` into message/outbox/realtime modules; add integration
  tests against a local Supabase instance.

## 6. Commands

```bash
npm run typecheck     # TypeScript
npm test              # pure unit tests (no device/Supabase required)
npm run verify        # typecheck + tests
npm run export:web    # web bundle check
npm run license:check # dependency license guard
npm run android:apk   # local release APK
```

Production schema check:
`powershell -ExecutionPolicy Bypass -File scripts/verify-supabase-chat-schema.ps1`

Applied SQL: `supabase/migrations/202612080001_production_hardening.sql` and
`202612120006`–`202612120013` (already applied).

Deploy functions (with Supabase CLI linked):
```bash
supabase functions deploy auto-delete-inactive --no-verify-jwt
supabase functions deploy ai-chat
supabase functions deploy jira-webhook --no-verify-jwt
supabase functions deploy livekit-token
```

## 7. Residual risks not fixable in this workspace

- **Compliance:** see `COMPLIANCE.md`. Legal documents are still templates, the
  legal entity and counsel review are missing, and `LEGAL_DOCS_READY = false`
  keeps production registration blocked. Data-residency, DPA and moderation
  work is required before launch.
- **Stripe:** checkout/webhook/portal code exists, but the keys and webhook
  endpoint are not configured; paid plans must stay disabled until a test-mode
  purchase, webhook and portal are verified.
- **Workspace binding:** only new channels/groups bind to a workspace. Old chats
  have `workspace_id = NULL` and count against the uploader's 5 GB personal
  cap; bind them with `set_chat_workspace()` when an admin is available.
- **Story image hosts:** the Stories check accepts any HTTPS URL (≤2048), so a
  remote image can leak viewer IP/referrer to an arbitrary third party. No
  allowlist or media proxy exists yet.
- **E2EE scope:** text in personal secret chats and encrypted groups is
  end-to-end encrypted; attachments and other media are private-bucket
  server-side objects and are not E2EE.
- **No device QA or release build:** push delivery, calls, media and offline
  behavior have not been verified on physical devices in this environment.
- **Moderation and CSAM:** only a manual `user_reports` queue exists; staffing,
  SLA, appeals, evidence retention, law-enforcement path and CSAM escalation
  are still open. Data residency (Supabase `ap-southeast-1`) is undecided.
- The hardening migrations are applied and a project-scoped PAT is stored
  locally for the Supabase MCP server (not in git/config). No service-role
  credential is available; server-side work still goes through SQL migrations.
- MFA is enforced by the app shell; PostgREST/Realtime policies do not check
  `auth.jwt()->>'aal'`. A stolen AAL1 access token can still call the API
  directly. Add AAL checks to sensitive RPC/edge-function paths (and consider
  restrictive RLS for accounts with verified factors) before treating 2FA as a
  server-side security boundary.
- Media access mappings exist for attachments; run the media audit when adding
  new upload paths so every object is registered to a chat.
- `npm audit --omit=dev` (2026-12-13) reports 29 advisories (13 moderate,
  14 high, 2 critical), almost all transitive Expo/CLI/build-tool packages. No
  `npm audit fix --force` was applied because it would jump outside the pinned
  Expo 57 / RN 0.86 matrix; schedule an Expo SDK upgrade and re-audit instead.
- Migration history in production is incomplete (older files were applied
  manually); do not run `supabase db push` blindly.
