# Локальная сборка Android

Проект собирает APK локально через Expo Prebuild и Gradle. Это удобно для проверки нативных модулей (`expo-audio`, WebRTC) и не требует ждать облачную EAS-сборку.

## Один раз на компьютере

Для Expo SDK 57 нужен JDK 17. В репозитории есть скрипт, который устанавливает переносимый JDK и Android SDK в ASCII-путь на рабочем столе. Это важно, потому что Windows CMake/Prefab не всегда корректно обрабатывает кириллицу в пути проекта.

Из `cmd.exe` или PowerShell можно запустить:

```text
npm run setup:android
```

Скрипт сохраняет инструменты в `C:\Users\<имя>\Desktop\android-sdk-build` и пытается записать `JAVA_HOME`/`ANDROID_HOME` для текущего пользователя. Если Windows не разрешает запись переменных, это только предупреждение: скрипт сборки задаёт пути сам. Если проект находится в пути с кириллицей, `android:apk` автоматически синхронизирует его во временную ASCII-папку `C:\Users\<имя>\Desktop\messenger-app-build` и собирает там. Перезапуск PowerShell после установки не требуется.

Если JDK и SDK уже установлены, задайте переменные окружения Windows вручную:

```powershell
$env:JAVA_HOME = "$env:LOCALAPPDATA\Programs\Android Studio\jbr"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:Path"
```

Если Android Studio установлена в другом месте, укажите фактические пути. В `.env` должны быть `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` и `EXPO_PUBLIC_LIVEKIT_URL`.

## Собрать APK

Из папки `messenger-app`:

```powershell
npm install
npm run android:apk
```

Готовый файл появится здесь:

```text
build-output/messenger-release.apk
```

Команда `android:apk` выполняет `expo prebuild`, использует локальный Gradle/JDK и собирает release APK на этом компьютере.

Для установки на подключённый Android-телефон с включённой USB-отладкой:

```powershell
npm run android:install
```

После изменения `app.json` или добавления нативной библиотеки повторите `npm run prebuild:android` перед сборкой. Для обычных изменений TypeScript повторная генерация native-папки не нужна.
