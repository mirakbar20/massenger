$ErrorActionPreference = 'Stop'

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

$headers = @{
  apikey = $anonKey
  Authorization = "Bearer $anonKey"
}

function Test-Endpoint {
  param(
    [string]$Name,
    [string]$Uri,
    [string]$SuccessMessage,
    [string]$FailureMessage
  )

  try {
    $response = Invoke-WebRequest -Uri $Uri -Headers $headers -Method Get -UseBasicParsing
    if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 300) {
      Write-Host "[OK] $Name - $SuccessMessage" -ForegroundColor Green
      return $true
    }
    Write-Host "[FAIL] $Name - HTTP $($response.StatusCode): $FailureMessage" -ForegroundColor Red
    return $false
  } catch {
    $status = $null
    if ($_.Exception.Response) {
      try { $status = [int]$_.Exception.Response.StatusCode } catch {}
    }
    $statusText = if ($status) { "HTTP $status" } else { $_.Exception.Message }
    Write-Host "[FAIL] $Name - $statusText. $FailureMessage" -ForegroundColor Red
    return $false
  }
}

$baseUrl = $supabaseUrl.TrimEnd('/')
$messagesUri = $baseUrl + '/rest/v1/messages?select=id,chat_id,sender_id,content,type,metadata,client_message_id' + '&limit=1'
$bucketUri = $baseUrl + '/storage/v1/bucket/chat-media'

$messagesOk = Test-Endpoint -Name 'messages schema' -Uri $messagesUri -SuccessMessage 'canonical columns are available' -FailureMessage 'apply supabase/migrations/202609200003_chat_media_schema_repair.sql in SQL Editor'
$bucketOk = Test-Endpoint -Name 'chat-media bucket' -Uri $bucketUri -SuccessMessage 'bucket is available' -FailureMessage 'create chat-media bucket and apply Storage policies from the same migration'

if ($messagesOk -and $bucketOk) {
  Write-Host 'Supabase chat media prerequisites are ready.' -ForegroundColor Green
  exit 0
}

Write-Host 'Supabase prerequisites are incomplete; media sends may fail until the migration is applied.' -ForegroundColor Yellow
exit 1
