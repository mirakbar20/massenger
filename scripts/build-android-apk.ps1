$ErrorActionPreference = 'Stop'

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

# Android's Windows CMake/Prefab toolchain cannot safely execute commands
# whose real source paths contain Cyrillic characters. Stage this project in
# an ASCII directory automatically, then copy the finished APK back.
if ($projectRoot -match '[^\x00-\x7F]' -and $env:MESSENGER_ANDROID_STAGING -ne '1') {
  # Use a real ASCII directory, not a Desktop junction: a junction makes
  # Gradle see node_modules on D: while android/ is on C:, which breaks CMake
  # and Kotlin incremental caches with "different roots".
  $stagingRoot = if ($env:MESSENGER_ANDROID_STAGING_ROOT) {
    $env:MESSENGER_ANDROID_STAGING_ROOT
  } elseif (Test-Path -LiteralPath 'D:\Projects\messenger-app-build') {
    'D:\Projects\messenger-app-build'
  } else {
    Join-Path $env:USERPROFILE 'messenger-app-build'
  }
  $stagingItem = Get-Item -LiteralPath $stagingRoot -ErrorAction SilentlyContinue
  if ($stagingItem -and $stagingItem.LinkType -in @('Junction', 'SymbolicLink')) {
    throw "Staging root must be a real directory, not a link: $stagingRoot"
  }
  New-Item -ItemType Directory -Force -Path $stagingRoot | Out-Null

  $excluded = @(
    (Join-Path $projectRoot '.git'),
    (Join-Path $projectRoot '.local-tools'),
    (Join-Path $projectRoot 'android'),
    (Join-Path $projectRoot 'node_modules'),
    (Join-Path $projectRoot 'build-output')
  )
  robocopy $projectRoot $stagingRoot /E /COPY:DAT /DCOPY:DAT /R:1 /W:1 /NFL /NDL /NJH /NJS /XD $excluded | Out-Null
  if ($LASTEXITCODE -gt 7) { throw "Project staging failed with exit code $LASTEXITCODE." }

  $lockBytes = [System.IO.File]::ReadAllBytes((Join-Path $projectRoot 'package-lock.json'))
  $lockDigest = [System.Security.Cryptography.SHA256]::Create().ComputeHash($lockBytes)
  $sourceLockHash = ([System.BitConverter]::ToString($lockDigest) -replace '-', '')
  $expectedNodeModulesMarker = "${sourceLockHash}:mirror-v1"
  $nodeModulesMarker = Join-Path $stagingRoot '.node_modules-source-lock.sha256'
  $stagingReactNative = Join-Path $stagingRoot 'node_modules\react-native\package.json'
  $stagingLockHash = if (Test-Path -LiteralPath $nodeModulesMarker) {
    (Get-Content -LiteralPath $nodeModulesMarker -Raw).Trim()
  } else {
    ''
  }
  if (-not (Test-Path -LiteralPath $stagingReactNative) -or $stagingLockHash -ne $expectedNodeModulesMarker) {
    Write-Host 'Synchronizing staging node_modules with package-lock.json...'
    # Mirror the dependency tree so files removed by npm are also removed from
    # the ASCII staging directory. A plain /E copy leaves obsolete native
    # Kotlin files behind and can make Gradle compile mixed package versions.
    robocopy (Join-Path $projectRoot 'node_modules') (Join-Path $stagingRoot 'node_modules') /MIR /COPY:DAT /DCOPY:DAT /R:1 /W:1 /NFL /NDL /NJH /NJS | Out-Null
    if ($LASTEXITCODE -gt 7) { throw "node_modules staging failed with exit code $LASTEXITCODE." }
    Set-Content -LiteralPath $nodeModulesMarker -Value $expectedNodeModulesMarker -NoNewline
  }

  $env:MESSENGER_ANDROID_STAGING = '1'
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $stagingRoot 'scripts\build-android-apk.ps1')
  $stagingExitCode = $LASTEXITCODE
  if ($stagingExitCode -eq 0) {
    $stagingApk = Join-Path $stagingRoot 'android\app\build\outputs\apk\release\app-release.apk'
    if (-not (Test-Path -LiteralPath $stagingApk)) { throw 'Build completed without producing app-release.apk.' }
    $outputRoot = Join-Path $projectRoot 'build-output'
    New-Item -ItemType Directory -Force -Path $outputRoot | Out-Null
    $outputApk = Join-Path $outputRoot 'messenger-release.apk'
    Copy-Item -LiteralPath $stagingApk -Destination $outputApk -Force
    Write-Host "APK copied to $outputApk"
  }
  exit $stagingExitCode
}

$localToolRoot = Join-Path $projectRoot '.local-tools'
$asciiToolRoot = Join-Path ([Environment]::GetFolderPath('Desktop')) 'android-sdk-build'
$useAsciiToolchain = Test-Path -LiteralPath (Join-Path $asciiToolRoot 'jdk17\bin\java.exe')
if ($useAsciiToolchain) {
  $toolRoot = $asciiToolRoot
  $sdkRoot = $asciiToolRoot
  $jdkHome = Get-Item -LiteralPath (Join-Path $asciiToolRoot 'jdk17')
} else {
  $toolRoot = $localToolRoot
  $sdkRoot = Join-Path $localToolRoot 'android-sdk'
  $jdkHome = Get-ChildItem -LiteralPath (Join-Path $localToolRoot 'jdk-extract') -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like 'jdk*' -and (Test-Path -LiteralPath (Join-Path $_.FullName 'bin\java.exe')) } |
    Select-Object -First 1
}
$cmdlineLatest = Join-Path $sdkRoot 'cmdline-tools\latest'

if (-not $jdkHome -or -not (Test-Path -LiteralPath (Join-Path $sdkRoot 'platforms\android-36'))) {
  Write-Error 'Android toolchain is not installed. Run: npm run setup:android'
  exit 1
}

$javaHomePath = (& cmd.exe /d /c ('for %I in ("{0}") do @echo %~sI' -f $jdkHome.FullName) | Select-Object -Last 1).Trim()
if (-not $javaHomePath -or -not (Test-Path -LiteralPath (Join-Path $javaHomePath 'bin\java.exe'))) {
  $javaHomePath = $jdkHome.FullName
}
$env:JAVA_HOME = $javaHomePath
$env:ANDROID_HOME = $sdkRoot
$env:ANDROID_SDK_ROOT = $sdkRoot
$env:NODE_ENV = 'production'
$env:Path = "$javaHomePath\bin;$cmdlineLatest\bin;$sdkRoot\platform-tools;$env:Path"
# The project path contains Cyrillic characters. Gradle must decode Node's
# UTF-8 output as UTF-8, otherwise includeBuild() receives a corrupted path.
  $env:JAVA_TOOL_OPTIONS = (($env:JAVA_TOOL_OPTIONS -as [string]) + ' -Dfile.encoding=UTF-8').Trim()
  $env:CMAKE_BUILD_PARALLEL_LEVEL = '2'

Push-Location $projectRoot
try {
  & npx.cmd expo prebuild --platform android --no-install
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  # Only purge native caches when explicitly requested. They store absolute
  # paths and must be cleared when the staging root changes, but deleting them
  # on every build turns a two-minute incremental build into a full rebuild.
  if ($env:MESSENGER_ANDROID_PURGE_NATIVE_CACHE -eq '1') {
    Write-Host 'Clearing native build caches...'
    Get-ChildItem -LiteralPath (Join-Path $projectRoot 'node_modules') -Directory -ErrorAction SilentlyContinue |
      ForEach-Object {
        foreach ($relativeCache in @('android\build', 'android\.cxx')) {
          $cachePath = Join-Path $_.FullName $relativeCache
          if (Test-Path -LiteralPath $cachePath) {
            Remove-Item -LiteralPath $cachePath -Recurse -Force -ErrorAction SilentlyContinue
          }
        }
      }
    foreach ($projectCache in @('android\.gradle', 'android\app\build', 'android\.cxx')) {
      $cachePath = Join-Path $projectRoot $projectCache
      if (Test-Path -LiteralPath $cachePath) {
        Remove-Item -LiteralPath $cachePath -Recurse -Force -ErrorAction SilentlyContinue
      }
    }
  }

  # react-native-webrtc's media-projection foreground service requires an
  # ic_notification drawable. Prebuild recreates res/, so copy it every time.
  $notificationSource = Join-Path $projectRoot 'assets\images\android-icon-monochrome.png'
  $notificationDrawable = Join-Path $projectRoot 'android\app\src\main\res\drawable'
  if ((Test-Path -LiteralPath $notificationSource) -and (Test-Path -LiteralPath $notificationDrawable)) {
    Copy-Item -LiteralPath $notificationSource -Destination (Join-Path $notificationDrawable 'ic_notification.png') -Force
  }
  # Resource shrinking cannot see the dynamic getIdentifier() lookup inside
  # react-native-webrtc; keep the notification icon explicitly.
  $rawResourceDir = Join-Path $projectRoot 'android\app\src\main\res\raw'
  if (Test-Path -LiteralPath (Join-Path $projectRoot 'android\app\src\main\res')) {
    New-Item -ItemType Directory -Force -Path $rawResourceDir | Out-Null
    Set-Content -LiteralPath (Join-Path $rawResourceDir 'keep.xml') -Value '<resources xmlns:tools="http://schemas.android.com/tools" tools:keep="@drawable/ic_notification" />'
  }

  # A release build must not use the public debug key. Pass a keystore via
  # MESSENGER_ANDROID_KEYSTORE + MESSENGER_ANDROID_KEYSTORE_PASSWORD +
  # MESSENGER_ANDROID_KEY_ALIAS + MESSENGER_ANDROID_KEY_PASSWORD. Without them
  # the local build remains debug-signed and is for sideload QA only.
  $releaseKeystore = $env:MESSENGER_ANDROID_KEYSTORE
  if ($releaseKeystore -and $releaseKeystore -match '[^\x00-\x7F]') {
    throw 'MESSENGER_ANDROID_KEYSTORE must use an ASCII path; Gradle corrupts non-ASCII keystore paths.'
  }
  if ($releaseKeystore -and (Test-Path -LiteralPath $releaseKeystore)) {
    $storePassword = $env:MESSENGER_ANDROID_KEYSTORE_PASSWORD
    $keyAlias = $env:MESSENGER_ANDROID_KEY_ALIAS
    $keyPassword = $env:MESSENGER_ANDROID_KEY_PASSWORD
    if (-not $storePassword -or -not $keyAlias) {
      throw 'MESSENGER_ANDROID_KEYSTORE is set but password/alias are missing.'
    }
    if (-not $keyPassword) { $keyPassword = $storePassword }

    $buildGradlePath = Join-Path $projectRoot 'android\app\build.gradle'
    $buildGradle = Get-Content -LiteralPath $buildGradlePath -Raw
    $storePath = $releaseKeystore.Replace('\', '/').Replace("'", "\'")
    $storePassword = $storePassword.Replace("'", "\'")
    $keyAlias = $keyAlias.Replace("'", "\'")
    $keyPassword = $keyPassword.Replace("'", "\'")
    $releaseSigning = @"
        release {
            storeFile file('$storePath')
            storePassword '$storePassword'
            keyAlias '$keyAlias'
            keyPassword '$keyPassword'
        }
"@
    $buildGradle = $buildGradle -replace '(?s)(signingConfigs \{\s*debug \{.*?)(\r?\n    \})', ('$1' + "`r`n" + $releaseSigning + '$2')
    $buildGradle = $buildGradle -replace '(?s)(release \{\s*// Caution!.*?\r?\n\s*)signingConfig signingConfigs\.debug', '${1}signingConfig signingConfigs.release'
    Set-Content -LiteralPath $buildGradlePath -Value $buildGradle
    Write-Host 'Release signing configuration applied.'
  } else {
    Write-Warning 'No MESSENGER_ANDROID_KEYSTORE provided; APK will be debug-signed (QA only).'
  }

  # Keep the project, SDK and JDK arguments ASCII when native tools invoke
  # cmd.exe. Windows 8.3 aliases work for Gradle without a persistent drive.
  $gradleProjectRoot = (& cmd.exe /d /c ('for %I in ("{0}") do @echo %~sI' -f $projectRoot) | Select-Object -Last 1).Trim()
  if (-not $gradleProjectRoot -or -not (Test-Path -LiteralPath (Join-Path $gradleProjectRoot 'android'))) {
    $gradleProjectRoot = $projectRoot
  }
  $gradleSdkRoot = (& cmd.exe /d /c ('for %I in ("{0}") do @echo %~sI' -f $sdkRoot) | Select-Object -Last 1).Trim()
  if (-not $gradleSdkRoot -or -not (Test-Path -LiteralPath (Join-Path $gradleSdkRoot 'platform-tools'))) {
    $gradleSdkRoot = $sdkRoot
  }
  $gradleJavaHome = $javaHomePath
  $gradleCmdlineLatest = Join-Path $gradleSdkRoot 'cmdline-tools\latest'
  $env:JAVA_HOME = $gradleJavaHome
  $env:ANDROID_HOME = $gradleSdkRoot
  $env:ANDROID_SDK_ROOT = $gradleSdkRoot
  $env:Path = "$gradleJavaHome\bin;$gradleCmdlineLatest\bin;$gradleSdkRoot\platform-tools;$env:Path"

  $gradleProperties = Join-Path $projectRoot 'android\gradle.properties'
  $gradleText = Get-Content -LiteralPath $gradleProperties -Raw
  if ($gradleText -notmatch '(?m)^android\.overridePathCheck=') {
    Add-Content -LiteralPath $gradleProperties -Value "`r`n# Allow the Android Gradle plugin to build from this Cyrillic Windows path.`r`nandroid.overridePathCheck=true`r`n"
  }
  $gradleText = Get-Content -LiteralPath $gradleProperties -Raw
  $gradleText = $gradleText -replace '(?m)^org\.gradle\.java\.home=.*\r?\n?', ''
  $gradleText = $gradleText -replace '(?m)^org\.gradle\.jvmargs=.*\r?\n?', ''
  $gradleText = $gradleText -replace '(?m)^org\.gradle\.workers\.max=.*\r?\n?', ''
  $gradleText = $gradleText -replace '(?m)^org\.gradle\.parallel=.*\r?\n?', ''
  $javaPropertyPath = $gradleJavaHome.Replace('\', '/')
  Set-Content -LiteralPath $gradleProperties -Value ($gradleText.TrimEnd() + "`r`norg.gradle.java.home=$javaPropertyPath`r`norg.gradle.jvmargs=-Xmx2048m -XX:MaxMetaspaceSize=768m`r`norg.gradle.workers.max=2`r`norg.gradle.parallel=false`r`n# Kotlin caches store absolute paths; staging may move between drives.`r`nkotlin.incremental=false`r`n")

  $localProperties = Join-Path $projectRoot 'android\local.properties'
  Set-Content -LiteralPath $localProperties -Value ("sdk.dir={0}`r`n" -f $gradleSdkRoot.Replace('\', '/'))

  Push-Location (Join-Path $gradleProjectRoot 'android')
  try {
    & .\gradlew.bat --stop | Out-Host
    # The app is shipped for modern Android phones; keeping only arm64-v8a
    # avoids unnecessary 32-bit native linkers and produces a much smaller APK.
    $architectureArgs = @()
    if ($env:MESSENGER_ANDROID_ARCHITECTURES) {
      $architectureArgs += "-PreactNativeArchitectures=$($env:MESSENGER_ANDROID_ARCHITECTURES)"
    } else {
      $architectureArgs += '-PreactNativeArchitectures=arm64-v8a'
    }
    $gradleTasks = @(':app:assembleRelease')
    if ($env:MESSENGER_ANDROID_SKIP_LINT -eq '1') {
      $gradleTasks += @('-x', 'lintVitalAnalyzeRelease')
    }
    & .\gradlew.bat @gradleTasks @architectureArgs
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  } finally {
    Pop-Location
  }
} finally {
  Pop-Location
}

