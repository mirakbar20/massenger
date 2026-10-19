# Release checklist — Messenger 1.1.0

Дата: 19.10.2026  
EAS project: `@sasha_80574/messenger-app` (`e08de257-0e11-47c6-aaa9-a1dcebedfef3`)  
App ID: `com.messenger.app`  
Схема: `messengerapp`

## 1. Текущая готовность

- [x] `npm run typecheck` проходит.
- [x] `scripts/verify-supabase-chat-schema.ps1` проходит на production.
- [x] Миграции `202610190001`–`202610190004` применены.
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
Classic Jira webhook без подписи использует `?secret=...`. Полная инструкция: `INTEGRATIONS_SETUP.md`.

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

## 10. Проверки, выполненные 19.10.2026

- `npx expo prebuild --platform android --no-install` — успешно; `expo-notifications` plugin применён.
- `npx expo config --type public` — project ID и plugins корректны.
- Edge Function `send-notification` v5: `401` без JWT, `400` для `type=system`, `400` без `messageId`,
  `200 No push tokens found` для валидного сообщения.
- `npm run typecheck` — успешно.
