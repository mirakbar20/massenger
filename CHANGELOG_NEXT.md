## 2026-12-12 — stories, key backup, scheduled posts

- Added 24h Stories/Status with author feed, viewer progress, view markers/counts and profile entry.
- Added encrypted E2EE private-key backup/restore (PBKDF2 200k + AES-GCM), owner-only RLS, passphrase never leaves the device.
- Added admin scheduled text posts for channels with pg_cron publishing every minute.
## 2026-12-12 — storage metering and quota

- New chat uploads are registered with the active workspace and object size; check_storage_quota blocks uploads above the plan's storage limit.
- Billing screen shows a storage meter; egister_chat_media enforces the quota again atomically.
- Legacy media rows without workspace/size remain readable and are not metered.
## 2026-12-12 — comment counts, realtime and private channels

- Channel comments now paginate 50 newest-first, show real counts, and update live via filtered Realtime; chat posts show Комментарии (N).
- Channels gain private (unlisted) mode: hidden from discovery, joinable by UUID invite link, toggle in settings, create-modal switch, and /channel/join/{id} screen.
## 2026-12-12 — active workspace invite management

- Workspace admins can list active invites, see role/uses/expiry, copy links, and revoke them; expired/exhausted invites are visibly marked.
## 2026-12-11 — channel comment rate limit

- Added 30/minute and 500/day server-side limits for channel comments.
## 2026-12-11 — security review fixes

- Closed review findings: groupInvites consent on direct participant inserts, channel admin deletion guard, fabricated report statuses, call membership/privacy, DM settings guards, invite use counting, privacy write rollback.
- Stripe webhook now requires captured payment for paid plans, handles async payment failures, dedupes event IDs and ignores stale events; plan limits fall back to Free unless subscription is active/trialing.
## 2026-12-11 — channel comments and privacy follow-up

- Channel posts now have a comment thread: members can read/write, authors/admins can delete; real RLS-scoped channel_comments table and screen.
- Removed the legacy 4-arg create_group_chat RPC that bypassed groupInvites/privacy; revoked direct execution of user_allows_privacy.
## 2026-12-11 — trusted devices and workspace analytics

- Encryption modal now shows the current device, a local trusted-device list, and a stronger key-change warning; QR/mark-verified updates trust.
- Added /workspace/analytics: admin-only members/projects/tasks/open-reports/plan usage/creation date with real count queries.
## 2026-12-11 — multi-chat forward, inbox, channel analytics

- Forward modal now supports selecting multiple target chats with progress and a combined failure/queue summary.
- Added /notifications inbox: unread chats, tasks due today/overdue, and an AI-usage warning at 80% of the plan limit; linked from the sidebar.
- Channel settings show an admin-only analytics panel: subscribers, total/last-7-days posts, last post date and creation date.
## 2026-12-11 — push deep links

- Push taps now ensure the chat exists, open it with messageId, and handle cold-start notification responses; duplicate taps are ignored.
## 2026-12-11 — channel management, moderation queue, billing portal

- Channels: update name/username/description/avatar, remove subscribers, leave/delete channel via RPCs; settings screen and header link.
- Workspace moderation: reports carry workspace_id; admins get a real queue with status updates (update_report_status).
- Billing: illing-portal deployed and “Управлять подпиской” opens Stripe Billing Portal for paid plans.
- Privacy enforcement: who can message / add to groups / call is stored and enforced server-side for DMs, group creation and calls.
## 2026-12-11 — privacy enforcement and billing portal

- Privacy settings now include who can message, add to groups, and call; server enforcement checks contacts and blocks DM/group/call creation accordingly.
- Added illing-portal Edge Function and “Управлять подпиской” for paid workspaces; Stripe Billing Portal handles cancellation/downgrade via existing webhooks.
## 2026-12-11 — channels MVP, Stripe checkout, QR scanner

- Channels MVP: public discovery via list_public_channels, create channel, idempotent join, admin-only posting, channel-aware chat header/composer and sidebar entry.
- Billing: illing-checkout + illing-webhook Edge Functions with Stripe Checkout/hmac verification and illing_checkout_sessions; client opens checkout or reports provider-not-configured honestly.
- QR scanner: camera scanner compares the safety number and marks the chat verified on match; unsupported web/permission states handled.
- Workspace invites opened while signed out are stored and applied after login; Settings → Privacy → “Мои жалобы” shows report statuses.
## 2026-12-11 — my reports screen

- Added Settings → Privacy → “Мои жалобы”: the user's reports with reason, status, comment, date and target type.
## 2026-12-11 — workspace invites before login

- Opening a workspace invite while signed out now stores the token, sends the user to login, and applies the invite automatically after the session starts.
## 2026-12-11 — QR for safety number

- Encryption verification modal can render the safety number as a QR code for in-person comparison (scanner UI still pending).
## 2026-12-11 — broader data export

- GDPR export now also includes workspace memberships, the user's reports, and registered sessions in addition to profile/chats/messages/consent.
## 2026-12-11 — batch: multi-select, mute icon, voice counts

- Multi-select message mode: choose several messages, forward them in one pass, or delete (own for everyone, others locally). Selection toolbar, selected bubble outline, swipe disabled while selecting.
- Chat list shows a mute icon and keeps muted chats visually calmer.
- Voice rooms now track real participants through oice_room_participants; the directory counter updates on join/leave and polling.
# Changelog — next verified release

This file intentionally starts empty. Add an item only after the user flow, migration and release build have been checked.

## 2026-12-11 — message context for search hits

- Added `get_message_context()` and a client merge path: opening a search hit now loads 20 messages around it, so even old results can be scrolled to instead of failing silently.
- Context messages are merged/deduplicated into the loaded chat history.

## 2026-12-11 — server-side message search

- Added `messages.search_vector`, a GIN index, and `search_messages()` scoped to the caller’s chats (encrypted and deleted messages excluded).
- Global search now returns message hits with chat name/snippet; tapping opens the chat and scrolls to the message when it is loaded.

## 2026-12-11 — encryption key verification

- Added a per-chat/group safety number (SHA-256 of sorted participant keys, 30 digits) with a local verified/unverified/changed state.
- Encrypted chats show a shield action; the modal explains comparison, detects key changes, and lets the user mark the code verified.
- Added unit tests for deterministic formatting and key-change detection.

## 2026-12-11 — secret group creation

- Create Group now has a “Секретная группа (E2EE)” toggle; the creator becomes admin and the chat is marked encrypted before opening.
- Group sends use the existing key distribution/rotation path; the header shows the lock state.

## 2026-12-11 — group key rotation

- Group key rotation now triggers when the participant set changes (detected by local membership metadata) and immediately after a member is kicked.
- Local key history (up to 5 keys) keeps pre-rotation messages readable; old keys are never stored on the server.
- New members receive the wrapped key after the next rotation/send; missing keys still fail closed.

## 2026-12-11 — multi-image selection and camera

- Photo picker now supports up to 10 images at once and sends each as an attachment.
- Added an in-app “Камера” option with camera permission handling.

## 2026-12-11 — group E2EE key distribution

- Encrypted group chats now generate a symmetric key, wrap it for every participant with their public key, and store it through a membership-checked RPC.
- Recipients unwrap the key on demand (including on a new device) and cache it locally; missing participant keys fail closed instead of storing plaintext.
- Key rotation on membership changes is still a follow-up.

## 2026-12-10 — widget plan limit

- Team Hub reads the workspace plan and blocks enabling more widgets than the plan allows; the settings sheet shows visible/limit and the current plan.

## 2026-12-10 — integration plan limit

- Integrations screen reads workspace billing and blocks new connections above the plan’s integration limit; the counter shows “connected / plan limit”.

## 2026-12-10 — plan enforcement

- AI requests now consume `usage_counters.ai_actions` through `consume_usage()`; the edge function rejects requests over the workspace limit and verifies membership.
- Workspace invites now enforce the plan member limit in `create_workspace_invite` and `join_workspace_by_invite`.
- Client sends the active workspace id with AI calls and initializes the workspace on login.

## 2026-12-10 — secure integration credentials

- Integration tokens/secrets now live in SecureStore, not AsyncStorage; only non-sensitive config is persisted, and credentials are hydrated on app start.
- Disconnect removes the stored secrets; status persists so connected integrations survive restarts.

## 2026-12-10 — integration health checks

- Connected integrations now have a “Проверить” action: GitHub, Jira, Linear, Google Drive, Figma and webhooks are probed with their real APIs; status shows healthy/error and the last error text.
- Integration cards surface real failure reasons (expired token, wrong repo, HTTP status) instead of a static “connected” label.

## 2026-12-10 — billing foundation

- Added `plans`, `workspace_subscriptions`, `usage_counters`, a default Free subscription trigger, and `get_workspace_billing()`.
- Added a workspace “Тариф и лимиты” screen with current plan, AI usage meter, plan comparison and an honest “payments pending provider” state.
- Seeded Free/Pro/Business limits (integrations, widgets, AI actions, storage, members); no fake checkout.

## 2026-12-10 — workspace settings

- Added a workspace settings screen: rename, member list with roles, promote/demote, remove member, create/copy invite, leave workspace, delete workspace (owner).
- Added an owner guard trigger so ownership cannot be silently changed or removed; workspace cascade deletion still works.

## 2026-12-10 — workspaces, roles and invites

- Added `workspaces`, `workspace_members` (owner/admin/member/guest), `workspace_invites`, and `projects.workspace_id` with RLS.
- Added `create_workspace`, `create_workspace_invite`, and `join_workspace_by_invite` RPCs; projects/tasks are visible to workspace members.
- Projects screen now has a workspace switcher/creator, scopes projects to the active workspace, and copies a real invite link.
- Added `/workspace/join/[token]` screen to accept invites while signed in.

## 2026-12-10 — Team Hub widget settings

- Added per-user Team Hub widget visibility (Plan, Calendar, Members, Connect, AI Toolkit) with an options sheet, server persistence in `team_hub_preferences`, and an offline AsyncStorage cache.

## 2026-12-10 — Team Hub GitHub feeds

- Added a Feeds tab to Team Hub: connects to the existing GitHub integration and shows recent PRs/issues with state, author, date and open-in-GitHub, plus refresh and connect states.

## 2026-12-10 — Team Hub calendar

- Tasks gained an optional due date (quick options: today/tomorrow/7 days/none); the Team Hub “Календарь” section lists upcoming chat tasks sorted by date.

## 2026-12-10 — Team Hub Files

- The Files tab now lists real documents shared in the chat (name, size, date) with signed URLs and tap-to-open/download; loading and true empty states replace the static placeholder.

## 2026-12-10 — Team Hub Plan widget

- Tasks now carry `chat_id`; the Team Hub “План” widget loads the chat’s real tasks from Supabase and refreshes on realtime changes.
- Task creation from a message links the task to both the project board and the chat.

## 2026-12-10 — report a message

- Added a message-level report flow: reason picker, optional comment, and insertion into `user_reports` with `message_id`, `chat_id`, and reported sender.
- Available from the message action menu for messages from other users; respects the existing report rate limit.

## 2026-12-10 — task from message

- Added “Создать задачу” to the message action menu: choose a project and column, edit the title, and insert a row into `tasks`.
- Posts a linked `task` card into the chat (title, status, short ticket, source message id), so the conversation and the project board stay in sync.

## 2026-12-10 — typing indicators and read receipts

- Wired `useChatRealtime` into the chat screen: per-chat presence, throttled “печатает…” broadcasts, and read-receipt cursor application (`markOwnMessagesRead`).
- Chat header shows “печатает…” in real time; the composer reports typing on text changes.

## 2026-12-10 — private chat media

- Made the `chat-media` bucket private and added `chat_media_access` mappings scoped to chat membership; objects are readable only by members of a chat that references them.
- Added `register_chat_media()` and `can_read_chat_media()` RPCs with backfill for existing attachments.
- Added a signed-URL resolver with per-path caching, batch signing for galleries/profile grids, and wired it into images, stickers, video notes, voice messages, files, shared-media gallery and profile media.
- Uploads and forwards now register access for the target chat before the message is inserted.
- Verified: public object URL returns HTTP 400; typecheck, 13 tests and web export pass.

## 2026-12-09 — compliance and safety baseline

- Added Terms/Privacy screens, a consent checkbox with age confirmation, and a
  versioned consent record in Supabase user metadata. Production registration is
  blocked while `LEGAL_DOCS_READY` is false and placeholders remain.
- Added `user_reports` with a cross-platform “Пожаловаться” reason picker in the
  profile sheet and manual review data in Supabase.
- Added message/report rate limits (60/min, 1,000/day; reports 20/day).
- Phone/birthday are no longer readable by other authenticated users; the owner
  reads them through `get_my_private_profile()`.
- Account deletion now removes the user's objects from `chat-media`, `avatars`,
  and `covers` before deleting the auth user.
- OAuth consent is bound to the current attempt (15-minute window) and cleared
  on cancel/error so it cannot attach to a different account.
- Added `COMPLIANCE.md` with jurisdiction blockers, media-privacy and moderation
  gaps, and launch gates.
- Data export now includes the consent record.

## 2026-12-09 — review warnings closed

- Chat loading fallback now retries when any of `is_muted`, `is_pinned`, or `is_archived` is missing, instead of failing the whole inbox.
- Forwarding preserves `poll`, `link`, `task`, `meeting`, and `code` types and metadata instead of flattening them to text.
- Failed chrono capsules unlock and become retryable; a synchronous guard prevents double-tap duplicates, and temp ids are never persisted on unlock.
- Voice-room polling runs only while the tab is focused and the app is active, and silent refreshes no longer replace the list with a spinner.
- Encrypted history resolves the private key, group key, DM counterpart, and sender public keys once per page (no N+1 SecureStore/DB calls).
- Added Saved Messages: the “Избранное” cell calls the existing `create_saved_messages` RPC, opens a self-only chat, and hides calls/profile actions there.
- Removed the legacy `participants_insert` policy in production; only chat admins can insert participants directly.

## 2026-12-08 — production-readiness pass (source-verified, device QA pending)

- Archive and pin are now persisted per participant (`chat_participants.is_archived/is_pinned`) with an archive chip and a long-press menu (pin, mute, archive, delete).
- Forwarding text and attachments goes through the optimistic/offline outbox instead of a direct insert; forwarded messages render a marker; uploadable attachments are restricted to this project's chat-media URLs.
- Chrono (“capsule”) messages use the same outbox and keep a retry payload on failure.
- Own encrypted messages decrypt with the recipient's public key; group encrypted chats use the group key and never store plaintext key material.
- OAuth sessions are forced through the TOTP challenge when the account has a verified factor.
- Avatar/cover uploads use the native-safe reader (fixes Android content:// URIs) with a 50 MB cap; chat media uses the same cap.
- Supabase session storage is chunked across SecureStore values (Android ~2 KB limit).
- Voice-room access codes are no longer selected by the client; `livekit-token` enforces the code server-side and separates `call-…` / `room-…` namespaces.
- `auto-delete-inactive` fails closed without `CRON_SECRET`, requires POST, uses a constant-time comparison and returns no deleted-user PII; `ai-chat` moved the provider key out of the URL; `jira-webhook` rejects query-string secrets; `send-notification` honors per-chat mute for message pushes.
- Applied `supabase/migrations/202612080001_production_hardening.sql` (2026-12-09). It closes the chat_participants self-join/retarget escalation and removes the legacy `participants_insert` policy, so only chat admins can insert participants directly.
- Added `npm test` (13 pure unit tests), `npm run verify`, and a GitHub Actions CI workflow.
- `npm run typecheck` and `npm test` pass.

## Unreleased

- Sprint 0 audit completed and stored in `AUDIT_CURRENT_STATE.md`.
- First P0 implementation completed in source: one durable outbox for text and media with idempotent server reconciliation.
- Text, image, sticker, GIF, file and voice sends now share the same optimistic, queued and retryable flow.
- Added a schema/storage repair migration: `supabase/migrations/202609200003_chat_media_schema_repair.sql`.
- GIF sending now supports direct CDN URLs with a built-in fallback when the configured Giphy key is missing or invalid; the emoji picker is a scrollable grid.
- Media errors now explain missing Storage buckets, RLS/authorization failures and incompatible message schemas instead of showing only a generic failure.
- Sprint 2 started: video-note recording UI (front/back camera, 60-second limit, cancel flow), queued upload and circular playback were added; device verification is still pending.
- Added `expo-video` and camera/microphone permission descriptions for video messages.
- Sprint 3 started: the chat list now has a glass header, clearer hierarchy, pill filters, action buttons and rounded unread-aware chat cards.
- Sprint 3 UI slice continued: the composer now exposes offline queue status, attachment/input controls share the glass styling, and message bubbles/reactions use the same rounded visual language.
- Sprint 3 chat polish: loading skeletons, retry/error state and a useful empty state were added to the chat list.
- Sprint 3 chat polish: the conversation header now shows encryption/participant/online context, search and pinned-message bars use glass cards, and empty/search-result states are explicit.
- Sprint 3 validation: npm run typecheck, Expo config validation and targeted git diff check pass; device QA remains pending.
- Media compatibility: legacy messages.text deployments now retain media type, URL and metadata in a reversible envelope, and realtime/fetch normalization restores the correct renderer.
- Failed media messages now keep a local retry payload and show the real Supabase/storage reason with a visible «Повторить» action instead of only «Не отправлено».
- Offline queue now marks send_media items as failed after the retry limit instead of leaving voice/photo/GIF/file/video messages stuck on «Отправка…».
- Removed a redundant offline-state branch in the chat-list error UI; typecheck remains clean.
- Web export completed successfully after increasing the Node heap; 50 static routes were generated. Android device/release QA remains pending.
- Remote read-only health check: messages canonical columns are available, but Supabase returns HTTP 400 for chat-media; the repair migration still needs to be applied for actual uploads.
- `npm run typecheck` passes.
- Android arm64 release APK built successfully at `build-output/messenger-release.apk`; this constrained local build skipped the hanging `lintVitalAnalyzeRelease` task and still ran the release packaging pipeline.
- Push readiness: `expo-notifications` config plugin connected, EAS project id read from `app.json`, `send-notification` hardened (JWT/sender/chat checks, no client `system` type, Expo error handling). Real delivery still requires FCM/APNs credentials and devices; see `PUSH_SETUP.md`.
- Release readiness: EAS profiles `preview` (APK), `production` (AAB), `production-apk` (APK), remote version source, and `RELEASE_CHECKLIST.md` added.
- Preview APK `e8267e44-8908-4b12-98bc-2be601b7ed4b` built successfully (`1.1.0`, versionCode `2`) from commit `5c548d9`; rebuild from `HEAD` for the final release.
- Jira/Linear webhooks now verify standard HMAC signatures (`X-Hub-Signature`, `Linear-Signature`), support classic Jira `?secret=`, and tasks screen refreshes from Realtime broadcasts. See `INTEGRATIONS_SETUP.md`.
- Two-device call QA checklist added in `CALL_QA.md`; native screen share and push-call verification remain blocked by devices/credentials.

## Required before calling P0 closed

- Apply `supabase/migrations/202609200003_chat_media_schema_repair.sql` to the remote project. It is idempotent and includes the required message columns, idempotency index, `chat-media` bucket and policies.
- Verify the `chat-media` Storage bucket exists and its policies allow the intended authenticated chat-media flow.
- Run device QA for text, image, file, GIF and voice sends on online/offline/retry paths.
