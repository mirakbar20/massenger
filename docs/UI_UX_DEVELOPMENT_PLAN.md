# UI/UX Development Plan — Messenger

Status: execution started 2026-12-13
Owner: product/engineering
Source of truth: current 390 px phone, 820 px tablet, and 1280 px desktop captures

## 1. Goals

Make the messenger feel native, deliberate, and fast on every screen class:

- phone, tablet, foldable, desktop, web, and ultrawide;
- touch, keyboard, and screen reader;
- 2–3 GB low-end Android through flagship devices;
- online, offline, slow network, and long chat histories.

The interface should be intuitive without a tutorial, fluid at 55–60 fps, and controlled by explicit performance budgets rather than subjective impressions.

## 2. Current-state assessment

### What already works

- Clear dark visual language, readable hierarchy, rounded surfaces, and familiar chat patterns.
- Mobile chat and composer fit a 390 px viewport.
- Desktop already has a three-region shape: global sidebar, conversation list, conversation.
- `FlashList`, `React.memo`, `expo-image`, skeletons, safe-area handling, and reduced-motion support exist.

### Problems to solve

| Area | Observation | Impact |
|---|---|---|
| Tablet | 820 px still uses a centered single column with empty side areas | Stretched-phone feel; weak master-detail |
| Desktop | Right pane is empty until a chat is selected | Looks unfinished; wasted space |
| Chat list | Filter chips clip at the right edge on 390 px | Discoverability/polish |
| Chat list rendering | `ChatListItem` is memoized, but inline `onPin` callbacks change every render (`app/(tabs)/chats.tsx:742`) | Memoization is partially defeated |
| Message list | `filteredMessages` is recomputed every render (`app/chat/[id].tsx:265`), inline `renderItem` (`:1584`), no batching/windowing tuning (`:1502`) | Typing, search, and scrolling get expensive |
| Decryption | A whole page is formatted/decrypted with `Promise.all` (`store/useChatStore.ts:1335`) | CPU spike when opening large chats |
| Images | Full-resolution images render in bubbles (`components/ui/MessageBubble.tsx:524`) | High memory and decode jank |
| Responsive shell | `showChatListPane` is desktop-only (`hooks/useResponsive.ts:41`) | Tablets never get split view |
| Navigation | Bottom tabs remain the only shell until desktop | Poor tablet ergonomics |
| Density | One density for all screens | Tablet/desktop do not gain information density |
| GPU | Blur/glass surfaces are used broadly | Costly on low-end Android |

## 3. UX principles

1. Content first; decorations never outrank messages and actions.
2. One primary action per region.
3. Progressive disclosure on compact screens; visible toolbars on large screens.
4. Every state is explicit: loading, empty, offline, retrying, failed, unread, muted, pinned, selected.
5. One-hand first on phones.
6. Adaptive by available space and input mode, not by device name.
7. Performance is a UX requirement; every list, image, animation, and fetch has a budget.
8. Accessibility is part of every component, not a final pass.

## 4. Responsive architecture

### Window classes

| Class | Width | Shell | Conversation |
|---|---:|---|---|
| Compact | `< 360` | Single pane, bottom tabs | Full-screen chat |
| Phone | `360–599` | Single pane, bottom tabs | Full-screen chat |
| Small tablet | `600–767` | Single pane or landscape split | Full-screen or narrow split |
| Tablet | `768–1023` | List + detail (bottom tabs for now, rail next) | Master-detail |
| Desktop | `1024–1439` | Sidebar + list + conversation | Flexible reading width |
| Wide | `1440–1799` | Sidebar + list + conversation + optional details | Collapsible details panel |
| Ultra-wide | `>= 1800` | Four-region layout | Conversation capped at reading width |

Rules:

- Use `useWindowDimensions` only; never capture `Dimensions.get()` at module load.
- Respect safe areas and keyboard insets per region.
- Use hinge width on foldables; never place composer/navigation across the hinge.
- Preserve the selected chat in route state so a tablet/desktop refresh does not lose context.
- Do not show a blank large-screen pane; show recent chats and shortcuts.

### Navigation

- Phone: bottom tabs; chat is a pushed screen; back returns to the inbox.
- Tablet step 1: persistent list + detail, bottom tabs retained.
- Tablet step 2: navigation rail replaces bottom tabs; labels remain visible.
- Desktop: persistent sidebar and list; chat selection updates the conversation.
- Web/desktop: `Ctrl/Cmd+K` search, `Esc` close panels, arrow-key list navigation.

## 5. Screen-level UX

### Inbox

- Header: title, unread count, search, one overflow action.
- Scrollable segmented filters with edge fade; compact labels and counts.
- Comfortable density on phone; compact density on tablet/desktop.
- Swipe actions plus an accessible overflow action.
- Skeletons that match final row heights.
- Offline/retrying state at the top of the list.

### Chat room

- Header: list/back, avatar, title, presence, primary call action, overflow.
- Pinned bar: one line, one unpin action.
- Day separators, unread divider, grouped bubbles.
- Bubble max width: ~78% on phone; 640–720 px on desktop.
- Scroll-to-bottom button with unread count when reading history.
- Composer state is isolated from the message list; keystrokes must not re-render messages.
- Message actions: reply, forward, copy, translate, pin, delete, report; all reachable by screen reader.

### Channels and workspace

- Tabs: Posts, About, Subscribers, Analytics on tablet/desktop; segmented control on phone.
- Admin actions: sticky bottom bar on phone; toolbar on desktop.
- Actions wrap or move into overflow at 390 px.
- Workspace forms: two columns on desktop; one column on phone.
- Show scheduled-post status and workspace/storage binding in the same settings hierarchy.

### Stories

- Horizontal rail with “My status”, unseen indicators, and clear tap targets.
- Preload only next/previous image; release decoded images on close.
- Tap zones, swipe-down close, hold-to-pause, labeled progress.
- Centered viewer with dimmed backdrop on tablet/desktop.
- Respect reduced motion.

### Global states

- Reusable empty, loading, offline, retrying, permission-denied, and error components.
- Retry preserves position and draft text.
- Never show an unlabeled spinner or a blank pane.

## 6. Design system and density

- 8-point spacing grid with 4-point half steps.
- Type scale: 12/13/14/16/20/24/32; line heights 16/18/20/24/28/32/40.
- Densities: comfortable (phone, 44–48 px targets) and compact (tablet/desktop, 36–40 px controls).
- Semantic color roles: background, surface, elevated, border, text primary/secondary/tertiary, primary, success, warning, error, unread, online.
- Motion tokens: 120 ms state, 180–220 ms panels; 0 ms with reduced motion.
- Opaque fallback for blur/glass on low-end Android and reduced transparency.
- Icons at 20/24/28; never color-only state.

## 7. Accessibility (WCAG 2.2 AA)

- 44×44 px minimum targets; 48 px primary actions.
- Labels, roles, and states for every icon-only control.
- Visual/logical focus order; modal focus trap and restore.
- Screen-reader actions for long-press actions.
- Dynamic type and wrapping instead of clipping.
- RTL layout and mirrored directional icons.
- 4.5:1 body text; 3:1 large text/UI boundaries.
- Reduced motion and reduced transparency.
- Announce send/retry/upload/error once per change.

## 8. Low-end performance plan

### 8.1 Lists and render isolation

Inbox:

- Keep `FlashList`; add `estimatedItemSize={80}` and `drawDistance` around 500–700.
- Stabilize `handleChatPress`, delete, and pin callbacks with `useCallback`.
- Remove inline `onPin`/`onPress` arrows; pass stable handlers or a memoized row wrapper.
- Use a custom `React.memo` comparator where props remain unstable.
- Subscribe rows only to required fields; avoid whole-store subscriptions.
- Use `extraData` only for values that affect rendering.

Messages:

- Memoize `filteredMessages`; use `useDeferredValue`/`startTransition` for search.
- Extract `MessageRow`; do not close over the whole message array in `renderItem`.
- `initialNumToRender=15`, `maxToRenderPerBatch=8–10`, `windowSize=7`, `updateCellsBatchingPeriod=50`.
- Test `removeClippedSubviews` on Android before enabling.
- Reduce `scrollEventThrottle` to 32 where possible.
- Keep `maintainVisibleContentPosition`; paginate without jumps.
- Precompute grouping/day-divider flags in a memoized selector.
- Trim in-memory history to the latest 200–300 messages while keeping server pagination.

### 8.2 Decryption

- Decrypt visible messages first with concurrency 2–4.
- Cache plaintext by message ID and key epoch; invalidate on rotation.
- Show a stable encrypted placeholder while off-screen messages wait.
- Move formatting/grouping out of the render loop.
- Never decrypt an entire 100-message page synchronously.

### 8.3 Images and media

- Generate 320/800 px thumbnails at upload or use Supabase transformations.
- List rows use thumbnails; full resolution only in the viewer.
- `expo-image`: `cachePolicy="memory-disk"`, `recyclingKey`, `contentFit`, `allowDownscaling`, low-res placeholder.
- Disable `sharedTransitionTag` on low-end devices/reduced motion.
- Cap image cache; clear on logout/low-memory warning.
- No autoplay video/stickers in lists.

### 8.4 Network and realtime

- One Realtime channel; active chat subscription; throttle presence/typing to 300–500 ms.
- Page 30–50 messages; load older only near the top.
- Debounce search 250–300 ms and cancel stale requests.
- Optimistic sends, offline outbox, exponential backoff, visible retry state.
- Cache profile/chat list/last messages for warm start.

### 8.5 Startup and bundle

- Hermes enabled; R8/resource shrinking for release.
- AAB with ABI splits instead of a universal APK.
- Lazy-load secondary routes and heavy components.
- Strip dev logs; remove unused icon fonts and modules.
- Defer push, analytics, and non-critical fetches until after first paint.
- Render cached shell immediately; never block first paint on network.

### 8.6 Animation and GPU

- Reanimated worklets/native driver for gestures and transitions.
- No layout animations in list rows/bubbles.
- Limit blur/glass; opaque fallback on low-end.
- Skip entrance animations with reduced motion.
- Keep animations under 220 ms; never block the JS thread.

## 9. Performance budgets

| Metric | Target |
|---|---|
| Cold start, mid-range | ≤ 2.5 s |
| Cold start, 2–3 GB Android | ≤ 4.5 s |
| Warm start / cached shell | ≤ 1.0 s |
| Open cached chat | ≤ 300 ms |
| Open uncached chat | ≤ 800 ms |
| List scroll | 55–60 fps |
| Dropped frames | < 1% |
| JS frame p95 | < 32 ms |
| Memory after 10 chats | < 250 MB |
| Image cache | < 100 MB |
| Arm64 AAB download | < 60 MB preferred |
| Search response | < 100 ms local / < 400 ms remote |

## 10. Measurement and QA

Tools:

- React DevTools Profiler and `why-did-you-render` in development.
- Sentry spans for chat open, fetch, decrypt, image load, send.
- Android `dumpsys gfxinfo`, Flashlight, Android Studio profiler.
- Chrome Lighthouse/Performance.
- Maestro or Detox for critical flows.

Device matrix:

- Low-end Android 2 GB, Android 8/9, 720p.
- Mid-range Android 4 GB, Android 12–14.
- Flagship Android 8+ GB, Android 15/16.
- iPhone SE-class and current iPhone.
- iPad 768/1024, tablet portrait/landscape, foldable.
- Web 360/390/768/1024/1280/1440/1920, 200% zoom, keyboard-only.
- Offline, 2G/3G, high latency, cold push start, RTL, large text, screen reader, reduced motion.

Critical flows:

1. Cold start → chat list.
2. Search/filter.
3. Open chat with 500+ messages.
4. Send text/image/voice/forward.
5. Scroll history while new messages arrive.
6. Stories open/close/preload.
7. Channel settings/scheduled post.
8. Offline send/reconnect.
9. Screen reader/keyboard traversal.

## 11. Execution checklist

### Step 1 — Tablet master-detail foundation

- [x] Extend `useResponsive` with a tablet split flag at 768 px.
- [x] Make the inbox render list + welcome pane on tablet.
- [x] Make the chat route render list + conversation on tablet.
- [x] Preserve the selected chat and existing phone layout.
- [x] Capture 820 px inbox/chat screenshots and verify typecheck/export.

Progress log (2026-12-13):
- `showChatListPane` and `showDesktopEmptyPane` now activate at 768 px.
- Inbox at 820 px: 320 px list + welcome pane.
- Chat at 820 px: 320 px list + conversation, selected row highlighted.
- Phone layout unchanged.
- Verified: `npm run typecheck`, `npm run export:web`, `npm run smoke:web` (5/5), authenticated 820 px screenshots (`build-output/web-chats-tablet.png`, `web-chat-tablet.png`).
- Deferred to Step 2: bottom tabs still present on tablet; navigation rail not yet implemented.

### Step 2 — Tablet navigation rail

- [x] Replace bottom tabs with a labeled navigation rail at 768–1023 px.
- [x] Keep bottom tabs under 768 px; keep desktop sidebar at 1024+.
- [x] Verify safe-area padding on portrait tablet and phone regression.
- [ ] Landscape hinge and keyboard-focus audit (deferred to Step 6).

Progress log (2026-12-13):
- Added `TabletNavigationRail` (84 px) with Chats, Rooms, Calls, Profile, active state, and 60 px targets.
- Tablet tab bar is hidden at 768–1023 px; desktop sidebar remains at 1024+; phone bottom tabs remain under 768 px.
- Verified 820 px portrait and 390 px phone; rail labels and active marker render correctly, phone layout unchanged.
- Verified `npm run typecheck`, `npm run export:web`, `npm run smoke:web` (5/5).
- Screenshots: `build-output/web-chats-tablet.png`, `build-output/true-mobile-chats.png`.

### Step 3 — Render isolation

- [x] Stabilize inbox callbacks and memoized rows.
- [x] Memoize message filters with `useDeferredValue`.
- [x] Extract `MessageRow` and remove inline message `renderItem` closures.
- [x] Add `FlashList`/`FlatList` batching/windowing settings.
- [ ] Measure before/after with React Profiler.

Progress log (2026-12-13, Step 3a):
- Inbox callbacks (`handleChatPress`, delete, pin, `renderChatItem`) are stable; the inline `onPin` closure was removed.
- `FlashList` now uses a stable key extractor, stable renderer, `drawDistance={600}`, and a stable separator.
- Chat search uses `useDeferredValue` + `useMemo` for `filteredMessages`.
- Message `FlatList` now uses `initialNumToRender=15`, `maxToRenderPerBatch=10`, `windowSize=7`, `updateCellsBatchingPeriod=50`, Android `removeClippedSubviews`, and `scrollEventThrottle=32`.
- Verified `typecheck`, `export:web`, public smoke 5/5, authenticated mobile smoke.
- Remaining for Step 3b: capture profiler before/after.

Progress log (2026-12-13, Step 3b):
- Added memoized `MessageRow` outside the screen; it owns grouping/day separators, comment links, chrono bubbles and `MessageBubble`.
- Replaced the inline message `renderItem` with `renderMessageItem`; `MessageRow` compares message, neighbors, selection, masking, sender and comment count.
- Stabilized `toggleSelectedMessage`, long-press, swipe-to-reply, retry, channel-comments and chrono-unlock callbacks.
- Authenticated chat smoke passed after refreshing the QA session; message bubble and composer render correctly at 390 px.

### Step 4 — Media and decryption

- [x] Add thumbnail-first image rendering and cache limits.
- [x] Paint encrypted placeholders, then decrypt pages in a bounded background pass.
- [x] Session-scoped plaintext cache (500 entries) keyed by message revision and user.
- [ ] Visible-only decryption and runtime message trimming.

Progress log (2026-12-13, Step 4a):
- Added 480 px Supabase render transforms for image bubbles; full resolution remains available to the viewer.
- Signed URL cache is now keyed by object path + transform; added `allowDownscaling`, `priority="normal"`, and disabled shared-element transitions when animations are reduced.
- Fixed a real upload blocker: chat-media uploads used `upsert: true`, which hit the private-bucket UPDATE policy and returned 403. Uploads now use `upsert: false` because paths are already unique.
- Applied `202612120013_fix_storage_upload_meter.sql`; an actual 17,547-byte upload was metered correctly, registered, and rendered via a 480×480 signed transform.
- Message formatting/decryption is limited to 4 concurrent rows (`MESSAGE_FORMAT_CONCURRENCY`) instead of one large `Promise.all` spike.
- Verified `typecheck`, 18 tests, authenticated image-message render at 390 px, and `npm run export:web`.
- Remaining: visible-only decryption and runtime message trimming.

Progress log (2026-12-13, Step 4b):
- Fetch, older-page and search-context paths now format encrypted rows as safe placeholders first and paint the list immediately.
- A background pass decrypts only encrypted rows with 4-way concurrency and patches messages by ID, preserving new messages that arrive during the pass.
- Added `Message.decryptionPending` for the placeholder state; non-encrypted messages are unchanged.
- Added a session-scoped plaintext cache (max 500) keyed by user, message ID and revision, so reopening a page avoids re-decrypting unchanged messages.
- Verified `typecheck`, public smoke 5/5, authenticated chat/media render, and `export:web`.

### Step 5 — Low-end and release performance

- [x] Opaque fallback for blur/glass on low-end/reduced transparency.
- [x] Enable R8/resource shrinking and arm64/x86_64 ABI builds (AAB remains an EAS production step).
- [ ] Cache first screen and defer non-critical startup work.
- [ ] Add performance budgets/telemetry to release checks.

Progress log (2026-12-13, Step 5a):
- Added `useLowEndDevice` (Android ≤3 GB RAM) and `useReducedTransparency` hooks.
- `GlassSurface` and the phone tab bar switch from `BlurView` to an opaque surface on low-end devices, reduced motion, or reduced transparency.
- Chat input, chat cards, inbox glass and tab bar now share the same fallback behavior.
- Verified `typecheck`, `export:web`, public smoke 5/5 and authenticated chat/media smoke.

Progress log (2026-12-13, Step 5b):
- Added `expo-build-properties` with R8 minification, resource shrinking, arm64/x86_64 targets, and keep rules for WebRTC, LiveKit, Reanimated and the media-projection icon.
- Added `tools:keep` for `@drawable/ic_notification` so resource shrinking cannot remove the foreground-service icon.
- Rebuilt the signed APK: 107,516,886 bytes (was 119,715,474), SHA-256 `A0CAE19AAC840973C9E75DC6753925DB56291A494C989956CAD8359E09F0EF47`.
- Verified signature `CN=Messenger QA`, version 1.1.1/code 3, ABIs arm64-v8a + x86_64; `ic_notification` and `FOREGROUND_SERVICE_MEDIA_PROJECTION` remain in the APK; `SYSTEM_ALERT_WINDOW` is absent.
- AAB output is configured in EAS production but not built locally.

### Step 6 — Accessibility and polish

- [ ] Complete screen-reader, focus, dynamic type, RTL, contrast, reduced-motion checks.
- [ ] Fix filter-chip overflow and channel action wrapping.
- [ ] Add keyboard shortcuts and desktop idle state.
- [ ] Re-capture 390/820/1280/1440 screenshots and compare.

## 12. Definition of done

- 360, 390, 768, 820, 1024, 1280, and 1440 px layouts are intentional.
- Tablet has master-detail; desktop has no blank idle pane.
- Chat and message lists keep 55–60 fps on the low-end profile.
- Cached chat opens under 300 ms; cold chat under 800 ms.
- Visible messages decrypt and images decode without a whole-page CPU spike.
- Offline/retry/empty/error states are consistent.
- Screen reader, keyboard, dynamic type, RTL, and reduced motion pass.
- AAB/APK size, cold start, memory, and dropped-frame budgets are recorded.
- Screenshots are re-captured and compared after every step.
