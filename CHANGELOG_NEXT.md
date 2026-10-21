# Changelog — next verified release

This file intentionally starts empty. Add an item only after the user flow, migration and release build have been checked.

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
