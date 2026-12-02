Add-Type -AssemblyName System.Drawing

$out = "C:\Users\24368\Doubao\chats\2026-12-02\new-chat-1\am-web-tv\app.ico"
$size = 256
$bmp = New-Object System.Drawing.Bitmap $size, $size
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = "AntiAlias"
$g.TextRenderingHint = "AntiAliasGridFit"

# 圆角深色底 + 音乐红渐变
$path = [System.Drawing.Drawing2D.GraphicsPath]::new()
$r = 56
$w = $size - 1
$path.AddArc(0, 0, $r, $r, 180, 90)
$path.AddArc($w - $r, 0, $r, $r, 270, 90)
$path.AddArc($w - $r, $w - $r, $r, $r, 0, 90)
$path.AddArc(0, $w - $r, $r, $r, 90, 90)
$path.CloseFigure()

$rect = New-Object System.Drawing.Rectangle 0, 0, $size, $size
$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.Color]::FromArgb(255, 250, 45, 72)), ([System.Drawing.Color]::FromArgb(255, 120, 12, 40)), 60
$g.FillPath($brush, $path)

# 白色音符（♪ 用字体绘制）
$font = New-Object System.Drawing.Font "Segoe UI Symbol", 150, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
$fmt = [System.Drawing.StringFormat]::new()
$fmt.Alignment = "Center"
$fmt.LineAlignment = "Center"
$white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
$g.DrawString([char]0x266A, $font, $white, (New-Object System.Drawing.RectangleF 0, -6, $size, $size), $fmt)

$g.Dispose()

# 存成 PNG 再封 ICO（Vista+ 支持 PNG 负载）
$ms = New-Object System.IO.MemoryStream
$bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
$png = $ms.ToArray()
$bmp.Dispose(); $ms.Dispose()

$fs = [System.IO.File]::Create($out)
$bw = [System.IO.BinaryWriter]::new($fs)
$bw.Write([UInt16]0)          # reserved
$bw.Write([UInt16]1)          # type = icon
$bw.Write([UInt16]1)          # count
$bw.Write([Byte]0)            # width 256
$bw.Write([Byte]0)            # height 256
$bw.Write([Byte]0)            # colors
$bw.Write([Byte]0)            # reserved
$bw.Write([UInt16]1)          # planes
$bw.Write([UInt16]32)         # bpp
$bw.Write([UInt32]$png.Length)
$bw.Write([UInt32]22)         # offset
$bw.Write($png)
$bw.Flush(); $bw.Close(); $fs.Close()
"图标已生成: $out ($([math]::Round((Get-Item $out).Length/1024,1)) KB)"
