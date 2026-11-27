Add-Type -AssemblyName System.Drawing
$workspace = Split-Path -Parent $PSScriptRoot
$resources = Join-Path $workspace 'resources'
$public = Join-Path $workspace 'public'
New-Item -ItemType Directory -Force -Path $resources, $public | Out-Null
$bitmap = [Drawing.Bitmap]::new(256, 256)
$graphics = [Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.Clear([Drawing.Color]::Transparent)
$shape = [Drawing.Drawing2D.GraphicsPath]::new()
$shape.AddArc(8, 8, 64, 64, 180, 90)
$shape.AddArc(184, 8, 64, 64, 270, 90)
$shape.AddArc(184, 184, 64, 64, 0, 90)
$shape.AddArc(8, 184, 64, 64, 90, 90)
$shape.CloseFigure()
$brush = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(12, 98, 86))
$graphics.FillPath($brush, $shape)
$font = [Drawing.Font]::new('Segoe UI', 152, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
$graphics.DrawString('w', $font, [Drawing.Brushes]::White, 35, 17)
$dot = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(203, 224, 129))
$graphics.FillEllipse($dot, 169, 166, 35, 35)
$bitmap.Save((Join-Path $public 'icon.png'), [Drawing.Imaging.ImageFormat]::Png)
$pngBytes = [IO.File]::ReadAllBytes((Join-Path $public 'icon.png'))
$stream = [IO.File]::Create((Join-Path $resources 'icon.ico'))
$writer = [IO.BinaryWriter]::new($stream)
$writer.Write([uint16]0); $writer.Write([uint16]1); $writer.Write([uint16]1)
$writer.Write([byte]0); $writer.Write([byte]0); $writer.Write([byte]0); $writer.Write([byte]0)
$writer.Write([uint16]1); $writer.Write([uint16]32)
$writer.Write([uint32]$pngBytes.Length); $writer.Write([uint32]22); $writer.Write($pngBytes)
$writer.Dispose(); $graphics.Dispose(); $bitmap.Dispose(); $font.Dispose(); $brush.Dispose(); $dot.Dispose(); $shape.Dispose()
