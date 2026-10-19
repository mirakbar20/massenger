# Call QA — два физических устройства

Дата: 19.10.2026  
Цель: проверить двусторонний аудио/видеозвонок, incoming lifecycle и screen share на реальных устройствах.

## Предусловия

- Два физических устройства (Android и/или iOS) с установленным preview/development build.
- Два разных аккаунта (Alice и Bob), не два аккаунта на одном устройстве.
- На обоих устройствах выданы разрешения microphone/camera и включены уведомления.
- Supabase Edge Function `livekit-token` отвечает `{ "ok": true, "livekitConfigured": true }`.
- FCM/APNs настроены, если проверяется входящий звонок из push (см. `PUSH_SETUP.md`).
- Не изменять существующие production-звонки; для теста создавать новые.

## Матрица проверок

| # | Сценарий | Ожидание | Статус |
|---|---|---|---|
| 1 | Alice → Bob, voice из чата | У Bob ringing, accept, звук в обе стороны | TODO |
| 2 | Alice → Bob, video из чата | Видео появляется у обоих, камера вкл/выкл | TODO |
| 3 | Переключение front/back camera | Локальное видео меняется без разрыва | TODO |
| 4 | Mute/unmute у Alice | Bob слышит тишину/звук | TODO |
| 5 | Incoming при открытом приложении | Экран входящего, caller name/avatar | TODO |
| 6 | Incoming в фоне | Push/уведомление открывает входящий экран | TODO |
| 7 | Incoming на заблокированном экране | Уведомление, accept после разблокировки | TODO |
| 8 | Reject у Bob | Alice видит завершение, звонок не активен | TODO |
| 9 | Alice отменяет до ответа | Экран Bob закрывается, статус missed/ended | TODO |
| 10 | Нет ответа 60 секунд | Звонок закрывается как missed у обоих | TODO |
| 11 | Завершение у Bob | Alice видит завершение, duration корректен | TODO |
| 12 | Потеря сети у Bob на 10–20 секунд | Переподключение или понятная ошибка | TODO |
| 13 | Запрет microphone/camera | Понятная ошибка, приложение не падает | TODO |
| 14 | Screen share Android | Bob видит экран Alice, кнопка stop работает | TODO |
| 15 | Screen share iOS | Работает только при настроенном broadcast extension | TODO |
| 16 | Звонок из вкладки Calls | Создаётся DM/звонок, открывается call screen | TODO |
| 17 | Звонок из профиля в чате | Создаётся звонок, не прямой route без call row | TODO |
| 18 | История звонков | Статусы, длительность, участники | TODO |
| 19 | Два входящих звонка подряд | Второй не блокируется stale ringing | TODO |
| 20 | Старый ringing после kill app | Не появляется как ghost call | TODO |

## Отдельно проверить screen share

- Android: `setScreenShareEnabled(true)` должен запросить capture permission и показать foreground notification.
- iOS: для screen share нужен Broadcast Upload Extension; без него кнопка может вернуть ошибку.
- Если screen share не поддерживается на платформе, кнопка не должна оставлять UI в состоянии «sharing».
- После остановки screen share локальный video track и камера продолжают работать.

## Известные ограничения

1. В текущей среде нет второго физического устройства; двусторонний media QA не выполнен.
2. iOS screen share требует отдельного native broadcast extension; в проекте его нет.
3. Push-вызовы нельзя проверить без FCM/APNs credentials.
4. Тест на эмуляторе не заменяет проверку микрофона/камеры/audio route.

## Результат

Заполнить после прогона:

- Устройства: Android ____ / iOS ____
- Build ID: ____
- Прошли: ____ / 20
- Найдены блокеры: ____
- Логи `livekit-token`: ____
- Логи клиента: ____
