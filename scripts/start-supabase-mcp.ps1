#requires -Version 5.1
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$projectRef = 'ksbdutksktiwibwmllfx'
$tokenPath = Join-Path (Split-Path -Parent $PSScriptRoot) '.supabase-mcp-token'

if (-not (Test-Path -LiteralPath $tokenPath)) {
  [Console]::Error.WriteLine(
    "Supabase MCP: token file not found at $tokenPath. Run scripts/set-supabase-token.ps1 first."
  )
  exit 1
}

$token = (Get-Content -LiteralPath $tokenPath -Raw).Trim()
if ([string]::IsNullOrWhiteSpace($token)) {
  [Console]::Error.WriteLine("Supabase MCP: token file is empty: $tokenPath")
  exit 1
}

$env:SUPABASE_ACCESS_TOKEN = $token

# Keep stdout clean: MCP uses stdio for JSON-RPC. npx writes install progress to
# stderr, which is safe.
& npx -y '@supabase/mcp-server-supabase@latest' "--project-ref=$projectRef"
exit $LASTEXITCODE
