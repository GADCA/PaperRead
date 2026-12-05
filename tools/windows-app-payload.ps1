function Copy-PaperThinkAppPayload([string]$Project, [string]$Destination) {
    New-Item -ItemType Directory -Path $Destination -Force | Out-Null
    $desktop = Join-Path $Destination 'desktop'
    New-Item -ItemType Directory -Path $desktop -Force | Out-Null
    foreach ($relative in @('server.js', 'package.json', 'client.js', 'icon.png', 'icon.ico', 'assets', 'lib', 'vendor', 'examples')) {
        Copy-Item -LiteralPath (Join-Path $Project $relative) -Destination $Destination -Recurse -Force
    }
    Copy-Item -LiteralPath (Join-Path $Project 'desktop\backend.mjs') -Destination $desktop -Force
}
