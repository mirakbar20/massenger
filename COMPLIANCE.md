# Compliance & Launch Readiness

> This is an engineering checklist, not legal advice. Messenger, UGC, minors,
> encryption and data-localization rules differ by country. Have a qualified
> lawyer review the final documents and operating model before launch.

## 1. What is implemented now (2026-12-09)

- Consent gate at registration: age confirmation + Terms/Privacy; consent
  version/timestamp stored in Supabase user metadata (`legal_consent`).
- Legal screens: `/legal`, `/legal/terms`, `/legal/privacy`.
- Contact-field privacy: `profiles.phone` and `profiles.birthday` are no longer
  readable by other authenticated users; the owner reads them through
  `get_my_private_profile()`.
- Data export (profile, chats, messages, consent, workspace memberships, reports, sessions) and in-app account deletion.
- Blocking plus user reports (`user_reports`, reasons: spam/harassment/illegal)
  with a manual review queue in Supabase.
- Server-side rate limits: messages 60/minute and 1,000/day; reports 20/day; channel comments 30/minute and 500/day.
- Storage is metered server-side per object; the workspace is derived from the chat, not trusted from the client. A per-user 5 GB safety cap applies to chats not bound to a workspace.
- Privacy enforcement: who can message, add to groups, or call is stored and checked server-side.
- Public/private channels with admin-only posting, comments, scheduled posts, analytics and channel management.
- Stories (24h), workspace/project features, E2EE key backup and server-side Stripe billing foundations.
- Privacy Policy refreshed 2026-12-13 for Stories, channels, workspaces, billing, key backup, retention, GIPHY, AI and subprocessors; operator placeholders and counsel review remain mandatory.
- TLS transport, Supabase RLS, MFA support, session revocation, chunked
  SecureStore session persistence, audit-relevant triggers.
- Inactive-account deletion function (must be configured with `CRON_SECRET`).

## 2. Launch blockers (do not launch until resolved)

1. **Operator details and legal review.** Fill `constants/Legal.ts`, replace
   every `[PLACEHOLDER]`, and have counsel review the Terms/Privacy. Keep
   `LEGAL_DOCS_READY = false` until then; production registration is blocked by
   this flag.
2. **Data residency decision.** Production data is hosted on Supabase
   `ap-southeast-1` (Singapore). If you offer the service in Russia, 152-FZ
   localization generally requires primary personal-data storage in Russia.
   For EU/UK users, document the transfer mechanism (SCCs/IDTA, transfer impact
   assessment) and the Supabase DPA. Choose target markets before launch.
3. **Business entity and DPO/representative.** Name the data controller in the
   jurisdiction(s) of operation, appoint a DPO/representative if required, and
   publish a working privacy contact.
4. **Processor agreements.** Sign the Supabase DPA (and LiveKit/push provider
   DPAs), list subprocessors, and document international transfers.
5. **Media privacy.** Resolved 2026-12-10: the bucket is private and object reads
   are scoped to chat members. Keep every new upload path registered through
   `register_chat_media`.
6. **Moderation and CSAM/illegal-content process.** `user_reports` exists, but
   there is no staffing, SLA, appeals, evidence retention, law-enforcement
   request path, or CSAM escalation. App stores and the EU DSA expect a working
   notice-and-action process.
7. **E2EE claims.** Do not market the app as fully end-to-end encrypted. Text in
   personal “secret” chats can use E2EE, but group encryption is not implemented
   and media is stored as server-side objects. Update marketing and in-app
   wording accordingly.
8. **Age assurance.** The checkbox is a self-declaration. If minors are a real
   audience or local law requires stronger age assurance, implement it and a
   parental-consent flow.
9. **Privacy Policy review.** The 2026-12-13 text now covers Stories/view data, channel comments/scheduled posts, encrypted key-backup ciphertext, GIPHY/Stripe/AI/push subprocessors and the retention windows. Counsel must still verify it against the final operator, markets and signed DPAs.
10. **Breach and rights-request runbook.** Define who investigates, the 72-hour
   GDPR notification path, user notification templates, and the export/delete
   SLA.

## 3. Jurisdiction notes

### Russia (152-FZ)

- Primary storage of Russian citizens’ personal data is generally required in
  Russia; current Singapore hosting is a launch blocker for RU users.
- Provide a Russian-language privacy notice, lawful consent/contract bases,
  localization, and a process for Roskomnadzor/legal requests.
- UGC/illegal content, CSAM, terrorism and extremism require rapid removal and
  reporting procedures; keep evidence and audit logs.
- Consider labeling/age rules and advertising restrictions before adding ads.

### EU/EEA (GDPR + ePrivacy + DSA)

- Controller/processor mapping, DPA, SCCs/TIA, records of processing (ROPA),
  DPIA for messaging/large-scale personal data, and a DPO if required.
- Legal bases: contract for messaging, consent for optional features,
  legitimate interest/legal obligation for safety.
- Rights: access/export (implemented), rectification, erasure, restriction,
  portability, objection, consent withdrawal; respond within one month.
- Breach notification to the DPA within 72 hours where required.
- Age 16 by default for information-society consent (member states may lower to
  13); check your target countries.
- DSA: report/block mechanisms (basic reports implemented), moderation policy,
  transparency reporting, point of contact, and appeals for larger services.
- Cookies: only strictly necessary storage today; add a consent banner before
  adding analytics/ads.

### UK

- UK GDPR/Data Protection Act 2018 plus the Online Safety Act for user-to-user
  services (illegal content, children’s safety, reporting and redress).
- Appoint a UK representative if required and use the ICO transfer mechanisms.

### United States

- COPPA: do not knowingly collect data from children under 13 without parental
  consent; the current 13+ gate is a baseline, not COPPA verification.
- State privacy laws (CCPA/CPRA etc.) may apply at scale: notice, access,
  deletion, opt-out of sale/share (no sale currently), and non-discrimination.
- App-store rules: privacy policy URL, data-safety declarations, in-app account
  deletion, UGC reporting/blocking and terms.

## 4. Documents and records to prepare

- Terms of Service, Privacy Policy, Cookie/Local Storage Notice, Acceptable Use
  & Moderation Policy, Child Safety Policy, Law Enforcement Request Policy,
  Data Retention Schedule, Subprocessor List, DPA, ROPA, DPIA, Incident
  Response Plan, Transparency Report template.
- Consent records (versions/timestamps) and a re-consent flow when documents
  change materially.
- Vendor security reviews for Supabase, LiveKit, push providers, and any AI
  provider used by translation/summary features.

## 5. Engineering backlog tied to compliance

- Private `chat-media` bucket + signed URL resolver across messages, voice,
  video, files, and shared-media gallery.
- Report message/group/channel (not only user), report status/appeals, and an
  admin review surface.
- CSAM hash matching/blocking and trusted-flagger escalation.
- Data retention cleanup for stories, reports, audit logs and scheduled posts
  is implemented (see section 6). Still open: orphaned media cleanup and
  backup deletion verification.
- Consent re-acceptance when `LEGAL_DOCS_VERSION` changes.
- Age assurance/parental consent if required by target markets.
- Regional hosting strategy for RU/EU data residency.

## 6. Data retention defaults (automated)

> These windows are policy defaults, not legal requirements. Counsel must
> review them for every launch market, and they must match the published
> Privacy Policy / Data Retention Schedule. Legal holds and law-enforcement
> preservation requests override them: set `legal_hold = true` on affected
> rows (only service_role/admin tooling can do this) instead of disabling the
> whole cleanup job.

The pg_cron job `retention-cleanup` in
`supabase/migrations/202612120005_retention_jobs.sql` runs daily at 03:30 UTC:

| Data | Deleted when | Preserved |
| --- | --- | --- |
| Stories (`stories`) | `expires_at` more than 7 days in the past and `legal_hold = false` | `story_views` cascade with the story |
| Closed reports (`user_reports`) | status `resolved`/`dismissed`, `legal_hold = false`, and `COALESCE(reviewed_at, created_at)` older than 365 days | open/reviewing and held reports are never deleted |
| Workspace audit log (`workspace_audit_log`) | `created_at` older than 365 days and `legal_hold = false` | 1 year of membership/role/rename history retained |
| Scheduled channel posts (`scheduled_channel_posts`) | status `sent`/`canceled`, `legal_hold = false`, and `COALESCE(updated_at, created_at)` older than 90 days | pending and held posts are never deleted |
| Stripe webhook event IDs (`billing_webhook_events`) | `received_at` older than 90 days | only needed for Stripe retry dedupe; no user content |

Notes:

- Backups and point-in-time recovery copies may retain deleted rows for the
  provider's backup window. Primary-database deletion is not immediate
  erasure from backups; document Supabase's backup retention period and
  verify expiry/restore behaviour.
- Cleanup functions are `SECURITY DEFINER` and executable only by
  `service_role`/pg_cron, not by `anon` or `authenticated` clients.
- If pg_cron is unavailable, the functions still exist but nothing is
  scheduled: enable pg_cron and re-run the migration.
## 7. Copyright and open-source compliance

- Project license replaced with a proprietary all-rights-reserved notice; the
  copyright holder is a placeholder that counsel must complete before release.
- Third-party notices and the Space Mono OFL text are bundled; GIPHY attribution
  is visible in the GIF picker. Trademark/no-affiliation notices are in NOTICE.md.
- Competitor-source references were removed from code comments; no competitor
  logo/asset files are bundled. Ionicons brand glyphs identify integrations only.
- Dependency licenses are currently permissive (MIT/ISC/Apache/BSD/OFL/MPL/CC-BY);
  rerun 
pm ls --all and a license scanner before every release. 
ode-forge is
  dual BSD/GPL — choose BSD for distribution.
- The in-app copyright complaint, counter-notice and repeat-infringer policy are
  being added; evidence retention and a designated agent contact must be set by
  counsel. Do not launch until that flow and the Terms are reviewed.
