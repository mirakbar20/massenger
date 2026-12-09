# Release checklist — Messenger 1.1.0

Дата: 19.10.2026, обновлено 24.10.2026  
EAS project: `@sasha_80574/messenger-app` (`e08de257-0e11-47c6-aaa9-a1dcebedfef3`)  
App ID: `com.messenger.app`  
Схема: `messengerapp`

## 1. Текущая готовность

- [x] `npm run typecheck` проходит.
- [x] `scripts/verify-supabase-chat-schema.ps1` проходит на production.
- [x] Миграции `202610190001`–`202610190004` применены через SQL.
  ⚠️ `supabase_migrations.schema_migrations` содержит только старые CLI-записи и не перечисляет эти
  четыре миграции. Не запускать `supabase db push` вслепую; либо применять идемпотентный SQL повторно,
  либо сначала сверить историю миграций с production.
- [x] Presence скрывается на уровне БД; heartbeat работает.
- [x] Push-код готов: `expo-notifications` plugin, project ID из `app.json`, Edge Function v5.
- [x] EAS-профили: `preview` (APK), `production` (AAB), `production-apk` (APK).
- [ ] FCM/APNs credentials и физические устройства — см. `PUSH_SETUP.md`.
- [ ] Jira/Linear webhook secrets (код и broadcast проверены, нужны production-секреты).
- [ ] Google API key, если нужен публичный Google Drive.
- [ ] Подписанная production-сборка и store-метаданные.

## 2. Preflight

Выполнить из `messenger-app`:

```text
git status
npm ci
npm run typecheck
npx expo config --type public
powershell -ExecutionPolicy Bypass -File scripts/verify-supabase-chat-schema.ps1
```

Требования:

- рабочее дерево без незакоммиченных изменений;
- `.env` не нужен для EAS: все публичные значения заданы в `eas.json`;
- `EXPO_PUBLIC_GOOGLE_API_KEY` не задан намеренно; добавьте его в `eas.json`, только если нужен Drive без OAuth;
- `chat-media` остаётся public, `project-files` — private.

## 3. Секреты Supabase Edge Functions

Проверить в dashboard → Edge Functions → Secrets:

- `LIVEKIT_URL`
- `LIVEKIT_API_KEY`
- `LIVEKIT_API_SECRET`
- `GOOGLE_API_KEY` или `GEMINI_API_KEY` для AI
- `JIRA_WEBHOOK_SECRET` — если включены Jira webhooks
- `LINEAR_WEBHOOK_SECRET` — если включены Linear webhooks

Jira dynamic webhook подписывает тело через `X-Hub-Signature`; Linear — через `Linear-Signature`.
Classic Jira webhook без подписи должен использовать заголовок x-webhook-secret; секрет в query-string отклоняется.

Секреты не хранить в репозитории и не передавать в чат.

## 4. Push

Полный чек-лист: `PUSH_SETUP.md`.

Минимум для Android:

- [ ] Firebase-проект и `google-services.json`;
- [ ] `android.googleServicesFile` в `app.json`;
- [ ] FCM v1 credentials в EAS;
- [ ] физический Android-девайс;
- [ ] тест сообщения и входящего звонка.

Минимум для iOS:

- [ ] APNs key в EAS;
- [ ] физический iPhone;
- [ ] тест сообщения и входящего звонка.

## 5. Сборки

### Preview APK для QA

```text
npx eas build -p android --profile preview
```

Последняя успешная preview-сборка:

- build ID: `e8267e44-8908-4b12-98bc-2be601b7ed4b`
- версия: `1.1.0`, versionCode `2`
- commit: `5c548d9` (push/release config; webhook/tasks changes из `706313c` в этот APK не входят)
- APK: https://expo.dev/artifacts/eas/CVqGHolatSSJpe7pejQCu3viDXk8-JKLt7HXiXJY8qI.apk
- сборка завершена 21.10.2026.

Для финального релиза пересобрать AAB из текущего `HEAD` (`3565cc3`). APK для прямой установки
уже пересобран из этого коммита (см. ниже).

### Production AAB для Google Play

```text
npx eas build -p android --profile production
```

`autoIncrement` увеличит `versionCode`; `buildType=app-bundle` даст AAB для Play Console.
Версия хранится на EAS (`appVersionSource: remote`), локальный `app.json` не меняется.

### Production APK для прямой установки

```text
npx eas build -p android --profile production-apk
```

Последняя успешная production-APK:

- build ID: `d37dadaa-e036-4179-b84a-26d65b3d9dc4`
- версия: `1.1.0`, versionCode `4`
- commit: `3565cc3` (адаптивный desktop-интерфейс, полировка взаимодействий)
- APK: https://expo.dev/artifacts/eas/sh2u5K8BYYb4GFXxwYt_ahTbInLIYQ0iysZzQ40AzAk.apk
- сборка завершена 24.10.2026.

Предыдущая RC-сборка (без UI-изменений из `3565cc3`):

- build ID: `62545b5b-242f-4411-b48f-4d1da673e893`
- версия: `1.1.0`, versionCode `3`
- commit: `6d40bec`
- APK: https://expo.dev/artifacts/eas/Fdc3EOiyQkjH392uxDh6gzzWlSyk9-e70KOUUNPjkXY.apk
- сборка завершена 21.10.2026.

### iOS

```text
npx eas build -p ios --profile production
```

Перед сборкой проверить, что Apple Developer account и bundle ID `com.messenger.app` доступны.

## 6. QA gate перед публикацией

- [ ] Регистрация, вход, восстановление пароля, onboarding, PIN.
- [ ] Личные и групповые чаты, вложения, голосовые, GIF, стикеры, offline queue.
- [ ] Presence: online/offline, скрытый `lastSeen`, «активность скрыта».
- [ ] Push: сообщение, звонок, выключенные уведомления.
- [ ] Аудио/видеозвонок на двух устройствах, screen share, завершение и missed-call.
- [ ] Jira/Linear webhooks (если включены): валидная подпись, неверная подпись, обновление задач.
- [ ] Premium/payment CTA отсутствует; `isPremium` используется только как статус.
- [ ] Deep links `messengerapp://...`, QR, Share.
- [ ] Тёмная/светлая тема, локализация, Android back gesture.
- [ ] Нет тестовых QA-аккаунтов в production-данных (или они согласованы).

## 7. Store-метаданные

- [ ] Название, короткое и полное описание.
- [ ] Иконка 512×512, feature graphic, скриншоты.
- [ ] Privacy policy URL.
- [ ] Data safety / App Privacy.
- [ ] Content rating.
- [ ] Support email и website.
- [ ] Версия `1.1.0`, release notes.

## 8. Публикация и откат

- [ ] Сохранить EAS build ID и артефакты.
- [ ] Загрузить AAB в Play Console (internal → closed → production).
- [ ] Для iOS — TestFlight, затем App Store.
- [ ] Предыдущий APK/сборка сохранены для отката.
- [ ] Миграции аддитивные; destructive rollback не требуется.

## 9. Известные блокеры

1. FCM/APNs credentials и физические устройства.
2. Второе устройство/аккаунт для двустороннего call QA.
3. `JIRA_WEBHOOK_SECRET` / `LINEAR_WEBHOOK_SECRET`: код, HMAC-проверка и Realtime broadcast уже
   проверены; осталось задать production-секреты и подключить webhooks в Jira/Linear (см.
   `INTEGRATIONS_SETUP.md`).
4. Google API key, если нужен Drive-доступ без OAuth.
5. Supabase PAT ещё активен; отозвать после последних backend-изменений.
6. Корневые `ROADMAP.md`, `xcx/`, APK — решение владельца: удалить или архивировать.

## 10. Проверки, выполненные 19–24.10.2026

- `npx expo prebuild --platform android --no-install` — успешно; `expo-notifications` plugin применён.
- `npx expo config --type public` — project ID и plugins корректны.
- Edge Function `send-notification`: `401` без JWT, `400` для `type=system`, `400` без `messageId`,
  `200 No push tokens found` для валидного сообщения.
- EAS preview APK `e8267e44-8908-4b12-98bc-2be601b7ed4b` — успешно, `1.1.0` / versionCode `2`.
- EAS production APK `d37dadaa-e036-4179-b84a-26d65b3d9dc4` — успешно, `1.1.0` / versionCode `4`,
  commit `3565cc3` (24.10.2026).
- Jira/Linear: валидная HMAC-подпись — `200`, неверная — `401`; Realtime-подписчик получил оба
  broadcast; временные секреты удалены.
- `get_presence` и `get_presence_visibility` работают после reload schema cache; анонимный вызов
  `get_presence` — `401`.
- Storage: `chat-media` public, `project-files` private.
- `push_tokens` пуст (ожидаемо без FCM/APNs).
- `npm run typecheck` — успешно.
- Production-звонки `d2f86143-…` (`active`) и `c8fe2d00-…` (`ringing`) не изменялись.
