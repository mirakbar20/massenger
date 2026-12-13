$ErrorActionPreference = 'Stop'

# ------------------------------------------------------------------
# Read-only health check of the Supabase backend using the public
# (anon / publishable) key from messenger-app/.env.
#
# Important: /storage/v1/bucket/{id} requires a secret key, so the old
# version of this script reported "chat-media missing" even when the
# bucket existed. Bucket existence is now checked through the public
# object endpoint, which answers:
#   "Bucket not found"  -> bucket does not exist
#   "Object not found"  -> bucket exists (only the probe object is absent)
#
# Private buckets are hidden from every anonymous endpoint (they answer
# "Bucket not found" just like missing ones), so project-files is only
# verified when a secret key is present in .env; otherwise it is skipped.
# Optional keys: SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY.
#
# Keep this file ASCII-only: Windows PowerShell 5.1 reads .ps1 files
# with the system code page unless they have a UTF-8 BOM.
# ------------------------------------------------------------------

$envFile = Join-Path $PSScriptRoot '..\.env'
if (-not (Test-Path -LiteralPath $envFile)) {
  throw "Missing .env in messenger-app root."
}

$envValues = @{}
foreach ($line in Get-Content -LiteralPath $envFile) {
  if ($line -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$') {
    $envValues[$Matches[1]] = $Matches[2].Trim().Trim('"')
  }
}

$supabaseUrl = $envValues['EXPO_PUBLIC_SUPABASE_URL']
$anonKey = $envValues['EXPO_PUBLIC_SUPABASE_ANON_KEY']
if ([string]::IsNullOrWhiteSpace($supabaseUrl) -or [string]::IsNullOrWhiteSpace($anonKey)) {
  throw "EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY are required in .env."
}

$secretKey = $envValues['SUPABASE_SECRET_KEY']
if ([string]::IsNullOrWhiteSpace($secretKey)) { $secretKey = $envValues['SUPABASE_SERVICE_ROLE_KEY'] }

$headers = @{ apikey = $anonKey; Authorization = "Bearer $anonKey" }
$baseUrl = $supabaseUrl.TrimEnd('/')
$failures = 0
$repairHint = 'apply supabase/migrations/202612080001_production_hardening.sql in the SQL Editor'

function Get-ErrorBody {
  param($ErrorRecord)
  $body = $ErrorRecord.ErrorDetails.Message
  if (-not $body) {
    try {
      $stream = $ErrorRecord.Exception.Response.GetResponseStream()
      $reader = New-Object System.IO.StreamReader($stream)
      $body = $reader.ReadToEnd()
    } catch { $body = '' }
  }
  return $body
}

function Test-RestTable {
  param([string]$Table, [string]$Columns, [string]$Hint)
  $uri = "$baseUrl/rest/v1/${Table}?select=${Columns}&limit=0"
  try {
    Invoke-WebRequest -Uri $uri -Headers $headers -Method Get -UseBasicParsing -TimeoutSec 25 | Out-Null
    Write-Host "[OK]   table $Table - available" -ForegroundColor Green
    return $true
  } catch {
    $status = $null
    if ($_.Exception.Response) { try { $status = [int]$_.Exception.Response.StatusCode } catch {} }
    $body = Get-ErrorBody $_
    if ($status -eq 404) {
      Write-Host "[FAIL] table $Table - missing. $Hint" -ForegroundColor Red
    } else {
      Write-Host "[FAIL] table $Table - HTTP $status $body" -ForegroundColor Red
    }
    return $false
  }
}

function Test-RestColumnDenied {
  param([string]$Table, [string]$Column, [string]$Hint)
  $uri = "$baseUrl/rest/v1/${Table}?select=${Column}&limit=0"
  try {
    Invoke-WebRequest -Uri $uri -Headers $headers -Method Get -UseBasicParsing -TimeoutSec 25 | Out-Null
    Write-Host "[FAIL] $Table.$Column is still readable by the anon key. $Hint" -ForegroundColor Red
    return $false
  } catch {
    $status = $null
    if ($_.Exception.Response) { try { $status = [int]$_.Exception.Response.StatusCode } catch {} }
    if ($status -eq 404) {
      Write-Host "[FAIL] $Table.$Column - table missing. $Hint" -ForegroundColor Red
      return $false
    }
    $body = Get-ErrorBody $_
    if ($status -eq 401 -or $status -eq 403 -or $body -match 'permission denied') {
      Write-Host "[OK]   $Table.$Column - not readable by anon" -ForegroundColor Green
      return $true
    }
    Write-Host "[FAIL] $Table.$Column - unexpected HTTP $status $body" -ForegroundColor Red
    return $false
  }
}

function Test-StorageBucket {  param([string]$Bucket, [bool]$IsPrivate = $false)
  if ($IsPrivate) {
    if (-not [string]::IsNullOrWhiteSpace($secretKey)) {
      $uri = "$baseUrl/storage/v1/bucket/$Bucket"
      $secretHeaders = @{ apikey = $secretKey; Authorization = "Bearer $secretKey" }
      try {
        Invoke-WebRequest -Uri $uri -Headers $secretHeaders -Method Get -UseBasicParsing -TimeoutSec 25 | Out-Null
        Write-Host "[OK]   bucket $Bucket - exists (verified with a secret key)" -ForegroundColor Green
        return $true
      } catch {
        Write-Host "[FAIL] bucket $Bucket - missing ($repairHint)" -ForegroundColor Red
        return $false
      }
    }
    Write-Host "[SKIP] bucket $Bucket - private; anonymous endpoints cannot tell private buckets from missing ones" -ForegroundColor Yellow
    return $true
  }
  $uri = "$baseUrl/storage/v1/object/public/$Bucket/__health_check_probe__"
  try {
    Invoke-WebRequest -Uri $uri -Headers $headers -Method Get -UseBasicParsing -TimeoutSec 25 | Out-Null
    Write-Host "[OK]   bucket $Bucket - available" -ForegroundColor Green
    return $true
  } catch {
    $body = Get-ErrorBody $_
    if ($body -match 'NoSuchBucket' -or $body -match 'Bucket not found') {
      Write-Host "[FAIL] bucket $Bucket - does not exist ($repairHint)" -ForegroundColor Red
      return $false
    }
    # NoSuchKey / Object not found => the bucket itself exists.
    Write-Host "[OK]   bucket $Bucket - exists" -ForegroundColor Green
    return $true
  }
}

Write-Host '--- messages schema ---' -ForegroundColor Cyan
if (-not (Test-RestTable -Table 'messages' `
    -Columns 'id,chat_id,sender_id,content,type,metadata,client_message_id' `
    -Hint $repairHint)) { $failures++ }

Write-Host '--- storage buckets ---' -ForegroundColor Cyan
foreach ($bucket in @('avatars', 'covers')) {
  if (-not (Test-StorageBucket -Bucket $bucket)) { $failures++ }
}
# chat-media and project-files are private: anonymous endpoints cannot
# distinguish a private bucket from a missing one.
if (-not (Test-StorageBucket -Bucket 'chat-media' -IsPrivate $true)) { $failures++ }
if (-not (Test-StorageBucket -Bucket 'project-files' -IsPrivate $true)) { $failures++ }

Write-Host '--- tables required by the client ---' -ForegroundColor Cyan
if (-not (Test-RestTable -Table 'push_tokens' -Columns 'token,platform,is_active' `
    -Hint "$repairHint (push notifications cannot work without it)")) { $failures++ }
if (-not (Test-RestTable -Table 'call_participants' -Columns 'call_id,user_id,is_video_enabled' `
    -Hint "$repairHint (incoming calls cannot be accepted without it)")) { $failures++ }

Write-Host '--- chat preferences schema ---' -ForegroundColor Cyan
if (-not (Test-RestTable -Table 'chat_participants' `
    -Columns 'chat_id,user_id,is_muted,is_pinned,is_archived' `
    -Hint 'apply supabase/migrations/202612080001_production_hardening.sql')) { $failures++ }

Write-Host '--- production hardening ---' -ForegroundColor Cyan
if (-not (Test-RestColumnDenied -Table 'voice_rooms' -Column 'access_code' `
    -Hint 'apply supabase/migrations/202612080001_production_hardening.sql')) { $failures++ }
if (-not (Test-RestColumnDenied -Table 'profiles' -Column 'phone' `
    -Hint 'apply supabase/migrations/202612090001_private_profile_contact.sql')) { $failures++ }
if (-not (Test-RestColumnDenied -Table 'profiles' -Column 'birthday' `
    -Hint 'apply supabase/migrations/202612090001_private_profile_contact.sql')) { $failures++ }

if ($failures -eq 0) {
  Write-Host 'Supabase prerequisites are ready.' -ForegroundColor Green
  exit 0
}

Write-Host "Failures: $failures. $repairHint." -ForegroundColor Yellow
exit 1
