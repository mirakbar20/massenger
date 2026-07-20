# Security notes

## Секреты, которые попали в git-историю — ротировать

Эти значения были закоммичены в репозиторий, поэтому они присутствуют в истории git
даже после удаления из рабочего дерева. **Удаления из файлов недостаточно — их нужно
ротировать (перевыпустить) на стороне провайдера.**

| Секрет | Где был | Действие |
|--------|---------|----------|
| GIPHY API key (`0M4YLOtmx3Kne…`) | `eas.json` | Перевыпустить на dashboard.giphy.com, новый хранить как EAS secret / `.env`, не коммитить |
| LiveKit URL/ключи | `eas.json`, LiveKit Cloud | URL сам по себе не секрет; **API key/secret** LiveKit хранить только в Supabase Edge Function secrets (`LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`) |
| Supabase `.temp/` (pooler-url, project-ref) | `supabase/.temp/` | Удалено из отслеживания (`.gitignore`). Pooler-url содержит хост БД — не критично, но не публиковать |

Supabase **publishable (anon) key** — публичный по дизайну, ротация не требуется; его безопасность
обеспечивается RLS (см. ниже).

## Как хранить секреты правильно

- **Клиентские** (`EXPO_PUBLIC_*`): попадают в бандл приложения, поэтому там могут быть
  только публичные значения (Supabase anon key, LiveKit URL). Задавать через `.env`
  (локально) и **EAS secrets** (сборки): `eas secret:create --name EXPO_PUBLIC_GIPHY_API_KEY --value ...`.
- **Серверные** (LiveKit secret, Supabase service role, `CRON_SECRET`): только в
  Supabase Edge Function secrets, никогда в клиенте.
- **Gemini/Google API key**: сейчас ключ используется прямо из клиента в
  `app/(tabs)/assistant.tsx` — это утечка ключа. Рекомендуется проксировать запросы к
  Gemini через Edge Function, а ключ хранить как серверный секрет.

## RLS (Row Level Security)

Раньше все основные таблицы имели политику `FOR ALL USING (true)` — любой авторизованный
пользователь мог читать и менять чужие данные. Миграция
`supabase/migrations/202607180001_fix_core_messaging.sql` заменяет их на политики по
членству в чате через `SECURITY DEFINER`-функцию `is_chat_member()` (чтобы избежать
рекурсии `chats ↔ chat_participants`). **Обязательно применить эту миграцию.**

### Вторая миграция безопасности — `202607180002_security_hardening.sql` (ПРИМЕНИТЬ)

Закрывает найденные аудитом дыры:
- **C1** токены ботов (`api_token`) больше не читаются всеми — select только владельцу.
- **C2** `delete_inactive_accounts()` / `get_inactive_accounts_stats()` — `REVOKE` с
  public/anon/authenticated (массовое удаление аккаунтов больше не вызвать из клиента).
- **H2** `project_members` — select только участнику/владельцу проекта.
- **H3** `server_members`/`server_channels`/`stories` — запрет self-elevation и мирового чтения.
- **H6** `chat_participants` INSERT ограничен участниками; создание чатов теперь через
  `create_direct_chat()` / `create_group_chat()` (клиент обновлён).
- **M3** `set_chat_wallpaper()` — проверка членства. **M4** `voice_rooms` update/delete — только создатель.

Edge-функции (задеплоить заново — `supabase functions deploy ...`):
- **H1** `livekit-token` — теперь требует JWT, identity = `user.id` (нельзя выдать себя за другого).
- **M2** `send-notification` — `senderId` берётся из авторизации + проверка членства в чате.
- **H4** `auto-delete-inactive` — fail-closed (без `CRON_SECRET` не запускается).

### Ещё осталось (вторичные фичи / большой blast-radius)
- **H5** Gemini-ключ в клиенте (`assistant.tsx`, `translation.ts`, `projects.tsx`, `useGoogleDriveAPI.ts`) —
  вынести за edge-функцию-прокси.
- **M1** вебхуки `jira`/`linear` — добавить проверку HMAC-подписи.
- **M7** PII профиля (`phone`, `birthday`, `last_seen`) читается всеми — вынести поиск в RPC
  с не-PII колонками, энфорсить `privacy_settings` на уровне БД.
- **M8** токены интеграций в plaintext AsyncStorage → `expo-secure-store`.
- **M9** E2E-ключи в `localStorage` на web → IndexedDB/non-extractable WebCrypto.
