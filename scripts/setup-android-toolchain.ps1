$ErrorActionPreference = 'Stop'

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$asciiToolRoot = Join-Path ([Environment]::GetFolderPath('Desktop')) 'android-sdk-build'
$asciiJdk = Join-Path $asciiToolRoot 'jdk17'
$asciiNdk = Join-Path $asciiToolRoot 'ndk\27.1.12297006'

function Save-UserAndroidEnvironment {
  param(
    [Parameter(Mandatory = $true)][string]$JavaHome,
    [Parameter(Mandatory = $true)][string]$AndroidHome,
    [string[]]$PathEntries = @()
  )

  try {
    [Environment]::SetEnvironmentVariable('JAVA_HOME', $JavaHome, 'User')
    [Environment]::SetEnvironmentVariable('ANDROID_HOME', $AndroidHome, 'User')
    [Environment]::SetEnvironmentVariable('ANDROID_SDK_ROOT', $AndroidHome, 'User')
    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    $mergedPath = @($userPath -split ';' | Where-Object { $_ })
    foreach ($entry in $PathEntries) {
      if ($entry -and $mergedPath -notcontains $entry) { $mergedPath += $entry }
    }
    [Environment]::SetEnvironmentVariable('Path', ($mergedPath -join ';'), 'User')
    return $true
  } catch {
    Write-Warning 'Could not persist user environment variables. The build script sets them for its own process.'
    return $false
  }
}

if ((Test-Path -LiteralPath (Join-Path $asciiJdk 'bin\java.exe')) -and
    (Test-Path -LiteralPath (Join-Path $asciiToolRoot 'platforms\android-36')) -and
    (Test-Path -LiteralPath (Join-Path $asciiNdk 'source.properties'))) {
  Save-UserAndroidEnvironment `
    -JavaHome $asciiJdk `
    -AndroidHome $asciiToolRoot `
    -PathEntries @("$asciiJdk\bin", "$asciiToolRoot\platform-tools") | Out-Null
  Write-Host 'ASCII Android toolchain is already installed. Open a new PowerShell window, then run:'
  Write-Host '  npm run android:apk'
  exit 0
}

$toolRoot = Join-Path $projectRoot '.local-tools'
$downloadRoot = Join-Path $toolRoot 'downloads'
$jdkExtractRoot = Join-Path $toolRoot 'jdk-extract'
$sdkRoot = Join-Path $toolRoot 'android-sdk'
$cmdlineExtractRoot = Join-Path $toolRoot 'cmdline-extract'

New-Item -ItemType Directory -Force -Path $downloadRoot, $jdkExtractRoot, $sdkRoot, $cmdlineExtractRoot | Out-Null

function Download-IfMissing {
  param(
    [Parameter(Mandatory = $true)][string]$Uri,
    [Parameter(Mandatory = $true)][string]$Destination,
    [int64]$MinimumLength = 1
  )

  $existing = Get-Item -LiteralPath $Destination -ErrorAction SilentlyContinue
  if (-not $existing -or $existing.Length -lt $MinimumLength) {
    if ($existing) { Remove-Item -LiteralPath $Destination -Force }
    Write-Host "Downloading $Uri"
    & curl.exe --fail --location --retry 3 --connect-timeout 20 --output $Destination $Uri
    if ($LASTEXITCODE -ne 0) { throw "Download failed with exit code ${LASTEXITCODE}: $Uri" }
  }
}

function Expand-ZipArchive {
  param(
    [Parameter(Mandatory = $true)][string]$Archive,
    [Parameter(Mandatory = $true)][string]$Destination
  )

  $sevenZip = 'C:\Program Files\7-Zip\7z.exe'
  if (Test-Path -LiteralPath $sevenZip) {
    & $sevenZip x $Archive "-o$Destination" -y | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "7-Zip failed with exit code ${LASTEXITCODE}." }
    return
  }

  & tar.exe -xf $Archive -C $Destination
  if ($LASTEXITCODE -ne 0) { throw "tar failed with exit code ${LASTEXITCODE}." }
}

$jdkArchive = Join-Path $downloadRoot 'jdk17.zip'
$cmdlineArchive = Join-Path $downloadRoot 'android-commandline-tools.zip'
$ndkArchive = Join-Path $downloadRoot 'android-ndk-r27b-windows.zip'

Download-IfMissing `
  -Uri 'https://aka.ms/download-jdk/microsoft-jdk-17-windows-x64.zip' `
  -Destination $jdkArchive `
  -MinimumLength 150MB
Download-IfMissing `
  -Uri 'https://dl.google.com/android/repository/commandlinetools-win-15859902_latest.zip' `
  -Destination $cmdlineArchive `
  -MinimumLength 140MB
Download-IfMissing `
  -Uri 'https://dl.google.com/android/repository/android-ndk-r27b-windows.zip' `
  -Destination $ndkArchive `
  -MinimumLength 700MB

$jdkHome = Get-ChildItem -LiteralPath $jdkExtractRoot -Directory -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -like 'jdk*' -and (Test-Path -LiteralPath (Join-Path $_.FullName 'bin\java.exe')) } |
  Select-Object -First 1
$jdkIsValid = $false
if ($jdkHome) {
  $existingJava = Join-Path $jdkHome.FullName 'bin\java.exe'
  & cmd.exe /c "`"$existingJava`" -version >nul 2>&1"
  $jdkIsValid = $LASTEXITCODE -eq 0
}
if (-not $jdkHome -or -not $jdkIsValid) {
  # A previous interrupted extraction can leave the top-level directory behind
  # without java.exe. Remove only this generated extraction directory and retry.
  if (Test-Path -LiteralPath $jdkExtractRoot) {
    Remove-Item -LiteralPath $jdkExtractRoot -Recurse -Force
  }
  New-Item -ItemType Directory -Force -Path $jdkExtractRoot | Out-Null
  Expand-ZipArchive -Archive $jdkArchive -Destination $jdkExtractRoot
  $jdkHome = Get-ChildItem -LiteralPath $jdkExtractRoot -Directory |
    Where-Object { $_.Name -like 'jdk*' -and (Test-Path -LiteralPath (Join-Path $_.FullName 'bin\java.exe')) } |
    Select-Object -First 1
}
if (-not $jdkHome) { throw 'JDK 17 archive did not contain a JDK directory.' }

$cmdlineLatest = Join-Path $sdkRoot 'cmdline-tools\latest'
$sdkManager = Join-Path $cmdlineLatest 'bin\sdkmanager.bat'
if (-not (Test-Path -LiteralPath $sdkManager)) {
  Expand-ZipArchive -Archive $cmdlineArchive -Destination $cmdlineExtractRoot
  $cmdlineSource = Join-Path $cmdlineExtractRoot 'cmdline-tools'
  New-Item -ItemType Directory -Force -Path $cmdlineLatest | Out-Null
  Copy-Item -Path (Join-Path $cmdlineSource '*') -Destination $cmdlineLatest -Recurse -Force
}

$env:JAVA_HOME = $jdkHome.FullName
$env:ANDROID_HOME = $sdkRoot
$env:ANDROID_SDK_ROOT = $sdkRoot
$env:Path = "$($jdkHome.FullName)\bin;$cmdlineLatest\bin;$sdkRoot\platform-tools;$env:Path"

$javaExe = Join-Path $jdkHome.FullName 'bin\java.exe'
& cmd.exe /c "`"$javaExe`" -version >nul 2>&1"
if ($LASTEXITCODE -ne 0) { throw "JDK validation failed with exit code ${LASTEXITCODE}." }

Write-Host 'Installing Android SDK packages required by the generated Expo project...'
$licenses = ((1..80 | ForEach-Object { 'y' }) -join "`r`n") + "`r`n"
$licenseInput = Join-Path $toolRoot 'sdkmanager-input.txt'
Set-Content -LiteralPath $licenseInput -Value $licenses -NoNewline
$licenseCommand = "call `"$sdkManager`" --sdk_root=`"$sdkRoot`" --licenses < `"$licenseInput`""
& cmd.exe /d /c $licenseCommand
if ($LASTEXITCODE -ne 0) { throw "Android SDK license setup failed with exit code ${LASTEXITCODE}." }
$sdkCommand = "call `"$sdkManager`" --sdk_root=`"$sdkRoot`" platform-tools platforms;android-36 build-tools;36.0.0"
& cmd.exe /d /c $sdkCommand
$sdkExitCode = $LASTEXITCODE
if ($sdkExitCode -ne 0) { throw "Android SDK installation failed with exit code ${sdkExitCode}." }

$ndkHome = Join-Path $sdkRoot 'ndk\27.1.12297006'
$ndkMarker = Join-Path $ndkHome 'source.properties'
if (-not (Test-Path -LiteralPath $ndkMarker)) {
  $ndkExtractRoot = Join-Path $toolRoot 'ndk-extract'
  if (Test-Path -LiteralPath $ndkExtractRoot) {
    Remove-Item -LiteralPath $ndkExtractRoot -Recurse -Force
  }
  New-Item -ItemType Directory -Force -Path $ndkExtractRoot | Out-Null
  Expand-ZipArchive -Archive $ndkArchive -Destination $ndkExtractRoot
  $ndkSource = Get-ChildItem -LiteralPath $ndkExtractRoot -Directory |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'source.properties') } |
    Select-Object -First 1
  if (-not $ndkSource) { throw 'NDK archive did not contain a valid NDK directory.' }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $ndkHome) | Out-Null
  Move-Item -LiteralPath $ndkSource.FullName -Destination $ndkHome -Force
}

Save-UserAndroidEnvironment `
  -JavaHome $jdkHome.FullName `
  -AndroidHome $sdkRoot `
  -PathEntries @("$($jdkHome.FullName)\bin", "$cmdlineLatest\bin", "$sdkRoot\platform-tools") | Out-Null

Write-Host ''
Write-Host 'Android toolchain is ready. Open a new PowerShell window, then run:'
Write-Host '  npm run android:apk'
