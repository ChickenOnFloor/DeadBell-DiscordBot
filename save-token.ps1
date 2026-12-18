# Saves the bot token to deadbell-bot\.env without showing it on screen.
$secure = Read-Host "Paste your bot token (it stays hidden), then press Enter" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr).Trim()
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}
if (-not $plain) { Write-Host "Nothing pasted, nothing saved."; exit 1 }
$path = Join-Path $PSScriptRoot ".env"
[IO.File]::WriteAllText($path, "DISCORD_BOT_TOKEN=$plain")
$plain = $null
Write-Host "Saved. Tell Claude it's done."
