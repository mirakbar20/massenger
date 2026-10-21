# Глубокий аудит проекта — 18.10.2026

Документ составлен на основе работы с реальным кодом и **живой базой Supabase**
(read-only проверки через anon-ключ из `.env`). Это не пересказ ROADMAP.

- Рабочая папка: `C:\Users\sushi\Desktop\месенджер\messenger-app`
- Стек: Expo SDK 57 / React Native 0.86.3 / Expo Router / Zustand / TypeScript
- Backend: Supabase (Auth, Postgres, Realtime, Storage, Edge Functions) + LiveKit
- Автопроверка: `npm run typecheck` — **проходит** (проверено 18.10.2026)

---

## 1. Объём проекта

| Часть | Кол-во файлов | Комментарий |
|---|---|---|
| `app/**` (экраны) | 45 | 22 полноценных экрана + служебные |
| `components/ui/**` | 34 | единый набор UI-компонентов |
| `store/**` | 10 | Zustand, из них `useChatStore.ts` — 47 КБ |
| `hooks/**` | 15 | LiveKit, push, encryption, upload |
| `lib/**`, `utils/**` | 12 | supabase-клиент, crypto, chatMedia, i18n |
| `supabase/**` | 34 SQL + 8 edge-функций | **локальные SQL не соответствуют прод-базе (см. §3)** |
| `locales/**` | 8 языков | только UI-строки, переводы неполные |

Сборки: `messenger-app/build-output/messenger-release.apk` (72 МБ, 21.09.2026),
`dist/` (веб-экспорт, 10.5 МБ, 94 файла). В корне лежит старый `Messenger-v1.0.0.apk` (176 МБ).

---

## 2. Состояние клиента: что реально работает

Проверялось по коду (не по документации).

### Работает на реальном бэкенде

- вход/регистрация/onboarding/MFA, восстановление пароля, PIN (SecureStore);
- профиль, приватность (запись в `profiles.privacy_settings`), блокировки, экспорт данных (JSON), удаление аккаунта через edge-функцию;
- чаты: список, поиск, создание DM/группы (RPC), история сообщений, редактирование, удаление, ответы, реакции (см. дефекты), вложения, черновики, отправка контакта;
- звонки: таблица `calls` + LiveKit-токен (edge-функция);
- голосовые комнаты: `voice_rooms` + LiveKit;
- проекты/задачи/workflow/боты: `projects`, `tasks`, `workflows`, `workflow_runs`, `bots`, `bot_commands` + edge-функции;
- интеграции по API: GitHub REST, Linear GraphQL, Jira REST, Google Drive;
- AI-ассистент (`ai-chat`), умные ответы, хроно-сообщения (частично).

### Честные заглушки (пользователь упирается в тупик)

| Что | Где | Факт |
|---|---|---|
| Premium-подписка | `app/premium.tsx:56-62` | кнопка → alert «оплата не подключена» |
| Вкладка «Медиа» и «Vault» в профиле | `app/(tabs)/profile.tsx:394-406` | пустышки |
| GitHub-виджет в проекте | `app/projects.tsx:45,384` | `externalFeeds: any[] = []` |
| Календарь проектов | `app/projects.tsx:587` | выдуманное «Событие на {дата}» |
| KYC-аудит | `app/projects.tsx:624-633` | alert «провайдер не настроен» |
| «Прикрепить файл»/«Смайлы» в проекте | `app/projects.tsx:766,773` | только тост `setNotice` |
| «Поделиться» в QR | `app/settings/qr.tsx:35-37` | alert вместо системного share |
| Интеграции (Figma/Jira/Drive) | `app/integrations.tsx:131` | только локальный стор |

### Мёртвые настройки (переключатели, которые ни на что не влияют)

- `app/settings/notifications.tsx:45-48` — push/звук/вибрация только в локальном сторе;
  `hooks/usePushNotifications.ts:66-70` регистрирует токен независимо от тумблера;
- `app/settings/audio-video.tsx:94-123` — шумоподавление/HD/камера/screen-share не читаются `useLiveKitRoom`;
- `app/settings/battery-animation.tsx:64-89` — реально работает только `reduceAnimations`;
- `app/settings/index.tsx:93` — пункт «Язык» вечно показывает «Русский» (хардкод);
- `app/settings/advanced.tsx:37` — «сброс» делает `AsyncStorage.clear()` → **убивает сессию Supabase, черновики и кэш сообщений**;
- `app/settings/sessions.tsx:58-67` — показывает только текущее устройство, обещанного списка сессий нет.

### Мёртвый код и мусор

- `data/mockData.ts` + `data/index.ts` — демо-данные «Мария Иванова» и т.п., **никто не импортирует**;
- `xcx/` — посторонний Expo-шаблон со своим `package.json` и `node_modules`-схемой;
- `session-ses_062b.md` (192 КБ) — лог чужой сессии с путями `...\massenger\...`;
- `messenger-app/supabase/schema.sql` — **файл физически битый**: первые 6 КБ в UTF-8, дальше UTF-16
  с двойным искажением кириллицы; инструменты его не читают;
- брендинг рассинхронизирован: `app.json` → «Messenger», `app/(tabs)/profile.tsx:417` → «NexusX Premium»,
  `app/settings/qr.tsx:28` → deep link `nexus://user/...` (у приложения схема `messengerapp`),
  `ROADMAP.md` → «ChatPay». **QR-ссылка не открывает приложение.**

---

## 3. Живая база данных vs локальные миграции

Проверено сетевыми запросами к `https://ksbdutksktiwibwmllfx.supabase.co` (anon key, read-only).

### 3.1 Что есть на сервере сейчас

| Объект | Состояние |
|---|---|
| `messages` | canonical: `sender_id/content/type/metadata/reactions/status/client_message_id/edited_at/deleted_at/is_locked/unlock_at/is_encrypted/parent_id/is_view_once`. **Нет**: `user_id/text/is_read/media_url/encryption_metadata/inline_keyboard` |
| `profiles` | есть `username/full_name/avatar_url/cover_url/bio/birthday/status/last_seen/is_premium/public_key/privacy_settings/updated_at`. **Нет** `phone`, `created_at` |
| `chats` | всё нужное есть (`username/is_encrypted/wallpaper_url/settings/last_message_at`) |
| `chat_participants` | `role/is_muted/is_archived/last_read_at/joined_at` — есть |
| `calls` | `caller_id/status/type/chat_id/ended_at/duration` есть |
| **`call_participants`** | **ТАБЛИЦЫ НЕТ (404)** — а клиент в неё пишет (`store/useCallStore.ts:73,113`, `app/call/incoming.tsx:136`) |
| **`push_tokens`** | **ТАБЛИЦЫ НЕТ (404)** — push-уведомления невозможны (`hooks/usePushNotifications.ts`, `store/useAuthStore.ts:179`) |
| Storage bucket `chat-media` | **существует** (проверено через публичный object-эндпоинт: «Object not found», а не «Bucket not found»). Прежний вывод «бакета нет» был **ложной тревогой**: скрипт `verify-supabase-chat-schema.ps1` спрашивал админский эндпоинт `/storage/v1/bucket/{id}` публичным ключом и считал любой не-2xx ответ отсутствием бакета. Скрипт переписан |
| Storage buckets `avatars`, `covers`, `project-files` | **НЕТ** → не работают смена аватара/обложки и загрузка файлов проекта |
| `voice_rooms` | есть `access_code/is_private`; проверка кода — только на клиенте (`app/(tabs)/voice.tsx:161-172`) |
| `workflow_runs` | есть, **нет** `output`; `bots` — нет `api_token`, `industry` |
| `user_sessions` | таблица есть (клиент её не использует; `device_name` отсутствует) |
| `chat_invites`, `polls` | таблицы есть, **в коде не используются вообще** |
| `message_reactions` | нет (удалена; клиент хранит реакции в JSONB `messages.reactions`) |

### 3.2 RPC, которые вызывает клиент

`create_dm_chat`, `create_group_chat`, `join_chat_by_invite`, `create_project_with_owner`,
`touch_last_seen` — **все существуют на сервере** (проверены 401 для anon = корректный REVOKE).

`send_message`, `forward_messages`, `clear_chat_history`, `delete_chat`, `create_chat_invite`,
`register_session`, `revoke_session`, `clean_expired_messages` — **в коде не вызываются**,
и в клиенте нет ни одной ссылки на них. ROADMAP обещает эти функции — их нет.

### 3.3 Расхождение «локальные SQL ↔ прод-база» — двустороннее

- На сервере есть то, чего **нет в локальных миграциях**: `chat_invites`, `polls`, `user_sessions`,
  `chat_folders`, `is_archived`, вероятно миграции серии `202608010001…005` (упомянуты в ROADMAP, файлов нет).
- В локальных файлах есть то, что **создаёт конфликты**: `messages` не создаётся ни одной миграцией
  (только `init.sql:94` и `schema.sql:39` — взаимно несовместимые); `bots` создаётся трижды
  (`202607070001:3`, `bots_features.sql:6`, `schema.sql:236`); `projects_and_tasks.sql` и
  `projects_and_tasks_v2.sql` создают одни и те же таблицы дважды; `message_reactions` — трижды + `DROP TABLE`.
- RLS-проблемы в локальных файлах: рекурсия в `chat_participants` (`schema.sql:86-93`) и
  `call_participants` (`calls.sql:68-80`); политики `USING(true)` для роли `public/anon`
  (`schema.sql:60`, `superapp_features.sql:71-84`, `202607080002:24`), которые никто не удаляет;
  **эскалация прав**: `202607210001:129-132` позволяет любому участнику выставить себе `role='admin'`
  (проверка `WITH CHECK` не смотрит на `role`), после чего он может удалять чат и выгонять людей.

**Вывод:** локальные SQL-файлы нельзя считать источником истины. Любую новую миграцию надо писать
идемпотентно и проверять на прод-базе.

---

## 4. Критические дефекты клиента (P0)

Все ссылки проверены чтением кода.

| № | Дефект | Файл:строка |
|---|---|---|
| 1 | Медиа: причина сбоя — не бакет `chat-media` (он есть), а отсутствие бакетов `avatars`/`covers`/`project-files` и политик; проверить путь upload/политики после репаира | `lib/chatMedia.ts:11,43-48`; `hooks/useImageUpload.ts:25` |
| 2 | `processQueue`: нет ветвей `send_gif/edit/delete`, `case 'send_image'` — пустой `break` → мутация в очереди зависает навсегда (без инкремента retries) | `store/useChatStore.ts:1115-1126` |
| 3 | Очередь запускается только на переходе offline→online. При старте приложения с `isOnline=true` она не проигрывается вовсе | `store/useChatStore.ts:1032-1038`; `app/_layout.tsx:93-101` |
| 4 | Постоянная ошибка отправки текста → сообщение **молча удаляется**, пользователь не уведомлён | `store/useChatStore.ts:680-684, 936-939` |
| 5 | Реакции: read-modify-write JSONB без транзакции и без обработки ошибок → потеря реакций при гонке; realtime UPDATE не обновляет `reactions` | `store/useChatStore.ts:218-286, 997-1002` |
| 6 | Realtime: один канал `public:messages` без фильтра, нет обработки `CHANNEL_ERROR/TIMED_OUT/CLOSED`, нет ресинка; свои сообщения с другого устройства игнорируются; UPDATE переносит только текст; DELETE сканирует все чаты | `store/useChatStore.ts:942-1022` |
| 7 | Идемпотентность сломана: частичный уникальный индекс + `onConflict: 'sender_id,client_message_id'` → PostgREST не может вывести индекс (42P10); клиент глушит ошибку и вставляет без `client_message_id` → дубли | `supabase/migrations/202609200002:37-39`; `store/useChatStore.ts:586-622` |
| 8 | Нет пагинации истории (грузится вся переписка), нет read-статусов, `unreadCount` не ведётся | `store/useChatStore.ts:472-559`; `app/chat/[id].tsx:876-999` |
| 9 | Закреплённые сообщения — только локальный стейт (теряются при выходе, нет сервера) | `app/chat/[id].tsx:116` |
| 10 | Пересылка вложений и хроно-сообщения — прямой `insert` без `client_message_id` и без очереди | `app/chat/[id].tsx:499-509, 551-563` |
| 11 | Звонки упираются в отсутствующую `call_participants` | `store/useCallStore.ts:73,113` |
| 12 | Push невозможны: таблицы `push_tokens` нет; edge-функция `send-notification:121,194` пишет в неё | `hooks/usePushNotifications.ts:99-117` |
| 13 | `AsyncStorage.clear()` в «Продвинутых настройках» уничтожает сессию и кэш | `app/settings/advanced.tsx:37` |
| 14 | Нет git-репозитория: `.git` содержит только `mimocode-project-id`. Нет истории, нет отката | корень проекта |

---

## 5. Важные дефекты (P1)

1. **Безопасность edge-функций**: `livekit-token` не проверяет членство в чате (`supabase/functions/livekit-token/index.ts`);
   `auto-delete-inactive` проверяет `CRON_SECRET` только если он задан; `ai-chat` передаёт API-ключ в query-строке;
   `jira-webhook`/`linear-webhook` физически не работают (`.send()` без `.subscribe()` + дефолтный JWT-гейт).
2. **Голосовые комнаты**: `access_code` и `is_private` проверяются только на клиенте → защита обходится.
3. **E2EE**: в UI есть «секретные чаты», но нет управления ключами между устройствами, проверки собеседника
   и рековери. Заявлять E2EE нельзя (см. `THREAT_MODEL.md`).
4. **Профили**: SELECT-политика отдаёт `authenticated` (а на некоторых путях и `anon`) все поля,
   включая `phone/public_key/privacy_settings`.
5. **Политики для роли `public` (охватывает и `anon`)**: `polls` и `poll_options` имеют SELECT `USING (true)` —
   анонимный клиент читает все опросы всех чатов; `stories` («Users can view all stories») — тоже `true`.
   `sticker_packs`/`stickers`/`wallpapers` — вероятно, задумано публичными. На каждую таблицу
   сосуществуют два поколения политик (OR-объединение) — логику не ломает, но затрудняет аудит.
6. **Тихие ошибки в UI**: `register.tsx:84-86` и `edit-profile.tsx:75-77` — пустой `catch {}` при проверке username;
   `sessions.tsx:24` — `.catch(() => setLoading(false))`; список звонков при отсутствии таблицы молча пустой
   (`app/(tabs)/calls.tsx:138-144`).
7. **Документация врёт**: `ROADMAP.md` описывает продукт «ChatPay» и функции, которых в коде нет
   (архив чатов, `forward_messages`, автоудаление, озвучка, рабочие invite-ссылки, «Избранное»).
   `QA_MATRIX.md` фиксирует, что двухаккаунтный smoke не проводился ни разу.

---

## 6. Предлагаемый порядок работ

### Фаза 0. «Фундамент» — ВЫПОЛНЕНО ✅ (18.10.2026)

1. ✅ **Git-снимок**: коммит `49d41ad`, тег `pre-fix-2026-10-18`, рабочее дерево чистое.
2. ✅ **Миграция-репаир** `supabase/migrations/202610180001_core_repair.sql` **применена на прод**
   (`ksbdutksktiwibwmllfx`, через Management API). Проверено админ-запросом на живой базе:
   - бакеты: `chat-media`/`avatars`/`covers` — public, `project-files` — private;
   - таблицы `push_tokens`, `call_participants` созданы; `profiles.phone` добавлена;
   - `calls`-политики переопределены (принимающая сторона может ответить);
   - вместо частичного индекса создан полный уникальный `messages_sender_client_message_id_key`
     (PostgREST теперь выводит `onConflict`; дублей в данных не было);
   - Realtime: `messages`/`calls`/`call_participants` в публикации + `REPLICA IDENTITY FULL`;
   - триггер `chat_participants_role_guard` (запрет самоповышения до админа);
   - хелперы `is_project_member` / `can_access_call`.
3. ✅ **Побочно закрыта дыра**: удалены легаси-политики `Authenticated users can upload/view`
   (роль `public`, вставка в `chat-media` без проверки папки — обходила папочные политики).
4. ✅ **Скрипт проверки** `scripts/verify-supabase-chat-schema.ps1`: 0 проблем.
   `project-files` приватный — проверяется секретным ключом, если он есть в `.env`, иначе честный SKIP.

### Фаза 1. Ядро чата — ВЫПОЛНЕНО ✅ (18.10.2026)

4. ✅ **`processQueue` переписан**: полный `switch` (`send_message/send_encrypted/send_media/send_image/send_gif/edit/delete/reaction_add/reaction_remove`),
   `default` с предупреждением, экспоненциальный backoff (5s → 5min), лимит 5 попыток, затем видимый статус «не отправлено».
   Запуск: при старте приложения, после возврата из фона, по таймеру 30 с и при восстановлении сети.
5. ✅ **Молчаливое удаление убрано**: при постоянной ошибке текстовое/шифрованное сообщение остаётся в чате
   со статусом `failed`, текстом ошибки (`sendError`) и данными для повтора (`__retryInput`).
   Кнопка «Повторить» работает для текста, шифрованных сообщений и медиа (`retryMessage`).
6. ✅ **Идемпотентность**: полный уникальный индекс (Фаза 0) + `upsert(onConflict: sender_id,client_message_id)`
   во всех путях отправки, включая хроно-сообщения.
7. ✅ **Realtime**: обработка `SUBSCRIBED/CHANNEL_ERROR/TIMED_OUT/CLOSED` с реконнектом (2s → 30s);
   `UPDATE` применяет `reactions/metadata/edited_at/deleted_at`; `DELETE` использует `chat_id` из
   `REPLICA IDENTITY FULL`; свои сообщения с другого устройства больше не игнорируются;
   дедупликация по `client_message_id` исключает двойное отображение.
8. ✅ **Реакции**: новый идемпотентный RPC `set_reaction(message_id, emoji, add)` (SECURITY DEFINER,
   проверка членства в чате) возвращает атомарное состояние; офлайн-мутации реакций попадают в очередь.
9. ✅ **Пагинация и прочтения**: последние 50 сообщений + `loadOlderMessages` при скролле вверх;
   `markChatRead` (RPC уже был на сервере) + `get_chat_unread_counts()` (новая функция) +
   live-инкремент бейджей; прочтение отмечается только когда экран в фокусе.
10. ✅ **Закрепы на сервере**: `chats.pinned_message_id` + `pinMessage`; баннер и действия закрепа
    синхронизируются через БД, а не живут в локальном состоянии экрана.

Дополнительно закрыто в тот же день (по итогам живого UI E2E):

11. ✅ **Офлайн-потеря сообщений**: `sendMessage`/медиа/шифрованные больше не вызывают сетевой
    `auth.getUser()` до постановки в очередь. Пользователь берётся из локальной сессии
    (`getChatUserId`), поэтому при недоступной сети сообщение остаётся в чате со статусом
    «Отправка…», попадает в `pendingMutations` и досылается автоматически. Проверено: офлайн →
    очередь → восстановление сети → ровно одна строка в БД, UI без «Отправка…».
12. ✅ **Потерянный ответ сервера**: повторный `upsert` по `client_message_id` возвращает уже
    созданную строку; `reconcileSentMessage` схлопывает optimistic-копию. Проверено: сервер
    сохранил сообщение, клиент счёл запрос упавшим, повтор создал 0 дублей (1 строка, 1 пузырь).
13. ✅ **Storage 503 `DatabaseInvalidObjectDefinition`**: причина — рекурсия RLS между
    `projects` и `project_members`, которую вызывала политика `storage.objects`
    «project members read files». Миграция `202610180005_fix_project_rls_recursion.sql`:
    SECURITY DEFINER-хелперы `is_project_member`/`is_project_owner`, переписаны SELECT-политики,
    удалена дублирующая сломанная политика. Проверено: upload/list/upsert/delete — 200,
    отправка фото из UI в `chat-media` работает end-to-end.
14. ✅ **Realtime-реакции**: добавление реакции другим пользователем обновляет счётчик в UI,
    снятие — убирает; прочтение (`last_read_at`) и закреп/открепление проверены на живой БД.

Осталось в рамках Фазы 1 (следующая итерация): полный ресинк пропущенных сообщений по курсору после
долгого офлайна (сейчас Realtime догоняет только новые события, а история перечитывается при открытии чата);
офлайн-очередь для пересылки вложений и хроно-сообщений (ошибка уже видна пользователю, но авто-повтора нет);
tie-break пагинации при одинаковом `created_at`.

### Фаза 2. Звонки и уведомления — ВЫПОЛНЕНО ✅ (18.10.2026)

15. ✅ **`livekit-token` закрыт**: JWT-аутентификация, `roomName` только `[a-zA-Z0-9_-]`, токен выдаётся
    лишь на реальный звонок (`room_name` + статус `ringing/active` + членство в чате) или на активную
    `voice_rooms` (private — по коду доступа либо создателю). Имя участника берётся из `profiles`,
    а не из тела запроса. Добавлен `healthcheck` для диагностики. Задеплоено.
    Проверено: без auth → 401, случайная комната → 403, участник чата → 200, закрытая комната с
    неверным кодом → 403, с верным → 200, создатель без кода → 200.
16. ✅ **`send-notification` переписан**: `senderId` обязан совпадать с JWT; для `type=message`
    проверяются `messageId`, чат, автор и `deleted_at`; для `type=call` — `callId`, чат, звонящий и
    статус `ringing`. Текст и медиа берутся из БД, а не из тела. Учитываются
    `profiles.ui_preferences`: `pushNotifications`, `messagePreview`, `messageSounds`.
    Невалидные токены деактивируются по тикетам Expo. Задеплоено.
17. ✅ **Настройки уведомлений на сервере**: `lib/notificationPreferences.ts` мержит четыре тумблера
    в `profiles.ui_preferences`; `useSettingsStore.setSetting` синхронизирует их, `usePushNotifications`
    при выключении push деактивирует токены. Проверено через UI: тумблеры push/preview меняют
    `ui_preferences`, серверная фильтрация отключает отправку.
18. ✅ **Push о звонке и маршрутизация**: `startCall` после создания звонка вызывает
    `send-notification type=call`; payload содержит `callId/roomName/isVideo/senderName`; тап по
    уведомлению открывает экран входящего, а не чат.
19. ✅ **Холодный старт входящего**: экран входящего сам загружает звонок по `callId`, не полагаясь
    на уже полученный realtime-список; `acceptCall` возвращает настоящий `room_name`, идемпотентно
    создаёт `call_participants` и выставляет `active`. Realtime-подписка догоняет звонки, начавшиеся
    до входа в приложение.
20. ✅ **Защита от «призрачных» звонков**: звонки старше 90 секунд не показываются как входящие;
    если никто не ответил, через 60 секунд звонок завершается со статусом `missed`; повторный
    звонок в чат с активным/свежим звонком блокируется; при уходе с экрана звонка строка закрывается.
21. ✅ **Голосовые комнаты**: код доступа передаётся в `livekit-token`; диагностика в
    `settings/audio-video` использует `healthcheck`, а не фиктивную комнату.
22. ✅ **Гигиена**: удалён циклический импорт `useChatStore ↔ useAuthStore` (динамический импорт в
    `getChatUserId`); `jira-webhook`/`linear-webhook` передеплоены с `--no-verify-jwt` и проверкой
    `x-webhook-secret` — анонимные запросы теперь получают 401.

E2E: входящий видеозвонок Alice → Bob пришёл через realtime, экран входящего открылся, accept
создал участника и перевёл звонок в `active`, `livekit-token` вернул 200, LiveKit WebSocket
подключился (101). Тестовый браузер запретил микрофон — экран показал понятную ошибку и кнопки
«Повторить»/«Завершить»; завершение записало `ended` и duration = 34 с. Backend: 23 проверки
(членство, роли, коды, контракты push, prefs) + ручная проверка очистки.

Осталось: реальная доставка push требует физического устройства, APNs/FCM-секретов и корректного
`EXPO_PUBLIC_EAS_PROJECT_ID` (web получает «No push tokens found»); двустороннее аудио/видео и
качество связи — только на двух реальных устройствах. Для Jira/Linear нужно задать
`JIRA_WEBHOOK_SECRET`/`LINEAR_WEBHOOK_SECRET`, иначе вебхуки закрыты (401 by design).

### Фаза 3. Настройки и обещания UI

14. ✅ **Список активных сессий**: `lib/sessionRegistry.ts` регистрирует текущее устройство в `user_sessions` при старте,
    экран `settings/sessions` показывает реальные записи (`Web • Chrome`, email, «Активно: только что»),
    «Завершить другие» вызывает Supabase `signOut({ scope: 'others' })` и `revoke_session`. Ошибки RPC
    считаются явно и показываются как частичный результат; добавлена идемпотентная миграция
    `202610190002_user_sessions.sql` (таблица, RLS, оба RPC, запрет прямых записей для клиента).
15. ✅ **Мёртвые тумблеры**: удалены `lowPowerMode`, `animatedBackgrounds`, `compactMode`, `mediaAutoplay`;
    `microphoneEnabled`, `cameraEnabled`, `noiseSuppression`, `hdVideo`, `dataSaver` подключены к LiveKit capture;
    `dataSaver` имеет приоритет над HD и снижает разрешение звонка; echo cancellation/AGC не отключаются
    вместе с шумоподавлением; `dataSaver`/автозагрузка скрывают входящие медиа до нажатия, но не скрывают
    собственные отправленные файлы и не ломают web, где тип сети неизвестен.
16. ✅ **Приватность lastSeen**: `get_presence_visibility(user_ids)` (SECURITY DEFINER, миграция
    `202610190001_presence_visibility.sql`) проверяет `all/contacts/none` по контактам **владельца профиля**;
    чат-лист, заголовок чата и `UserProfileSheet` используют результат RPC. С 19.10.2026 это уже не только
    UI-граница: миграция `202610190003_profile_presence_hardening.sql` отозвала у `anon/authenticated`
    табличные `SELECT/UPDATE` на `profiles` и выдала явные права на безопасные колонки. `status/last_seen`
    доступны только через `get_presence(user_ids)`, который возвращает `NULL`-детали при `none/contacts` без
    разрешения. Проверено под JWT Bob: прямой `select=status,last_seen` → 403, прямой `PATCH status` → 403,
    `none` → `can_see=false` и `NULL`, `all` → значения, anon RPC → 401.
17. ✅ **Сброс, QR и язык**: безопасный сброс в `advanced.tsx` больше не вызывает `AsyncStorage.clear()` и не
    разлогинивает; сбрасываются настройки, тема ставится `system`, интерфейс переключается на язык устройства,
    PIN-хеш удаляется через `clearPin()`, notification-prefs зеркалятся на сервер, ошибка синхронизации
    показывается как «Готово (частично)». QR использует `messengerapp://user/<username>`, Share имеет
    web-fallback и копирует ссылку при ошибке нативного Share; при отсутствии username QR/ссылка блокируются.
    Route `app/user/[username].tsx` больше не декодирует параметр повторно и ловит ошибки, не оставляя спиннер.
18. ✅ **Screen share**: route-параметр `screenShare=true` не запускает демонстрацию, если настройка выключена;
    кнопка остановки остаётся видимой, если шаринг уже начался; вход из `WidgetsPanel` скрыт при выключенной
    настройке. Это закрывает захват экрана без явного разрешения пользователя.

E2E Phase 3 (Expo web, QA Alice/Bob):

- `microphoneEnabled=false` и `cameraEnabled=false` сохранились в `messenger-settings`; видеозвонок подключился
  без запроса микрофона, ошибки доступа не было, кнопка screen share отсутствовала (default `screenSharing=false`).
- Завершение непринятого звонка записало `status=missed`, `duration=0`; после фикса `endCall` также закрывает
  `call_participants.left_at`. Тестовый звонок удалён.
- Безопасный сброс: `messenger-settings` удалён, значения вернулись к default, тема `system`, пользователь остался
  в аккаунте после reload; серверные `profiles.ui_preferences` получили default notification flags.
- QR: профиль Bob отображается как `@qa.bob.mvdprlog`; при отсутствии `navigator.share` кнопка «Поделиться»
  копирует ссылку и показывает понятное сообщение. Cold-load QR теперь показывает «Загрузка профиля…» вместо
  временного `User`.
- Ранее проверены: переключение языка en/ru, реальные сессии, скрытие last seen, deep link
  `/user/qa.alice.mvdprlog` → DM, media data saver (картинка скрыта до tap), отправка/редактирование/reply/delete.

Пост-ревью Phase 3 (19.10.2026):

- Presence RPC применён на прод и проверен под JWT Bob: Alice `lastSeen=none` → `can_see=false`;
  `contacts` без контакта владельца → скрыто; после контакта Alice → Bob → «В сети»; настройки Alice
  восстановлены (`all`, `offline`), тестовый контакт удалён.
- Presence hardening (19.10.2026): миграция `202610190003_profile_presence_hardening.sql` применена на прод.
  Проверено: `profiles?select=status,last_seen` → 403, `PATCH {status}` → 403, safe-column select → 200,
  `get_presence` для `none` → `can_see=false` + `NULL`, для `all` → значения, anon → 401. Клиентские
  `select('*')`/`profiles(*)` заменены явными безопасными колонками; чат-лист, заголовок, профиль и
  создание группы загружаются после миграции. В UI проверено: при `none` и заголовок DM, и
  `UserProfileSheet` показывают «активность скрыта»; после возврата `all` — «был(а) 1 мин. назад».
- Presence heartbeat (19.10.2026): миграция `202610190004_presence_heartbeat.sql` применена на прод.
  `presence_heartbeat` обновляет `status/last_seen` и активную запись устройства; `get_presence` считает
  пользователя online только при heartbeat свежее 2 минут; `mark_presence_offline` вызывается при уходе
  в фон/выходе и не гасит аккаунт, если другое устройство было активно в последние 2 минуты. Клиент
  отправляет heartbeat раз в 60 секунд и обновляет online-точки через `refreshPresence` без перезагрузки
  списка. Проверено под JWT: heartbeat → `online`, `last_seen` 3 минуты назад → `offline`, offline-RPC →
  `offline`, anon heartbeat → 401, второе активное устройство удерживает `online`. QA-аккаунты возвращены
  в `offline`, `lastSeen=all`.
  `npm run typecheck` проходит.
- Сессии: `register_session`/`revoke_session` пересозданы идемпотентной миграцией; прямой INSERT/UPDATE/DELETE
  для `anon/authenticated` закрыт. Фиктивная вторая сессия появилась в списке, «Завершить другие» отозвала её
  (`revoked_at` заполнен), текущая осталась активной; тестовая строка удалена.
- Безопасный сброс: после подтверждения `messenger-settings` пересоздан с defaults, `user-language` удалён,
  PIN-флаг и хеш очищены, пользователь остался в аккаунте, серверные notification flags = true.
- QR без username: экран блокирует QR/Share и предлагает открыть профиль; username Bob восстановлен.
- Deep link `/user/qa.alice.mvdprlog` после удаления двойного `decodeURIComponent` открывает тот же DM.
- Галерея профиля: soft-deleted изображение не попадает в сетку и счётчик (проверено временной строкой,
  затем удалено); overlay открывается и закрывается.
- `npm run typecheck` проходит.

### Фаза 4. Продукт

19. ✅ **Вкладка «Медиа» в профиле**: сетка реальных вложений из `messages` (`image/video/file`, последние 12,
    `deleted_at IS NULL`), имя файла из `metadata`; клик открывает overlay, для web — на весь экран, закрытие
    по кнопке. Проверено на Bob: одно изображение открывается/закрывается; временное soft-deleted изображение
    не попало в сетку и в счётчик, затем удалено.
20. ✅ **Проекты**: фейковый календарь удалён из `ALL_WIDGET_TYPES`, рендера и модалки интеграций
    (`IntegrationsModal`); Google Drive больше не сохраняется под несуществующим ключом `gdrive`, а использует
    реальный `drive`. GitHub-виджет больше не рисует выдуманные PR/коммиты, а показывает реальный статус
    интеграции и ведёт на `/github` (подключение или настоящий экран). Jira/Drive используют реальные
    задачи/файлы проекта. Панель инструментов теперь рендерит `enabledWidgets` проекта, а не устаревший
    глобальный список `widgets` (из-за этого GitHub/Drive раньше не появлялись даже после включения);
    перестановка панелей сохраняется в `project_preferences`. Проверено на QA-проекте: панель GitHub
    появилась, кнопка «Подключить GitHub» открыла реальный `/github`; проект удалён после проверки.
21. ✅ **Premium удалён**: экрана и CTA больше нет, потому что платёжный провайдер не подключён. Это честнее
    «чекаута», который всё равно не может списать деньги. Существующий флаг `isPremium` остаётся только для
    отображения статуса уже помеченных аккаунтов; новых покупок нет.
22. ✅ **Гигиена репозитория приложения**: `data/mockData.ts` и `data/index.ts` удалены; `supabase/schema.sql`
    заменён указателем на миграции; актуальные миграции `202610190001`/`202610190002` добавлены. Корневые
    `ROADMAP.md`, `xcx/` и APK находятся вне git-репозитория `messenger-app` и не влияют на сборку; их удаление —
    отдельное решение владельца рабочей папки.

---

## 7. Что нужно от владельца проекта

1. ✅ **Доступ к Supabase получен** (PAT), миграция применена. Если снова понадобится DDL —
   сгенерировать новый токен на https://supabase.com/dashboard/account/tokens.
2. Решение по `chat-media` принято: **публичный** bucket (как в текущем клиенте). Для `project-files`
   оставлен приватный доступ через signed URL.
3. **Тестовые аккаунты** (2 шт.) для сквозных проверок и устройство/эмулятор для Android-QA.
4. ✅ **Git-репозиторий** инициализирован (внутри `messenger-app`), снимок и тег сделаны.
5. ✅ Подтверждение приоритета: сначала Фаза 1 (стабильность чата), затем продуктовые фичи.

---

## 8. Остаточные ограничения после завершения

1. **Реальный push** требует FCM/APNs-ключей и физических устройств; web получает только диагностическое
   «No push tokens found». Код и серверные prefs готовы, доставка не может быть проверена в этой среде.
   ✅ **19.10.2026 push-код доведён до готовности**: в `app.json` подключён `expo-notifications`,
   project ID берётся из `extra.eas.projectId`, Edge Function `send-notification` (version 5) отклоняет
   клиентский `type=system`, проверяет ошибки Expo и корректно считает доставленные уведомления.
   Проверены `401` без JWT, `400` для `system` и сообщения без `messageId`, `200 No push tokens found`
   для валидного сообщения. Точные шаги для FCM/APNs — в `PUSH_SETUP.md`.
2. **Двусторонний аудио/видеозвонок** требует второго реального устройства/аккаунта; в браузере проверены
   создание звонка, токен, настройки capture, screen-share gating, завершение и missed-lifecycle.
3. ✅ **Приватность `lastSeen` закрыта на уровне БД** (19.10.2026): прямые `SELECT/UPDATE` на
   `profiles.status/last_seen` для `anon/authenticated` отозваны, безопасные колонки выданы явно,
   presence отдаётся только через `get_presence`. ✅ **Online heartbeat добавлен**: активное приложение
   продлевает присутствие раз в минуту, сервер считает пользователя offline после 2 минут без heartbeat;
   фон/выход вызывают `mark_presence_offline`, при нескольких устройствах аккаунт остаётся online.
   Остаточное ограничение: старые сборки, которые делают `select('*')` из `profiles`, получат 403 и должны
   быть обновлены; текущая сборка обновлена. Принудительно убитое приложение без фонового события станет
   offline только по 2-минутному таймауту.
4. **Jira/Linear webhooks** закрыты по умолчанию и не работают без `JIRA_WEBHOOK_SECRET` /
   `LINEAR_WEBHOOK_SECRET`; это корректное безопасное поведение, а не ошибка сборки.
   ✅ **19.10.2026** функции переведены на штатные подписи: Jira `X-Hub-Signature`, Linear
   `Linear-Signature`; classic Jira webhook может использовать `?secret=`. HMAC, отказ при неверной
   подписи и Realtime broadcast проверены с временными секретами, затем секреты удалены. Инструкция:
   `INTEGRATIONS_SETUP.md`.
5. **`chat-media` остаётся публичным** bucket по решению владельца; ссылки на вложения не подписываются.
6. Корневые `ROADMAP.md`, `xcx/` и APK не входят в git `messenger-app`; аудит приложения их не
   удаляет, чтобы не трогать файлы вне репозитория.
7. **PAT Supabase** использован для миграций и проверок; его нужно отозвать в dashboard
   (https://supabase.com/dashboard/account/tokens) после завершения работ. В файлы он не записан.
8. ✅ **21.10.2026 preview APK собран на EAS**: build `e8267e44-8908-4b12-98bc-2be601b7ed4b`,
   версия `1.1.0`, versionCode `2`, commit `5c548d9`. Сборка включает push/release config, но не
   последующие webhook/tasks изменения (`706313c`); для финального релиза нужна пересборка из `HEAD`.
9. ⚠️ **История миграций в production неполная**: `supabase_migrations.schema_migrations` содержит
   только старые CLI-записи и не перечисляет `202610190001`–`202610190004` (они применены SQL-ом).
   Не запускать `supabase db push` без сверки; новые миграции идемпотентны, но старые локальные файлы
   могут быть destructive.
