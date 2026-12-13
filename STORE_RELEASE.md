# App Store / Play Store Release Readiness

> Operational checklist, not legal advice. Confirm every item with counsel and
> the store's current policies before submission.

## 1. Required public URLs

- Privacy Policy: hosted `/legal/privacy` page or a public web URL.
- Terms of Service: hosted `/legal/terms` page or a public web URL.
- Copyright/IP complaints: `/legal/copyright` plus a monitored email/agent.
- Support/contact: a working email and response expectation.
- Account deletion: in-app path exists (Settings → Privacy → Delete account);
  the store listing must also link to the deletion instructions.

## 2. Store privacy labels / Data safety

Declare at minimum:

- Account data: email, username, name, avatar, optional phone/birthday.
- Messages and media: user content stored on servers; E2EE applies only where
  explicitly stated (personal secret text chats, not all media/groups).
- Contacts/blocks/reports: user-created records.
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

The app uses TLS, E2EE text in secret chats and encrypted key backups. Stores ask
whether the app uses encryption and whether it is exempt. Prepare the US EAR /
export-classification answer with counsel; do not claim “no encryption”.

## 5. UGC and safety

- Reporting exists for users and messages; copyright reason exists.
- Blocking exists.
- Workspace/global moderation queue exists for reports.
- Publish a moderation/repeat-infringer process and an appeal contact.
- Define CSAM/illegal-content escalation and law-enforcement request handling.
- Age gate is self-declaration (13+); strengthen if the target market requires it.

## 6. Purchases

- Stripe Checkout/Billing Portal are implemented; keys and webhook endpoint must
  be configured and tested in Stripe test mode.
- Digital goods/subscriptions may require Apple/Google in-app purchase depending
  on platform and region; confirm with counsel before enabling paid plans in the
  mobile builds.
- Do not ship a “request plan” button that implies payment is active before the
  provider is configured.

## 7. Copyright and branding

- LICENSE is proprietary; replace the owner placeholder with the legal entity.
- THIRD_PARTY_NOTICES.md and assets/fonts/OFL.txt must be included in releases.
- GIPHY “Powered by GIPHY” attribution must remain visible.
- NOTICE.md trademark disclaimer must stay; do not use competitor logos/assets
  or imply affiliation.
- Rerun `npm run license:check` and a full license audit before each release.
- Consider making the source repository private if the code is proprietary.

## 8. Screenshots and listing copy

- Use the app's own UI and assets only.
- Do not use Telegram/WhatsApp/Signal screenshots, logos, or copied marketing copy.
- Describe features that actually ship; do not claim full E2EE, “unlimited”, or
  “anonymous” unless verified.
- Include the age rating and content descriptors appropriate to UGC.

## 9. Pre-submission gate

- [ ] Legal entity, DPA/region, privacy/terms/copyright reviewed by counsel.
- [ ] `LEGAL_DOCS_READY` enabled and placeholders replaced.
- [ ] Release build signed; typecheck/tests/web export pass.
- [ ] Stripe test purchase, webhook and portal verified (if paid plans enabled).
- [ ] Report/block/appeal flow tested on a device.
- [ ] Account deletion tested with a real test account.
- [ ] Push, calls, media, offline queue and E2EE flows tested on devices.
- [ ] No secrets, test keys, or competitor assets in the build.
