# Jira / Linear webhooks

Дата: 19.10.2026

## Что уже работает

Edge Functions задеплоены и проверены:

- `https://ksbdutksktiwibwmllfx.supabase.co/functions/v1/jira-webhook`
- `https://ksbdutksktiwibwmllfx.supabase.co/functions/v1/linear-webhook`

Обе функции:

- работают с `verify_jwt = false`, но требуют webhook secret;
- проверяют подпись/секрет до разбора payload;
- возвращают `401` без валидного секрета;
- отправляют broadcast `jira_update` / `linear_update` в канал `integrations`;
- экран `app/tasks.tsx` подписан на этот канал и перезапрашивает задачи.

Проверено с временными секретами: валидная HMAC-подпись — `200`, неверная — `401`, Realtime-подписчик
получил оба broadcast (`jira_update` и `linear_update`), затем секреты удалены.
Без `JIRA_WEBHOOK_SECRET` / `LINEAR_WEBHOOK_SECRET` функции возвращают `401` — это ожидаемо.

## Секреты

Задать в Supabase Dashboard → Edge Functions → Secrets или через CLI:

```text
npx supabase secrets set JIRA_WEBHOOK_SECRET=<random-long-secret> --project-ref ksbdutksktiwibwmllfx
npx supabase secrets set LINEAR_WEBHOOK_SECRET=<random-long-secret> --project-ref ksbdutksktiwibwmllfx
```

Секреты должны быть длинными случайными строками; не хранить их в git и не вставлять в документацию.

## Jira

### Вариант A: dynamic webhook (рекомендуется)

Jira Cloud dynamic webhooks поддерживают подпись тела. Создать webhook через REST API:

```json
POST https://your-domain.atlassian.net/rest/api/3/webhook
{
  "url": "https://ksbdutksktiwibwmllfx.supabase.co/functions/v1/jira-webhook",
  "webhooks": [
    { "events": ["jira:issue_created", "jira:issue_updated"] }
  ],
  "secret": "<JIRA_WEBHOOK_SECRET>"
}
```

Jira присылает `X-Hub-Signature: sha256=<hex>`. Функция считает HMAC-SHA256 от сырого тела и сравнивает подпись.

### Вариант B: classic webhook

Classic webhooks в admin UI не подписывают тело и не умеют произвольные заголовки. Использовать URL с секретом:

```text
https://ksbdutksktiwibwmllfx.supabase.co/functions/v1/jira-webhook?secret=<JIRA_WEBHOOK_SECRET>
```

URL с секретом считается чувствительным: он может попасть в логи Jira/прокси.

### Вариант C: Jira Automation

В действии «Send web request» добавить заголовок:

```text
x-webhook-secret: <JIRA_WEBHOOK_SECRET>
```

Тело должно содержать `webhookEvent` и `issue.key`, иначе функция вернёт `400`.

## Linear

Создать webhook в Linear:

```text
https://ksbdutksktiwibwmllfx.supabase.co/functions/v1/linear-webhook
```

Указать тот же секрет, что в `LINEAR_WEBHOOK_SECRET`. Linear присылает `Linear-Signature` — HMAC-SHA256 тела в hex. Функция проверяет подпись.

Для ручной проверки можно передать `x-webhook-secret`, но в production лучше использовать штатную подпись Linear.

## Проверка

Без секрета:

```text
curl -i -X POST https://ksbdutksktiwibwmllfx.supabase.co/functions/v1/jira-webhook \
  -H "Content-Type: application/json" \
  -d '{"webhookEvent":"jira:issue_updated","issue":{"key":"QA-1"}}'
```

Ожидается `401 Unauthorized webhook`.

С валидной подписью (пример на Node):

```js
const body = JSON.stringify({ webhookEvent: 'jira:issue_updated', issue: { key: 'QA-1' } });
const sig = require('crypto').createHmac('sha256', process.env.JIRA_WEBHOOK_SECRET).update(body).digest('hex');
await fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Hub-Signature': `sha256=${sig}` },
  body,
});
```

Ожидается `200 { "success": true }`, а `app/tasks.tsx` обновит список задач.

## Ограничения

- Webhooks только сигнализируют об изменении; задачи по-прежнему загружаются клиентом через Jira/Linear API.
- API-токены Jira/Linear хранятся в локальном integration store клиента; для production лучше перенести их в server-side connector.
- Jira classic webhook без подписи защищён только секретом в URL; по возможности использовать dynamic webhook с `X-Hub-Signature`.
- Функции не сохраняют события в БД; при закрытом клиенте обновление произойдёт при следующем открытии экрана задач.
