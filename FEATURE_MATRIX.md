# Feature Matrix (2026-12-10)

Статусы честные: ✅ — есть код и проверенный сценарий; 🟡 — работает частично
или требует внешних настроек; 🔴 — заглушка/отсутствует. Доказательство —
код, миграция и тест, а не кнопка в UI.

## Core messaging

| Feature | Status | Evidence / gap |
|---|---|---|
| Email/пароль + OAuth вход | ✅ | Supabase Auth, MFA-экран, сессии |
| Регистрация с consent/13+ | ✅ | `app/(auth)/register.tsx`, `lib/legalConsent.ts` |
| Личные и групповые чаты | ✅ | `useChatStore`, `app/chat/[id].tsx` |
| Текст/ответы/редактирование/удаление | ✅ | store + message actions |
| Пересылка (одно сообщение) | ✅ | offline outbox, `forwardMessage` |
| Пересылка нескольких сообщений | ✅ | режим выбора, пересылка и удаление пачки |
| Фото/видео/файлы/голос/GIF/стикеры | ✅ | private `chat-media` + signed URL |
| Альбомы и редактор фото | 🟡 | мультивыбор до 10 фото + камера; группировки в альбом и редактора нет |
| Видео-миниатюры | 🔴 | нет генерации poster |
| Офлайн-очередь и retry | ✅ | `pendingMutations`, `processQueue` |
| Статусы pending/sent/delivered/read | ✅ | MessageBubble + `markOwnMessagesRead` |
| Индикатор «печатает…» | ✅ | `useChatRealtime` |
| Присутствие/last seen | ✅ | presence heartbeat + privacy |
| Кто может писать/звать/добавлять | ✅ | privacy settings + user_allows_privacy enforcement в DM/группах/звонках |
| Архив/закреп/mute | ✅ | `chat_participants.is_archived/is_pinned/is_muted` |
| Папки чатов | ✅ | `chat_folders` + settings |
| Черновики | ✅ | `drafts` в store |
| «Избранное» | ✅ | `create_saved_messages` + self-chat |
| Поиск по чату/глобальный | ✅ | серверный FTS + контекст ±20 сообщений вокруг найденного |
| Жалоба на пользователя/сообщение | ✅ | `user_reports` |
| Rate limits | ✅ | 60/мин, 1000/день, 20 жалоб/день |
| E2EE личный текст | 🟡 | ECDH + AES; нет проверки ключей/мультиустройства |
| E2EE группы | 🟡 | создание, ключи, ротация, история, safety number, QR-сканер; доверенные устройства позже |
| Мультиустройство/история на новом устройстве | 🔴 | нет синхронизации ключей/истории |
| Исчезающие сообщения | 🟡 | chrono/капсулы, не полноценный TTL |
| Каналы | 🟡 | MVP: discovery, создание, подписка, admin-only посты, управление/выход/удаление; комментариев нет |
| Боты/runtime | 🔴 | BotFather пишет команды, исполнения нет |

## Calls / voice

| Feature | Status | Evidence / gap |
|---|---|---|
| Личные аудио/видео звонки | ✅ | LiveKit token + call screen |
| Голосовые комнаты | ✅ | `voice_rooms`, приватный код на сервере |
| Групповые звонки | 🟡 | LiveKit поддерживает, UI не проверен |
| Screen share | 🟡 | кнопка/параметр есть, QA нужен |
| Запись/транскрипт | 🔴 | нет |

## Projects / Team Hub

| Feature | Status | Evidence / gap |
|---|---|---|
| Проекты (Supabase) | ✅ | `projects`, `project_members`, `useSupabaseProjects` |
| Задачи/канбан | ✅ | `tasks` + projects screen |
| Задача из сообщения | ✅ | `CreateTaskFromMessageModal`, `tasks.chat_id` |
| Team Hub Plan | ✅ | реальные задачи чата + Realtime |
| Team Hub Files | ✅ | документы чата, signed URL |
| Team Hub Members | ✅ | участники чата |
| Connect (video/audio/screen) | ✅/🟡 | звонки; screen share требует QA |
| AI Toolkit | 🟡 | переход в assistant; провайдер/бюджет не настроены |
| Calendars widget | ✅ | задачи со сроком в Team Hub; полноценный календарь событий — позже |
| Widget visibility/settings | ✅ | per-user `team_hub_preferences` + offline cache |
| Feeds widget (GitHub/Jira) | 🟡 | GitHub PR/issues + Jira/Linear assigned issues; токены в SecureStore |
| Workflow builder | 🟡 | UI/таблицы есть, исполнение и health не проверены |
| Figma inspector | 🔴 | mock-канвас и локальные комментарии |
| Vault | 🔴 | биометрия открывает статичный текст |

## Integrations

| Integration | Status | Gap |
|---|---|---|
| GitHub | 🟡 | PR/issues/health check; токен в SecureStore |
| Jira | 🟡 | webhook + health check; classic-хуки требуют заголовка |
| Linear | 🟡 | health check; webhook/адаптер не проверен |
| Google Drive | 🟡 | API + health check; OAuth-токен в SecureStore |
| Figma | 🟡 | health check; сам inspector остаётся mock |
| Notion | 🔴 | только статус «connected» |
| Slack/Stripe/KYC | 🔴 | статус в UI без серверного коннектора |
| Webhooks | 🟡 | приёмник есть, UI-конструктор не проверен |

## Business / platform

| Feature | Status | Gap |
|---|---|---|
| Workspace + роли | 🟡 | workspaces/members/invites + switcher + settings + audit + moderation queue; SSO/SCIM позже |
| Биллинг/подписки/entitlements | 🟡 | plans/subscriptions/usage + Stripe checkout/webhook/portal; нужны ключи; storage metering позже |
| Админ-панель/аудит | 🟡 | audit-триггеры есть, UI нет |
| Каналы/сообщества | 🔴 | нет |
| Маркетплейс/боты | 🔴 | нет |
| AI billing/лимиты | 🔴 | нет |
| SSO/SCIM/DLP | 🔴 | нет |
| Публичный API | 🔴 | нет |

## Security / compliance

| Control | Status | Gap |
|---|---|---|
| RLS по чатам | ✅ | проверено, self-join закрыт |
| Приватные медиа | ✅ | private bucket + signed URL |
| Телефон/ДР скрыты | ✅ | `get_my_private_profile()` |
| Consent/документы | 🟡 | шаблоны, нужен юрист и `LEGAL_DOCS_READY` |
| DPA/регион хранения | 🔴 | Сингапур; решение по рынкам не принято |
| Модерация/CSAM/апелляции | 🔴 | только ручная очередь `user_reports` |
| MFA | ✅ | TOTP + AAL gate |
| Сессии/отзыв | ✅ | `user_sessions`, chunked SecureStore |
| Экспорт/удаление | ✅ | настройки + удаление storage |
| Rate limits | ✅ | сообщения/жалобы |
| Пентест/баг-баунти | 🔴 | не проводились |
| Тесты/CI | ✅ | 13 unit + typecheck + web export |

## Следующие приоритеты

1. Workspace/RBAC + биллинг (без этого нет Business-тарифа).
2. Feeds/Calendars виджеты и GitHub read-only.
3. Групповой E2EE и мультиустройство.
4. Каналы + модерация/апелляции.
5. Фото-альбомы, видео-миниатюры, поиск FTS.
| Stories/статусы 24ч | ✅ | текст/фон/remote image, просмотры, счётчик и cron-очистка |
| E2EE key backup | ✅ | PBKDF2 200k + AES-GCM, owner-only RLS, восстановление; passphrase не хранится |
| Отложенные посты каналов | ✅ | админский планировщик + pg_cron публикация раз в минуту |
| Copyright takedown | ✅ | причина «Авторские права», policy/counter-notice/repeat-infringer шаблон, license guard |