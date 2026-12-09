# Telegram Logic Audit — index

Date: 2026-10-26
Status: in progress (six parallel domain researchers)

## Purpose

Evidence-based study of Telegram's product logic across chats, groups, messages, media, settings, calls and sync, mapped onto the `messenger-app` codebase. Research only: no application code was changed.

## Method

- Shared brief and evidence rules: [00-brief.md](./00-brief.md)
- Each domain section follows the same contract: Telegram behavior model → evidence table → current app implementation → gap table (P0/P1/P2, S/M/L) → recommended sequence → open questions.
- Claims are labeled `[FACT]`, `[OBSERVED]`, `[INFERENCE]`, `[APP]`.
- Primary sources: official Telegram docs and official client source (Telegram Web A/K, Telegram Desktop), accessed 2026-10-26.

## Sections

| # | Domain | File | Status |
|---|--------|------|--------|
| 01 | Chat list & navigation | [01-chat-list-and-navigation.md](./01-chat-list-and-navigation.md) | research |
| 02 | Groups & channels | [02-groups-and-channels.md](./02-groups-and-channels.md) | research |
| 03 | Messages & chat screen | [03-messages-and-chat-screen.md](./03-messages-and-chat-screen.md) | research |
| 04 | Media & expression | [04-media-and-expression.md](./04-media-and-expression.md) | research |
| 05 | Settings, privacy & security | [05-settings-privacy-security.md](./05-settings-privacy-security.md) | research |
| 06 | Calls, stories, notifications, sync | [06-calls-stories-sync.md](./06-calls-stories-sync.md) | research |
| 07 | Synthesis and roadmap | [07-synthesis.md](./07-synthesis.md) | pending |

## Scope note

Telegram is a multi-platform product with platform-specific behavior. The report describes the shared product logic and notes platform differences where they matter. Feature availability can vary by app version, account type and region; the access date is 2026-10-26.

## Non-goals

- Reimplementing Telegram's MTProto stack.
- Copying proprietary assets or visual identity.
- Changing the app, database, or deployment during this audit.
