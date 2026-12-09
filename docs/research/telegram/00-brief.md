# Telegram Logic Audit — shared brief

Date: 2026-10-26
Repo: `C:\Users\sushi\Desktop\месенджер\messenger-app`
Product: Expo SDK 57 / React Native 0.86 / Expo Router / Zustand / Supabase / LiveKit messenger.

## Goal

Build an evidence-based behavioral model of Telegram (current official clients, October 2026) and map it onto this app. The result is a research report, not an implementation. Every section must separate:

- `[FACT]` — verified in an official Telegram source (docs, official client source, official blog/FAQ).
- `[OBSERVED]` — behavior visible in an official Telegram client but not found in docs/source; name the platform and date.
- `[INFERENCE]` — a conclusion we draw; must be labeled and should not be presented as Telegram's rule.
- `[APP]` — verified in this repository with a file path and line reference.

Never invent Telegram behavior from memory. If a claim cannot be verified, write `unverified` and list it under open questions.

## Source hierarchy

1. Official Telegram API/docs: `core.telegram.org/api/*`, `core.telegram.org/method/*`, `core.telegram.org/constructor/*`, `telegram.org/blog/*`, `telegram.org/privacy`, `telegram.org/faq`.
2. Official client source:
   - Telegram Web A: `https://github.com/Ajaxy/telegram-tt` (raw files via `https://raw.githubusercontent.com/Ajaxy/telegram-tt/master/...`).
   - Telegram Web K: `https://github.com/morethanwords/tweb`.
   - Telegram Desktop: `https://github.com/telegramdesktop/tdesktop`.
3. Official app behavior (Telegram Web/Desktop/Android/iOS) observed manually; label `[OBSERVED]`.
4. Secondary sources only when primary sources are unavailable; label clearly and do not build a core rule on them.

Cite exact URLs and, for source files, exact repository paths. Add an access date for web sources. Prefer permanent links (`/blob/<commit>/...`) when practical; `master` + access date is acceptable.

## Current app map

Key areas to inspect (not exhaustive):

- Chat list: `app/(tabs)/chats.tsx`, `components/ui/ChatListItem.tsx`, `components/ui/ChatListColumn.tsx`, `components/ui/SearchBar.tsx`, `components/ui/GlobalSidebar.tsx`.
- Chat screen: `app/chat/[id].tsx`, `components/ui/MessageBubble.tsx`, `components/ui/ChatInput.tsx`, `components/ui/ChatExtrasPanel.tsx`, `components/ui/ReactionPicker.tsx`, `components/ui/VoiceMessageBubble.tsx`, `components/ui/VideoNoteBubble.tsx`, `components/ui/VideoNoteRecorder.tsx`.
- Groups/channels: `app/create-group.tsx`, `components/ui/GroupSettingsSheet.tsx`, `app/join/[id].tsx`, `app/user/[username].tsx`.
- Calls: `app/(tabs)/calls.tsx`, `app/call/[id].tsx`, `app/call/incoming.tsx`, `store/useCallStore.ts`, `components/ui/CallControls.tsx`.
- Settings: `app/settings/*.tsx` (index, edit-profile, privacy, sessions, two-factor, notifications, storage, appearance, language, folders, blocked, advanced, audio-video, set-pin, qr, reset-password).
- State: `store/useChatStore.ts`, `store/useSettingsStore.ts`, `store/useAuthStore.ts`, `store/useStickerStore.ts`, `store/useThemeStore.ts`.
- Backend: `supabase/migrations/*.sql`, `supabase/functions/*`.
- Product context: `ARCHITECTURE.md`, `PRODUCT_REQUIREMENTS.md`, `AUDIT_CURRENT_STATE.md`, `AUDIT_DEEP_2026-10-18.md`, `ROADMAP.md` (workspace root).

Known current state (verify before relying on it):

- Waves 1–5 are implemented and committed; latest commit at audit start is `83f04fc`.
- Auth, chat list, chat screen, groups, calls, settings exist, but several settings screens are partial or UI-only.
- Supabase migrations `202610190001`–`202610190004` are not applied; privacy work is frozen. Do not run `supabase db push`.
- No QA credentials; do not attempt to log in or modify remote state.
- Do not read or print `.env` contents, tokens, keys, or user data.

## Output contract

Write one Markdown file per domain into `docs/research/telegram/`. Use this structure:

```md
# <Domain> — Telegram logic and app gap analysis

## 1. Scope and method
## 2. Telegram behavior model
### 2.1 Core entities and states
### 2.2 Main flows (step by step)
### 2.3 Rules, permissions, limits
### 2.4 Edge cases and failure states
## 3. Evidence
| Claim | Source | Type | Date |
## 4. Current app implementation
| Area | File:line | What exists | Status |
## 5. Gaps and risks
| ID | Gap | Telegram behavior | Current app | Severity | Effort |
## 6. Recommended sequence
## 7. Open questions / unverified
```

Requirements:

- Use Russian prose; keep code identifiers, API names, and file paths in English.
- Cite `file:line` for every `[APP]` claim. Use `rg`/grep to verify line numbers.
- Gap IDs use the domain prefix, e.g. `CHAT-01`, `GROUP-01`, `MSG-01`, `MEDIA-01`, `SET-01`, `CALL-01`.
- Severity: `P0` = blocks core parity or data safety; `P1` = important behavior/UX; `P2` = advanced/polish.
- Effort: `S` (<1 day), `M` (1–3 days), `L` (>3 days).
- Keep each file focused: roughly 1,500–3,000 words, tables over prose.
- Do not modify application source, migrations, or configuration. Only create/update your own report file.
- Do not run destructive commands, installs, `git` writes, or network writes.

## Domain boundaries

- Chat list & navigation: left panel, folders, archive, unread, search, pinned, context menus, message requests, saved messages, contact discovery.
- Groups & channels: creation, roles, admin rights, granular permissions, invite links, join requests, moderation, topics, slow mode, admin log, statistics.
- Messages & chat screen: send pipeline, reply/edit/forward/delete/select, pin, drafts, read receipts, reactions, mentions, scheduling, translate, in-chat search, message links, message grouping.
- Media & expression: attachments, photo/video/file, voice, video notes, stickers/GIF/emoji, polls, location/contact, albums, captions, compression, self-destruct media.
- Settings, privacy & security: settings IA, account, privacy, 2FA, sessions/devices, blocked users, notifications, data/storage, appearance, language, folders, premium.
- Calls, stories, notifications, sync: calls, stories, push/deep links, cross-device sync, offline/outbox, search infrastructure, realtime/reconnect.

If a topic crosses boundaries, cover it in your domain from your angle and add a cross-reference instead of duplicating the full analysis.
