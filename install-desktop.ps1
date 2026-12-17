param([string] $BuildRoot = (Join-Path $PSScriptRoot 'dist'))
$ErrorActionPreference = 'Stop'
$appFolder = Join-Path $env:LOCALAPPDATA 'Programs\AllianceBrowser'
$destination = Join-Path $appFolder 'Alliance'
$desktopExe = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Alliance.exe'
$compiler = Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$source = Join-Path $BuildRoot 'Alliance'
$launcher = Join-Path $BuildRoot 'AllianceLauncher.exe'
if (!(Test-Path -LiteralPath (Join-Path $source 'Alliance.exe'))) { throw 'Build Alliance first.' }
if ((Test-Path -LiteralPath $desktopExe) -and !(Test-Path -LiteralPath (Join-Path $appFolder 'desktop-installed'))) { throw 'An unrelated Alliance.exe already exists on the desktop.' }
if (Get-Process Alliance -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq (Join-Path $destination 'Alliance.exe') }) { throw 'Close the installed Alliance first.' }
& $compiler /nologo /target:winexe /optimize+ /codepage:65001 /reference:System.Windows.Forms.dll "/win32icon:$PSScriptRoot\app.ico" "/out:$launcher" "$PSScriptRoot\Launcher.cs"
if ($LASTEXITCODE) { throw 'Launcher build failed.' }
New-Item -ItemType Directory -Path $destination -Force | Out-Null
Get-ChildItem -LiteralPath $source | Copy-Item -Destination $destination -Recurse -Force
$feed = Join-Path $PSScriptRoot 'dist\updates\alliance.json'
if (Test-Path -LiteralPath $feed) {
    $updates = Join-Path $appFolder 'updates'
    New-Item -ItemType Directory -Path $updates -Force | Out-Null
    Copy-Item -LiteralPath $feed -Destination $updates -Force
}
Copy-Item -LiteralPath $launcher -Destination $desktopExe -Force
Set-Content -LiteralPath (Join-Path $appFolder 'desktop-installed') -Value $desktopExe
Get-Item -LiteralPath $desktopExe | Select-Object FullName, Length
