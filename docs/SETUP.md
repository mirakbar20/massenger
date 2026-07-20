# Setup & Run

## 1. Установка

```bash
npm install
```

## 2. Переменные окружения

Создайте `.env` в корне (значения — из вашего Supabase / провайдеров):

```
EXPO_PUBLIC_SUPABASE_URL=https://<your-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<publishable anon key>
EXPO_PUBLIC_GIPHY_API_KEY=<giphy key>          # для GIF-пикера
EXPO_PUBLIC_GOOGLE_API_KEY=<gemini key>        # для AI-ассистента (лучше проксировать, см. SECURITY.md)
EXPO_PUBLIC_LIVEKIT_URL=wss://<your>.livekit.cloud
EXPO_PUBLIC_EAS_PROJECT_ID=<eas project id>
```

Для сборок задайте те же значения как **EAS secrets** (не хардкодить в `eas.json`).

## 3. База данных (Supabase)

Чистая установка БД:
1. Выполните `supabase/init.sql` в SQL Editor.
2. Выполните **все** файлы из `supabase/migrations/` по порядку имён.

Существующая БД (как сейчас) — обязательно примените последнюю миграцию:
`supabase/migrations/202607180001_fix_core_messaging.sql`
Она чинит ядро чата (metadata, реакции, RLS, индексы, превью/непрочитанные/read-receipts) и **идемпотентна**.

Edge-функции (`supabase/functions/*`) деплоятся отдельно и требуют серверных секретов:
```bash
supabase functions deploy send-notification livekit-token jira-webhook linear-webhook auto-delete-inactive
# секреты:
supabase secrets set LIVEKIT_API_KEY=... LIVEKIT_API_SECRET=... CRON_SECRET=...
```

## 4. Запуск (разработка)

```bash
npm run web        # браузер — быстрый прогон UI
npm run android    # см. п.5 про dev-build для звонков
npm run ios
```

## 4b. Google Sign-In — включить провайдер (иначе кнопка не работает)

Код входа через Google уже корректен (web + мобилка, PKCE — `lib/authProviders.ts`).
Но OAuth не заработает, пока провайдер не настроен в Supabase. Шаги:

1. **Google Cloud Console** → APIs & Services → Credentials → Create OAuth client ID (тип Web):
   - Authorized redirect URI: `https://ksbdutksktiwibwmllfx.supabase.co/auth/v1/callback`
   - Скопируйте **Client ID** и **Client Secret**.
2. **Supabase Dashboard** → Authentication → Providers → **Google** → Enable, вставьте Client ID + Secret.
3. **Supabase Dashboard** → Authentication → URL Configuration → **Redirect URLs**, добавьте:
   - `http://localhost:8081` (web-разработка)
   - ваш прод-домен (если есть)
   - `messengerapp://` (мобильное приложение, схема из `app.json`)

После этого кнопка «Войти через Google» работает и на web, и на телефоне.
Apple-вход намеренно отключён (бейдж «Скоро») — включим, когда будет Apple Developer аккаунт.

## 5. Звонки (WebRTC / LiveKit) — нужен dev-build

Звонки используют нативный WebRTC (`@livekit/react-native` + `@livekit/react-native-webrtc`),
поэтому **не работают в Expo Go** — нужен свой dev-client:

```bash
npx expo prebuild                 # генерирует native-проекты с config-плагинами
# затем один из вариантов:
eas build --profile development --platform android   # облачная сборка
npx expo run:android                                 # локальная сборка (нужен Android SDK / Xcode)
```

Что уже сделано в коде:
- `lib/livekit-setup.native.ts` — `registerGlobals()` при старте (+ AudioSession);
- `metro.config.js` — убрана заглушка `livekit-client`, используется реальный клиент;
- `app.json` — подключены плагины `@livekit/react-native-expo-plugin` и `@config-plugins/react-native-webrtc` (разрешения на камеру/микрофон);
- `hooks/useLiveKitRoom.ts` — обновлён под livekit-client v2, управляет аудио-сессией.

После dev-build работают: подключение к комнате, аудио, mute, список участников, включение камеры.

**Осталось для живого ВИДЕО** (аудио работает и так): в `components/ui/VideoGrid.tsx`
заменить видео-заглушку на `<VideoTrack trackRef={...} />` из `@livekit/react-native`, а в
`hooks/useLiveKitRoom.ts` (`buildParticipants`) заполнять `videoTrack` из
`participant.getTrackPublication(Track.Source.Camera)`. Это единственный оставшийся шаг для видео.
