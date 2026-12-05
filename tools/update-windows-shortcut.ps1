[CmdletBinding()]
param([string]$ShortcutPath)

$ErrorActionPreference = 'Stop'
$appRoot = Split-Path -Parent $PSScriptRoot
$icon = Join-Path $appRoot 'icon.ico'
$launcher = Join-Path $appRoot 'start-paperthink.bat'

if (-not $ShortcutPath) {
    $desktop = [Environment]::GetFolderPath('DesktopDirectory')
    if (-not $desktop) { throw 'The Windows desktop folder could not be resolved.' }
    $ShortcutPath = Join-Path $desktop 'PaperThink.lnk'
}
$ShortcutPath = [IO.Path]::GetFullPath($ShortcutPath)
if ([IO.Path]::GetExtension($ShortcutPath) -ne '.lnk') { throw 'Supply a .lnk shortcut path.' }
if (-not (Test-Path -LiteralPath $icon -PathType Leaf)) { throw "Icon not found: $icon" }
if (-not (Test-Path -LiteralPath $launcher -PathType Leaf)) { throw "Launcher not found: $launcher" }

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($ShortcutPath)
if (-not (Test-Path -LiteralPath $ShortcutPath)) {
    $shortcut.TargetPath = $launcher
    $shortcut.WorkingDirectory = $appRoot
    $shortcut.Description = 'PaperThink'
}
$shortcut.IconLocation = "$icon,0"
$shortcut.Save()

Write-Output $ShortcutPath
