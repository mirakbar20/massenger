#requires -Version 5.1
# Stores a Supabase Personal Access Token outside config and restricts its ACL.
# Run it yourself in a terminal; the token is never printed.
$ErrorActionPreference = 'Stop'

$tokenPath = Join-Path (Split-Path -Parent $PSScriptRoot) '.supabase-mcp-token'
$secure = Read-Host -AsSecureString "Paste Supabase PAT (input hidden)"
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}

$token = $token.Trim()
if ([string]::IsNullOrWhiteSpace($token)) {
  throw 'Token is empty.'
}

[IO.File]::WriteAllText($tokenPath, $token, (New-Object Text.UTF8Encoding($false)))

# Current user read-only, no inheritance.
$user = "$env:USERDOMAIN\$env:USERNAME"
& icacls.exe $tokenPath /inheritance:r /grant:r "${user}:(R)" | Out-Null

Write-Host "Saved token to $tokenPath"
Write-Host "Now restart Kilo (or reload the window) so the MCP server starts."
