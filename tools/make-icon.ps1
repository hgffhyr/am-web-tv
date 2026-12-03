# Build app.ico (multi-size) + build/splash.png from the Aerial mark.
# Redrawn at high resolution so 16px and 256px are both crisp.
Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $root) { $root = (Get-Location).Path }
$outIco = Join-Path $root 'app.ico'
$outSplash = Join-Path $root 'build\splash.png'

$C1    = [System.Drawing.Color]::FromArgb(255, 52, 193, 174)    # #34C1AE
$C2    = [System.Drawing.Color]::FromArgb(255, 85, 106, 230)    # #556AE6
$WHITE = [System.Drawing.Color]::White
$ARGB  = [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
$PNG   = [System.Drawing.Imaging.ImageFormat]::Png

function New-RoundedPath([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $p = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

# 1024 master, transparent outside the rounded square
$S = 1024
$master = [System.Drawing.Bitmap]::new($S, $S, $ARGB)
$g = [System.Drawing.Graphics]::FromImage($master)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.Clear([System.Drawing.Color]::Transparent)

$pad = 46
$size = $S - $pad * 2
$path = New-RoundedPath $pad $pad $size $size 228
$pA = [System.Drawing.PointF]::new($pad, $pad)
$pB = [System.Drawing.PointF]::new($pad + $size, $pad + $size)
$brush = [System.Drawing.Drawing2D.LinearGradientBrush]::new($pA, $pB, $C1, $C2)
$g.FillPath($brush, $path)

# white arch: wide shallow doorway, thick round caps
$pen = [System.Drawing.Pen]::new($WHITE, 66)
$pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$archPen = $pen
$ap = [System.Drawing.Drawing2D.GraphicsPath]::new()
$ap.AddBezier(236, 648, 236, 236, 788, 236, 788, 648)
$g.DrawPath($archPen, $ap)
$ap.Dispose()

$g.Dispose(); $brush.Dispose(); $pen.Dispose()

# ---- splash 512, transparent ----
$sp = [System.Drawing.Bitmap]::new(512, 512, $ARGB)
$gs = [System.Drawing.Graphics]::FromImage($sp)
$gs.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$gs.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$gs.DrawImage($master, 0, 0, 512, 512)
$gs.Dispose()
$null = New-Item -ItemType Directory -Force (Split-Path $outSplash)
$sp.Save($outSplash, $PNG)
$sp.Dispose()

# ---- sizes ----
$sizes = @(16, 24, 32, 48, 64, 128, 256)
$pngs = @()
foreach ($sz in $sizes) {
  $b = [System.Drawing.Bitmap]::new($sz, $sz, $ARGB)
  $gb = [System.Drawing.Graphics]::FromImage($b)
  $gb.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $gb.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $gb.DrawImage($master, 0, 0, $sz, $sz)
  $gb.Dispose()
  $ms = [System.IO.MemoryStream]::new()
  $b.Save($ms, $PNG)
  $pngs += ,@($sz, $ms.ToArray())
  $ms.Dispose(); $b.Dispose()
}
$master.Dispose()

# ---- pack ICO ----
$fs = [System.IO.File]::Create($outIco)
$bw = [System.IO.BinaryWriter]::new($fs)
$bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]$pngs.Count)
$offset = 6 + 16 * $pngs.Count
foreach ($e in $pngs) {
  $sz = $e[0]; $data = $e[1]
  $dim = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }
  $bw.Write($dim); $bw.Write($dim)
  $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([UInt16]1); $bw.Write([UInt16]32)
  $bw.Write([UInt32]$data.Length); $bw.Write([UInt32]$offset)
  $offset += $data.Length
}
foreach ($e in $pngs) { $bw.Write($e[1]) }
$bw.Flush(); $bw.Close(); $fs.Close()

"ico    -> $outIco  ($([math]::Round((Get-Item $outIco).Length/1KB,1)) KB, $($sizes -join '/'))"
"splash -> $outSplash"
