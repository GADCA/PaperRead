[CmdletBinding()]
param([string]$BundlePath, [switch]$AfterExit)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
if (-not $BundlePath) { $BundlePath = Join-Path $project 'dist\windows' }
$bundle = (Resolve-Path -LiteralPath $BundlePath).Path
$bundleExe = Join-Path $bundle 'PaperThink.exe'
foreach ($relative in @('PaperThink.exe', 'runtime\node.exe', 'runtime\WebView2Loader.dll', 'app\desktop\backend.mjs', 'app\client.js')) {
    if (-not (Test-Path -LiteralPath (Join-Path $bundle $relative) -PathType Leaf)) {
        throw "Incomplete Windows build: $relative"
    }
}

$desktop = [Environment]::GetFolderPath('DesktopDirectory')
$programs = [Environment]::GetFolderPath('Programs')
$localData = [Environment]::GetFolderPath('LocalApplicationData')
if (-not $desktop -or -not $programs -or -not $localData) { throw 'Windows user folders could not be resolved.' }
$appHome = [IO.Path]::GetFullPath((Join-Path $localData 'PaperThink'))
$install = Join-Path $appHome 'WindowsApp'
$installedExe = Join-Path $install 'PaperThink.exe'
$desktopExe = Join-Path $desktop 'PaperThink.exe'
$desktopLink = Join-Path $desktop 'PaperThink.lnk'
$startMenuLink = Join-Path $programs 'PaperThink.lnk'
$legacyLauncher = Join-Path $project 'start-paperread.bat'
$browserLauncher = Join-Path $project 'start-paperthink.bat'
$legacyServer = Join-Path $project 'server.js'
$legacyInstalledExe = Join-Path $localData 'PaperRead\WindowsApp\PaperRead.exe'
$legacyDesktopExe = Join-Path $desktop 'PaperRead.exe'
$legacyDesktopLink = Join-Path $desktop 'PaperRead.lnk'
$legacyMenuLink = Join-Path $programs 'PaperRead.lnk'
$applicationProcesses = @('PaperRead', 'PaperThink')

if (-not $AfterExit -and (Test-Path -LiteralPath $install) -and (Get-Process -Name $applicationProcesses -ErrorAction SilentlyContinue)) {
    throw 'Close PaperThink or the earlier PaperRead application before updating its Windows program, or use -AfterExit.'
}
if (Test-Path -LiteralPath $desktopExe) {
    $current = (Get-FileHash -LiteralPath $desktopExe).Hash
    $owned = (Test-Path -LiteralPath $installedExe -PathType Leaf) -and (Get-FileHash -LiteralPath $installedExe).Hash -eq $current
    if (-not $owned) { throw "Cannot replace an unrelated executable: $desktopExe" }
}
if ((Test-Path -LiteralPath $install) -and -not (Test-Path -LiteralPath (Join-Path $install 'app\desktop\backend.mjs') -PathType Leaf)) {
    throw "Cannot replace an unrelated folder: $install"
}

$suffix = [guid]::NewGuid().ToString('N')
$stage = Join-Path $appHome "WindowsApp.staging-$suffix"
$backup = Join-Path $appHome "WindowsApp.previous-$suffix"
New-Item -ItemType Directory -Path $stage -Force | Out-Null
foreach ($relative in @('PaperThink.exe', 'app', 'runtime')) {
    Copy-Item -LiteralPath (Join-Path $bundle $relative) -Destination $stage -Recurse
}
if ((Get-FileHash -LiteralPath (Join-Path $stage 'PaperThink.exe')).Hash -ne (Get-FileHash -LiteralPath $bundleExe).Hash) {
    throw 'The copy did not preserve the Windows executable.'
}
if ($AfterExit -and (Test-Path -LiteralPath $install)) { Write-Output "Update staged at $stage. Waiting for the current application to close." }

# The two names are siblings under the per-user PaperThink directory.
if ((Split-Path -Parent $install) -ne $appHome -or (Split-Path -Parent $stage) -ne $appHome -or (Split-Path -Parent $backup) -ne $appHome) {
    throw 'Unexpected Windows installation path.'
}
$launchLock = New-Object Threading.Mutex($false, 'Local\PaperRead.Desktop.4318')
$installLock = New-Object Threading.Mutex($false, 'Local\PaperThink.Install')
$ownsLock = $false
$ownsInstallLock = $false
try {
    try { $ownsInstallLock = $installLock.WaitOne(0) }
    catch [Threading.AbandonedMutexException] { $ownsInstallLock = $true }
    if (-not $ownsInstallLock) { throw 'A PaperThink installation is already in progress.' }

    # A first install uses a separate directory and can coexist with a running
    # legacy window. Replacing PaperThink in place requires the shared launch lock.
    $updating = Test-Path -LiteralPath $install
    while ($updating) {
        try { $ownsLock = $launchLock.WaitOne(0) }
        catch [Threading.AbandonedMutexException] { $ownsLock = $true }
        if ($ownsLock -and -not (Get-Process -Name $applicationProcesses -ErrorAction SilentlyContinue)) { break }
        if (-not $AfterExit) { throw 'Close PaperThink or the earlier PaperRead application before updating its Windows program.' }
        if ($ownsLock) { $launchLock.ReleaseMutex(); $ownsLock = $false }
        Start-Sleep -Milliseconds 400
    }
    if ($updating) { Rename-Item -LiteralPath $install -NewName (Split-Path -Leaf $backup) }
    try { Rename-Item -LiteralPath $stage -NewName 'WindowsApp' }
    catch {
        if (Test-Path -LiteralPath $backup) { Rename-Item -LiteralPath $backup -NewName 'WindowsApp' }
        throw
    }
    Copy-Item -LiteralPath $installedExe -Destination $desktopExe -Force
} finally {
    if ($ownsLock) { $launchLock.ReleaseMutex() }
    $launchLock.Dispose()
    if ($ownsInstallLock) { $installLock.ReleaseMutex() }
    $installLock.Dispose()
}
$shell = New-Object -ComObject WScript.Shell
$menu = $shell.CreateShortcut($startMenuLink)
$isLegacy = $menu.Arguments -eq ('"' + $legacyServer + '" --open') -or $menu.TargetPath -eq $legacyLauncher
if (-not (Test-Path -LiteralPath $startMenuLink) -or $isLegacy -or $menu.TargetPath -eq $installedExe) {
    $menu.TargetPath = $installedExe
    $menu.Arguments = ''
    $menu.WorkingDirectory = $install
    $menu.IconLocation = "$installedExe,0"
    $menu.Description = 'PaperThink'
    $menu.WindowStyle = 1
    $menu.Save()
}

if (Test-Path -LiteralPath $desktopLink -PathType Leaf) {
    $old = $shell.CreateShortcut($desktopLink)
    if ($old.TargetPath -in @($legacyLauncher, $browserLauncher) -or $old.Arguments -eq ('"' + $legacyServer + '" --open')) {
        Move-Item -LiteralPath $desktopLink -Destination (Join-Path $appHome "PaperThink-browser-shortcut-$suffix.lnk")
    }
}

# Preserve a recoverable copy when retiring a launch entry owned by the old brand.
$legacyDesktopRunning = Get-Process -Name 'PaperRead' -ErrorAction SilentlyContinue | Where-Object Path -eq $legacyDesktopExe
if (-not $legacyDesktopRunning -and (Test-Path -LiteralPath $legacyDesktopExe -PathType Leaf) -and (Test-Path -LiteralPath $legacyInstalledExe -PathType Leaf) -and
    ((Get-FileHash -LiteralPath $legacyDesktopExe).Hash -eq (Get-FileHash -LiteralPath $legacyInstalledExe).Hash)) {
    Move-Item -LiteralPath $legacyDesktopExe -Destination (Join-Path $appHome "PaperRead-desktop-$suffix.exe")
}
foreach ($entry in @(
    @{ Path = $legacyDesktopLink; Name = 'desktop' },
    @{ Path = $legacyMenuLink; Name = 'start-menu' }
)) {
    if (-not (Test-Path -LiteralPath $entry.Path -PathType Leaf)) { continue }
    $old = $shell.CreateShortcut($entry.Path)
    if ($old.TargetPath -in @($legacyInstalledExe, $legacyDesktopExe, $legacyLauncher) -or
        $old.Arguments -eq ('"' + $legacyServer + '" --open')) {
        Move-Item -LiteralPath $entry.Path -Destination (Join-Path $appHome "PaperRead-$($entry.Name)-$suffix.lnk")
    }
}
Write-Output $desktopExe
