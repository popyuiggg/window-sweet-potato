$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$sourceDir = Join-Path (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../game')).Path 'assets'
$cacheDir = Join-Path $PSScriptRoot '../.cache/room-art'
$null = New-Item -ItemType Directory -Path $cacheDir -Force

foreach ($item in @(
    @{Name='pixel-room.png';Width=384;Height=206}, @{Name='seasons-atlas.png';Width=288;Height=288},
    @{Name='large-pot-cutaway.png';Width=180;Height=196}, @{Name='parcel-states.png';Width=440}, @{Name='foam-box-states.png';Width=440},
    @{Name='terracotta-pot-v2.png';Width=192}, @{Name='painted-terracotta-pot-v2.png';Width=192}, @{Name='large-terracotta-states-v2.png';Width=440},
    @{Name='transparent-water-basket-v2.png';Width=192}, @{Name='hanging-lamp-states.png';Width=240},
    @{Name='small-pots-glazes.png';Width=400}, @{Name='small-pots-clays.png';Width=400},
    @{Name='wall-paintings-jan-jun.png';Width=456}, @{Name='wall-paintings-jul-dec.png';Width=456},
    @{Name='gold-sweet-potato.png';Width=240}, @{Name='gardening-tool-icons.png';Width=384}, @{Name='drying-net-states-v3.png';Width=640}
)) {
    $source = [System.Drawing.Image]::FromFile((Join-Path $sourceDir $item.Name))
    $height = $item.Height
    if (!$height) { $height = [Math]::Round($source.Height * $item.Width / $source.Width) }
    $cache = [System.Drawing.Bitmap]::new($item.Width,$height,[System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    try {
        $graphics = [System.Drawing.Graphics]::FromImage($cache)
        try {
            $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
            $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
            $graphics.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
            $graphics.DrawImage($source,0,0,$item.Width,$height)
        } finally { $graphics.Dispose() }
        $cache.Save((Join-Path $cacheDir $item.Name),[System.Drawing.Imaging.ImageFormat]::Png)
    } finally { $cache.Dispose(); $source.Dispose() }
}
