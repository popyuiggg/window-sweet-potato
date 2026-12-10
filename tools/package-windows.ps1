param(
    [string]$OutputDirectory = 'dist'
)

$ErrorActionPreference = 'Stop'
if (!$IsWindows) { throw 'Build the Windows x64 archive on Windows with PowerShell 7.' }

$project = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$version = (Get-Content -Raw -LiteralPath (Join-Path $project 'package.json') | ConvertFrom-Json).version
$archiveName = "window-sweet-potato-$version-windows-x64.zip"
if (![IO.Path]::IsPathRooted($OutputDirectory)) { $OutputDirectory = Join-Path $project $OutputDirectory }
$destination = (New-Item -Force -ItemType Directory -Path $OutputDirectory).FullName
$work = (New-Item -Force -ItemType Directory -Path (Join-Path $project 'work')).FullName
$electron = Join-Path $project 'node_modules/electron/dist'
$electronExe = Join-Path $electron 'electron.exe'
if (!(Test-Path -LiteralPath $electronExe -PathType Leaf)) { throw 'Run npm ci with the Windows x64 Electron distribution first.' }

$program = [IO.BinaryReader]::new([IO.File]::OpenRead($electronExe))
try {
    $program.BaseStream.Position = 0x3c
    $program.BaseStream.Position = $program.ReadUInt32()
    if ($program.ReadUInt32() -ne 0x4550 -or $program.ReadUInt16() -ne 0x8664) {
        throw 'The Electron runtime must be Windows x64.'
    }
}
finally { $program.Dispose() }

$nodeVersion = 'v24.19.0'
# Node.js release checksums, https://nodejs.org/en/blog/release/v24.19.0#shasums
$nodeHash = '57F71AB3652E797D84ACDDC79C81CC9FF1C6DDB2A1974CDB83F00FEE9BFF4C73'
$nodeFolder = "node-$nodeVersion-win-x64"
$nodeArchive = Join-Path $work "$nodeFolder.zip"
$stage = (New-Item -ItemType Directory -Path (Join-Path $work ('windows-package-' + [guid]::NewGuid().ToString('N')))).FullName
try {
    if (!(Test-Path -LiteralPath $nodeArchive)) {
        Invoke-WebRequest -Uri "https://nodejs.org/dist/$nodeVersion/$nodeFolder.zip" -OutFile (Join-Path $stage "$nodeFolder.zip")
        if ((Get-FileHash -LiteralPath (Join-Path $stage "$nodeFolder.zip") -Algorithm SHA256).Hash -ne $nodeHash) {
            throw 'The downloaded Node.js archive does not match its release checksum.'
        }
        Move-Item -LiteralPath (Join-Path $stage "$nodeFolder.zip") -Destination $nodeArchive
    }
    if ((Get-FileHash -LiteralPath $nodeArchive -Algorithm SHA256).Hash -ne $nodeHash) {
        throw "The cached Node.js archive does not match its release checksum. Replace $nodeArchive with the official archive."
    }

    $bundle = Join-Path $stage 'WindowSweetPotato'
    $app = Join-Path $bundle 'resources/app'
    $game = Join-Path $app 'game'
    $runtime = Join-Path $bundle 'runtime'
    New-Item -ItemType Directory -Path $game, $runtime | Out-Null

    Get-ChildItem -LiteralPath $electron -Exclude 'resources', 'electron.exe' | Copy-Item -Destination $bundle -Recurse
    Copy-Item -LiteralPath $electronExe -Destination (Join-Path $bundle 'WindowSweetPotato.exe')

    $nodeZip = [IO.Compression.ZipFile]::OpenRead($nodeArchive)
    try {
        foreach ($file in @('node.exe', 'LICENSE')) {
            $entry = $nodeZip.GetEntry("$nodeFolder/$file")
            if (!$entry) { throw "Missing Node.js archive entry $file." }
            $target = if ($file -eq 'LICENSE') { 'LICENSE.txt' } else { $file }
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $runtime $target))
        }
    }
    finally { $nodeZip.Dispose() }

    $gameFiles = @(
        'app.js', 'garden.cjs', 'index.html', 'leaf-development.cjs', 'mcp.mjs', 'pixel.js', 'pot-catalog.cjs',
        'room-art.json', 'scene-layout.cjs', 'server.cjs', 'service-config.cjs', 'service-lifecycle.cjs', 'service-owner.cjs',
        'service-tray.cjs', 'service-tray.ico', 'service-tray.ps1', 'style.css', 'third-party-notices.txt', '试玩说明.md'
    )
    $gameSource = Join-Path $project 'game'
    foreach ($file in $gameFiles) { Copy-Item -LiteralPath (Join-Path $gameSource $file) -Destination $game }
    foreach ($directory in @('desktop', 'room-art')) {
        Copy-Item -LiteralPath (Join-Path $gameSource $directory) -Destination $game -Recurse
    }

    $templates = Join-Path $PSScriptRoot 'windows-package'
    foreach ($file in @('configure.cjs', 'main.cjs', 'mcp.cjs')) {
        Copy-Item -LiteralPath (Join-Path $templates $file) -Destination $app
    }
    Copy-Item -LiteralPath (Join-Path $templates 'start-service.cmd'), (Join-Path $templates 'mcp-config.example.json') -Destination $bundle
    $quickStart = [IO.File]::ReadAllText((Join-Path $templates 'quick-start.txt'))
    [IO.File]::WriteAllText((Join-Path $bundle '快速开始.txt'), $quickStart, [Text.UTF8Encoding]::new($true))

    Copy-Item -LiteralPath (Join-Path $project 'docs') -Destination $app -Recurse
    Copy-Item -LiteralPath (Join-Path $project 'README.md') -Destination $app
    @{
        name = 'window-sweet-potato'
        productName = '窗边番薯'
        version = $version
        main = 'main.cjs'
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $app 'package.json') -Encoding utf8

    $stagedArchive = Join-Path $stage $archiveName
    [IO.Compression.ZipFile]::CreateFromDirectory($bundle, $stagedArchive, 'Optimal', $true)
    $hash = (Get-FileHash -LiteralPath $stagedArchive -Algorithm SHA256).Hash.ToLowerInvariant()
    $archivePath = Join-Path $destination $archiveName
    Move-Item -Force -LiteralPath $stagedArchive -Destination $archivePath
    "$hash  $archiveName" | Set-Content -LiteralPath "$archivePath.sha256" -Encoding ascii
    Write-Output $archivePath
    Write-Output "$archivePath.sha256"
}
finally {
    $resolvedStage = (Resolve-Path -LiteralPath $stage).Path
    if ([IO.Path]::GetDirectoryName($resolvedStage) -eq $work -and [IO.Path]::GetFileName($resolvedStage) -match '^windows-package-[0-9a-f]{32}$') {
        Remove-Item -LiteralPath $resolvedStage -Recurse -Force
    }
}
