#requires -Version 5.1
# Read-only token check: lists projects without printing the token.
$ErrorActionPreference = 'Stop'

$tokenPath = Join-Path (Split-Path -Parent $PSScriptRoot) '.supabase-mcp-token'
if (-not (Test-Path -LiteralPath $tokenPath)) {
  throw "Token file not found: $tokenPath. Run scripts/set-supabase-token.ps1."
}

$token = (Get-Content -LiteralPath $tokenPath -Raw).Trim()
$headers = @{ Authorization = "Bearer $token"; Accept = 'application/json' }
$projects = Invoke-RestMethod -Uri 'https://api.supabase.com/v1/projects' -Headers $headers -Method Get -TimeoutSec 30
$projects | Select-Object id, name, region, status | Format-Table -AutoSize
