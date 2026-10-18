# Threat model — initial version

## Assets

- auth sessions and refresh tokens;
- private messages and attachments;
- profiles and contact relationships;
- group membership and moderation actions;
- call room tokens;
- encryption keys;
- push tokens and notification content.

## Threat actors

- unauthenticated internet user;
- authenticated user trying to read another chat;
- modified client trying to bypass UI permissions;
- stolen or shared device;
- malicious group member or bot;
- leaked log/build/config;
- compromised third-party integration.

## Required controls

- RLS on every user-owned table;
- server-side membership/role checks;
- no service-role secret in client;
- short-lived call tokens;
- refresh token protection and remote session revoke;
- encrypted local secrets through platform secure storage;
- attachment size/MIME validation;
- rate limits for auth, search, messages, uploads and invites;
- safe deep links and URL previews;
- audit log for admin operations;
- no sensitive payload in push by default;
- privacy-preserving error and debug logging.

## E2EE status

Current client-side crypto code is not sufficient evidence of a complete audited E2EE protocol. Until key verification, multi-device behavior, recovery, group keys and independent review are complete, product copy must use precise wording such as transport encryption or encrypted storage and must not claim absolute privacy.

## Security gates before release

1. Verify all migration policies against a non-owner test account.
2. Attempt cross-chat SELECT/INSERT/UPDATE/DELETE.
3. Attempt group admin operation as a member.
4. Inspect APK and web bundle for service-role keys.
5. Test revoked session and expired call token.
6. Test notification preview with privacy enabled.
