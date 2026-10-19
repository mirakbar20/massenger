# Push-уведомления: что готово и что нужно от владельца

## Уже готово в коде и на сервере

- Таблица `public.push_tokens` с RLS: пользователь видит и меняет только свои токены.
- Клиент запрашивает разрешение, получает Expo push token и сохраняет его в `push_tokens`.
- Project ID берётся из `app.json` (`extra.eas.projectId`), а не из невалидного slug.
- В `app.json` подключён config plugin `expo-notifications`.
- Edge Function `send-notification` задеплоена (version 5) и проверяет:
  - JWT пользователя;
  - что `senderId` совпадает с JWT;
  - что отправитель является участником чата;
  - что сообщение принадлежит отправителю и чату;
  - что тип уведомления только `message` или `call`.
- Push отправляется на Expo Push API; ошибки Expo и невалидные токены обрабатываются.
- Проверено в production:
  - без JWT — `401`;
  - `type=system` — `400 Unsupported notification type`;
  - `message` без `messageId` — `400`;
  - валидное сообщение без push-токенов — `200 No push tokens found`.

## Почему реальная доставка ещё не проверена

Нужны внешние credentials и физические устройства:

1. **Android**: Firebase-проект, `google-services.json` и FCM v1 credentials в EAS.
2. **iOS**: Apple Developer, APNs key и credentials в EAS.
3. **Устройства**: хотя бы один физический Android/iOS-девайс. Expo Go для remote push не подходит — нужен development/preview build.

## Android: шаги владельца

1. Создать Firebase-проект и добавить Android-приложение с package `com.messenger.app`.
2. Скачать `google-services.json` и положить в `messenger-app/google-services.json`.
3. Добавить в `app.json` внутрь `expo.android`:

   ```json
   "googleServicesFile": "./google-services.json"
   ```

4. Загрузить FCM v1 service account в EAS:

   ```text
   npx eas credentials -p android
   ```

   Выбрать push notifications / FCM и загрузить JSON service account.

5. Собрать preview APK:

   ```text
   npx eas build -p android --profile preview
   ```

6. Установить APK на физический девайс, войти, разрешить уведомления.
7. Проверить, что в `public.push_tokens` появилась активная строка для пользователя.

## iOS: шаги владельца

1. Убедиться, что bundle identifier `com.messenger.app` зарегистрирован в Apple Developer.
2. Создать APNs Auth Key (`.p8`) с доступом к push.
3. Загрузить key в EAS:

   ```text
   npx eas credentials -p ios
   ```

4. Собрать development/preview build и установить на физический iPhone.
5. Разрешить уведомления и проверить строку в `public.push_tokens`.

## Как проверить доставку

1. Открыть приложение на устройстве под QA-пользователем (например, Bob), разрешить уведомления.
2. На втором клиенте (web/эмулятор/второй девайс) войти под Alice.
3. Отправить текстовое сообщение в личный чат.
4. Убедиться, что на устройстве Bob появился push, а в логах `send-notification` нет ошибок.
5. Повторить для входящего звонка: тип `call`, приложение должно показать call-уведомление.
6. Проверить, что после выключения push в настройках токен деактивируется, а после повторного включения — снова активируется.

## Ограничения

- Без `google-services.json`/APNs key приложение собирается, но `getExpoPushTokenAsync` на устройстве вернёт ошибку; push не доставляются.
- Push на веб-клиент не поддерживается.
- Для Android 13+ разрешение `POST_NOTIFICATIONS` запрашивается в рантайме; пользователь может его отклонить.
- Function вызывается клиентом после сохранения сообщения/создания звонка. Ошибка push не блокирует сообщение или звонок.
