# Messenger — Sprint 0: фактический аудит

Дата аудита: 20.09.2026

## 1. Baseline

- Рабочий проект: `messenger-app`.
- Последний Git commit до текущего аудита: `1828f2b`.
- Рабочее дерево сильно изменено: есть множество пользовательских `M/D/??` изменений. История и незакоммиченные изменения считаются пользовательскими; массовая очистка запрещена.
- Клиент: React Native 0.86.3, Expo SDK 57, Expo Router, Zustand.
- Backend: Supabase Auth/Postgres/Realtime/Storage/Edge Functions.
- Звонки: LiveKit/WebRTC слой.
- Android release APK 1.1.0 уже собирался ранее; web export и `npm run typecheck` проходят.
- Текущий release APK собран только для `arm64-v8a`; это снижает размер, но требует отдельного решения по поддержке старых 32-bit устройств.
- Supabase CLI не имеет активной авторизации в этом окружении, поэтому применённость миграций нельзя считать подтверждённой по локальным файлам.

## 2. Реальные маршруты

Есть маршруты для:

- регистрации, входа, onboarding и MFA;
- чатов, отдельного чата и создания группы;
- звонков и входящего звонка;
- голосовых комнат;
- профиля и настроек;
- блокировок, сессий, 2FA, PIN, приватности и audio/video;
- каналов/проектных/AI/integration/workflow экранов в разной степени готовности.

Наличие route не считается доказательством рабочего backend-сценария.

## 3. Что уже работает или частично работает

### Авторизация

- Email/password flow существует.
- MFA, reset password, sessions и app lock имеют UI.
- Реальные provider-конфигурации и end-to-end проверка Google/passkey не подтверждены.

### Личные чаты

- Список чатов загружается из Supabase через `chat_participants` и `chats`.
- Есть глобальный поиск профилей и групп.
- Создание DM вынесено в `create_dm_chat` RPC.
- Есть загрузка истории сообщений.
- Есть optimistic text send, realtime подписка, редактирование, удаление, reply и реакции на уровне UI/store.
- Есть локальное состояние Zustand/AsyncStorage.

### Группы

- UI создания группы существует.
- Создание выполняется через `create_group_chat` RPC.
- Есть базовые роли и настройки ограничения отправки.
- Нет полноценной модели topics, журнала модерации, invite approval и community-контейнера.

### Медиа

- UI attachment menu содержит фото, файл, GIF и sticker maker.
- Нативный upload уже исправлен на передачу base64-decoded ArrayBuffer вместо `new Blob([ArrayBuffer])`.
- `chat-media` migration существует локально.
- Ранее удалённый Storage endpoint отвечал `Bucket not found`; применение migration в проекте не подтверждено.

### Звонки/комнаты

- UI звонка и голосовых комнат существует.
- LiveKit/WebRTC hook имеет connection/reconnect состояния.
- Реальный звонок между двумя устройствами не был подтверждён в этом audit cycle.

## 4. Критические расхождения

### 4.1 Модель сообщений

Старые schema/init-файлы используют `messages.user_id` и `messages.text`, а актуальный клиент и новые migrations используют `messages.sender_id` и `messages.content`. Клиент также ожидает `type`, `metadata`, `reactions`, `is_locked`, `unlock_at`, `is_encrypted`.

Риск: fresh database, частично обновлённый database и production database могут иметь разные наборы колонок. Нужен единый canonical schema и проверка миграций на fresh/existing базе.

### 4.2 Offline/outbox

- Text send имеет очередь `pendingMutations`.
- Network status подключён через `expo-network`.
- Media mutation types объявлены, но `processQueue` для `send_image` содержит `break` без отправки.
- Photo/file/voice/GIF в `app/chat/[id].tsx` выполняют прямой upload и прямой insert, обходя общую очередь.
- Нет `client_message_id` с уникальным ограничением, поэтому timeout после успешного server insert может создать дубль при retry.

### 4.3 Storage

- Клиент ожидает public bucket `chat-media`.
- В проекте есть несколько migration-источников, создающих bucket и policies.
- Применённость последней migration к удалённому проекту не подтверждена.
- Публичный bucket требует отдельного решения по приватности: URL вложения нельзя считать защищённым только потому, что строка сообщения скрыта RLS.

### 4.4 Realtime

- Используется единый канал `public:messages` без server-side filter по chat.
- Текущий пользователь пропускается по `sender_id`, а optimistic message остаётся локально.
- Нет явной deduplication по `client_message_id`.
- UPDATE обрабатывает в основном текст/status и не обновляет все metadata/type-поля.
- DELETE удаляет сообщение из локального списка без политики soft-delete/placeholder.

### 4.5 Реакции

- Клиент делает read-modify-write JSONB `reactions`.
- Такая запись подвержена race condition при двух реакциях одновременно.
- В старых migrations также присутствовала отдельная `message_reactions` модель, которая позже удаляется одной из migrations. Нужно выбрать одну canonical модель.

### 4.6 Security

- Есть RLS migrations и SECURITY DEFINER helpers.
- Есть клиентское шифрование, но это не доказательство полноценного E2EE: нет завершённой проверки ключей, multi-device key management, recovery и независимого security review.
- Профили доступны authenticated users широко; нужно отделить обязательные поля для поиска от приватных полей.
- Нельзя публиковать обещание «end-to-end encrypted» до завершения threat model.

## 5. P0 backlog по фактам

1. Canonical message schema и migration validation.
2. `client_message_id`/idempotent insert.
3. Единая outbox для text/image/file/voice/GIF/sticker.
4. Реальное подтверждение `chat-media` bucket и policies.
5. Единая обработка upload progress/cancel/retry.
6. Realtime deduplication и обработка UPDATE/DELETE.
7. Обязательные error/empty/offline states.
8. E2E smoke для двух пользователей.
9. Групповые permission checks на server boundary.
10. Versioned release и changelog только после проверки.

## 6. P1 backlog

- заметный единый glass design system на всех главных экранах;
- topics, moderation log, invites и community;
- channels с комментариями, ролями, scheduling и analytics;
- polls, events, checklist и collaborative notes;
- gallery/files/links view;
- app lock, session security, 2FA/passkeys hardening;
- multi-device sync и безопасный локальный cache;
- call/voice-room smoke matrix.

## 7. P2 backlog

- offline transport abstraction implementation;
- Bluetooth/Wi-Fi Direct/модемный mesh;
- mini apps marketplace;
- payments and creator monetization;
- advanced AI.

## 8. Главный вывод

Следующим шагом нельзя начинать с нового визуального слоя. Сначала нужно довести до конца вертикальный сценарий `auth → DM → text → photo/file/voice → restart → offline queue → reconnect`, потому что именно на этом базовом сценарии сейчас обнаружены разрозненные реализации и неподтверждённая серверная конфигурация.
