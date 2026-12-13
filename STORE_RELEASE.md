# App Store / Play Store Release Readiness

> Operational checklist, not legal advice. Confirm every item with counsel and
> the store's current policies before submission. Last updated 2026-12-13.

## 1. Required public URLs

- Privacy Policy: hosted `/legal/privacy` page or a public web URL.
- Terms of Service: hosted `/legal/terms` page or a public web URL.
- Copyright/IP complaints: `/legal/copyright` exists with an in-app complaint,
  counter-notice and repeat-infringer policy, but the operator email/agent is
  still a placeholder and must be monitored.
- Support/contact: a working email and response expectation.
- Account deletion: in-app path exists (Settings → Privacy → Delete account);
  the store listing must also link to the deletion instructions.

## 2. Store privacy labels / Data safety

Declare at minimum:

- Account data: email, username, name, avatar, optional phone/birthday.
- Messages and media: user content stored on servers, including Stories (24h),
  channel posts/comments, scheduled posts and workspace data.
- E2EE applies only where explicitly stated: text in personal secret chats and
  encrypted groups. Attachments and other media are stored as server-side
  objects and are not E2EE.
- Encrypted key-backup ciphertext (the passphrase never leaves the device).
- Contacts/blocks/reports and workspace membership/roles.
- Device/push identifiers and session metadata.
- Diagnostics/security logs.
- Purchases/subscription status when Stripe is enabled.
- No advertising, no sale of personal data, no third-party tracking SDKs in the
  current build. Update the labels immediately if analytics/ads are added.

## 3. Permissions and manifests

- Camera/microphone: used only for calls, voice notes, video notes, QR scanner,
  and photo capture; include clear purpose strings.
- Photos/media: requested when the user attaches or creates a story.
- Notifications: requested contextually; users can disable per OS.
- Confirm iOS `NSPrivacyAccessedAPITypes` / Android manifest declarations match
  the current Expo config and dependencies.

## 4. Encryption / export compliance

The app uses TLS, E2EE text in secret chats and encrypted key backups
(PBKDF2-SHA256 600k + AES-256-GCM). Stores ask whether the app uses encryption
and whether it is exempt. Prepare the US EAR / export-classification answer with
counsel; do not claim “no encryption”. Do not claim that media is end-to-end
encrypted.

## 5. UGC and safety

- Reporting exists for users and messages; the copyright reason and
  `/legal/copyright` flow exist.
- Blocking exists.
- A workspace-scoped moderation queue exists for reports.
- Publish a moderation/repeat-infringer process and an appeal contact; the
  template exists in the copyright page, but staffing and a designated agent are
  still required.
- Define CSAM/illegal-content escalation and law-enforcement request handling.
- Age gate is self-declaration (13+); strengthen if the target market requires it.

## 6. Purchases

- Stripe Checkout/Billing Portal are implemented; keys and the webhook endpoint
  are not configured yet and must be set and tested in Stripe test mode.
- Digital goods/subscriptions may require Apple/Google in-app purchase depending
  on platform and region; confirm with counsel before enabling paid plans in the
  mobile builds.
- Do not ship a “request plan” button that implies payment is active before the
  provider is configured.

## 7. Copyright and branding

- LICENSE is proprietary; the copyright holder is still a placeholder that must
  be replaced with the legal entity.
- THIRD_PARTY_NOTICES.md and assets/fonts/OFL.txt must be included in releases.
- GIPHY “Powered by GIPHY” attribution must remain visible.
- NOTICE.md trademark disclaimer must stay; do not use competitor logos/assets
  or imply affiliation.
- `npm run license:check` passes now; rerun it and a full license audit before
  each release.
- Consider making the source repository private if the code is proprietary.

## 8. Screenshots and listing copy

- Use the app's own UI and assets only.
- Do not use Telegram/WhatsApp/Signal screenshots, logos, or copied marketing copy.
- Describe features that actually ship: Stories, channels (comments, scheduled
  posts, private channels), workspaces/RBAC and encrypted key backup are now
  implemented; bots runtime, communities and Figma/Vault are not.
- Do not claim full E2EE, encrypted media, “unlimited”, or “anonymous” unless
  verified.
- Include the age rating and content descriptors appropriate to UGC.

## 9. Pre-submission gate

- [x] Typecheck, 18/18 unit tests, web export, `license:check` and the
  production schema check pass (2026-12-13).
- [ ] Legal entity, DPA/region, privacy/terms/copyright reviewed by counsel.
- [ ] `LEGAL_DOCS_READY` enabled and operator placeholders replaced.
- [ ] Release build signed; no physical-device QA has been run yet.
- [ ] Stripe test purchase, webhook and portal verified (keys/webhook not
  configured).
- [ ] Report/block/appeal flow tested on a device.
- [ ] Account deletion tested with a real test account.
- [ ] Push, calls, media, offline queue, Stories, channels and E2EE text flows
  tested on devices.
- [ ] Moderation/CSAM escalation, designated copyright agent and data-residency
  decisions documented.
- [ ] No secrets, test keys, or competitor assets in the build.
