# Signs the packaged executable with signtool.
#
# Usage (cert in the Windows cert store, e.g. Certum SimplySign Desktop):
#   .\build\sign.ps1 -Thumbprint <sha1-thumbprint>
# Usage (PFX file):
#   .\build\sign.ps1 -PfxPath cert.pfx -PfxPassword (Read-Host -AsSecureString)
#
# For SignPath (free for open source), signing happens in CI instead — see
# docs/RELEASING.md.

param(
    [string]$Thumbprint,
    [string]$PfxPath,
    [SecureString]$PfxPassword,
    [string]$Target = "$PSScriptRoot\..\dist\htpc-kiosk-launcher-win32-x64\htpc-kiosk-launcher.exe",
    [string]$TimestampUrl = "http://time.certum.pl"
)

$ErrorActionPreference = 'Stop'

# locate signtool (Windows SDK)
$signtool = Get-Command signtool.exe -ErrorAction SilentlyContinue
if (-not $signtool) {
    $candidates = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" -ErrorAction SilentlyContinue |
        Sort-Object FullName -Descending
    if ($candidates) { $signtool = $candidates[0].FullName } else {
        throw "signtool.exe not found - install the Windows 10/11 SDK (Signing Tools component)"
    }
}
if ($signtool -isnot [string]) { $signtool = $signtool.Source }

if (-not (Test-Path $Target)) { throw "target not found: $Target (run 'npm run pack' first)" }

if ($Thumbprint) {
    & $signtool sign /sha1 $Thumbprint /fd SHA256 /tr $TimestampUrl /td SHA256 $Target
} elseif ($PfxPath) {
    $plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
        [Runtime.InteropServices.Marshal]::SecureStringToBSTR($PfxPassword))
    & $signtool sign /f $PfxPath /p $plain /fd SHA256 /tr $TimestampUrl /td SHA256 $Target
} else {
    throw "provide -Thumbprint or -PfxPath"
}
if ($LASTEXITCODE -ne 0) { throw "signing failed" }

& $signtool verify /pa $Target
if ($LASTEXITCODE -ne 0) { throw "signature verification failed" }
Write-Host "signed and verified: $Target"
