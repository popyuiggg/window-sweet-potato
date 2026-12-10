$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$gameDir = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../game')).Path
$sourceDir = Join-Path $gameDir 'assets'
$cacheDir = Join-Path $gameDir 'room-art'
$artwork = Get-Content -LiteralPath (Join-Path $gameDir 'room-art.json') -Raw | ConvertFrom-Json -AsHashtable
$null = New-Item -ItemType Directory -Path $cacheDir -Force

foreach ($name in $artwork.Keys) {
    $item = $artwork[$name]
    $source = [System.Drawing.Image]::FromFile((Join-Path $sourceDir $item.file))
    $height = $item.height
    if (!$height) { $height = [Math]::Round($source.Height * $item.width / $source.Width) }
    $cache = [System.Drawing.Bitmap]::new($item.width,$height,[System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    try {
        $graphics = [System.Drawing.Graphics]::FromImage($cache)
        try {
            $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
            $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
            $graphics.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
            $graphics.DrawImage($source,0,0,$item.width,$height)
        } finally { $graphics.Dispose() }
        $cache.Save((Join-Path $cacheDir "$name.png"),[System.Drawing.Imaging.ImageFormat]::Png)
    } finally { $cache.Dispose(); $source.Dispose() }
}
