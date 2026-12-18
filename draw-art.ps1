# Draws avatar.png (512x512) and banner.png (1360x480) for the Night Manager bot.
Add-Type -AssemblyName System.Drawing
$dir = $PSScriptRoot

function New-BellPath([float]$cx, [float]$top, [float]$w, [float]$h) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $hw = $w / 2
    $p.StartFigure()
    $p.AddBezier($cx, $top, ($cx + $hw * 0.55), $top, ($cx + $hw * 0.62), ($top + $h * 0.35), ($cx + $hw * 0.70), ($top + $h * 0.65))
    $p.AddBezier(($cx + $hw * 0.70), ($top + $h * 0.65), ($cx + $hw * 0.78), ($top + $h * 0.85), ($cx + $hw), ($top + $h * 0.88), ($cx + $hw), ($top + $h))
    $p.AddLine(($cx + $hw), ($top + $h), ($cx - $hw), ($top + $h))
    $p.AddBezier(($cx - $hw), ($top + $h), ($cx - $hw), ($top + $h * 0.88), ($cx - $hw * 0.78), ($top + $h * 0.85), ($cx - $hw * 0.70), ($top + $h * 0.65))
    $p.AddBezier(($cx - $hw * 0.70), ($top + $h * 0.65), ($cx - $hw * 0.62), ($top + $h * 0.35), ($cx - $hw * 0.55), $top, $cx, $top)
    $p.CloseFigure()
    return $p
}

function Draw-Bell($g, [float]$cx, [float]$top, [float]$w, [float]$h) {
    $brass1 = [System.Drawing.Color]::FromArgb(255, 214, 170, 70)
    $brass2 = [System.Drawing.Color]::FromArgb(255, 110, 70, 20)
    # glow
    for ($i = 6; $i -ge 1; $i--) {
        $a = [int](10 * $i)
        $glow = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb($a, 200, 20, 20))
        $r = $w * (0.55 + 0.08 * $i)
        $g.FillEllipse($glow, ($cx - $r), ($top + $h * 0.55 - $r), ($r * 2), ($r * 2))
        $glow.Dispose()
    }
    # handle knob
    $knob = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.RectangleF(($cx - $w * 0.09), ($top - $w * 0.16), ($w * 0.18), ($w * 0.18))), $brass1, $brass2, 45)
    $g.FillEllipse($knob, ($cx - $w * 0.09), ($top - $w * 0.16), ($w * 0.18), ($w * 0.18))
    # body
    $path = New-BellPath $cx $top $w $h
    $rect = New-Object System.Drawing.RectangleF(($cx - $w / 2), $top, $w, $h)
    $body = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, $brass1, $brass2, 0)
    $blend = New-Object System.Drawing.Drawing2D.ColorBlend(3)
    $blend.Colors = @($brass2, $brass1, $brass2)
    $blend.Positions = @(0.0, 0.35, 1.0)
    $body.InterpolationColors = $blend
    $g.FillPath($body, $path)
    $outline = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 40, 20, 5)), ($w * 0.02)
    $g.DrawPath($outline, $path)
    # rim
    $rimBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 90, 55, 15))
    $g.FillRectangle($rimBrush, ($cx - $w * 0.54), ($top + $h - $h * 0.02), ($w * 1.08), ($h * 0.09))
    # clapper
    $clap = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 60, 35, 10))
    $g.FillEllipse($clap, ($cx - $w * 0.08), ($top + $h + $h * 0.05), ($w * 0.16), ($w * 0.16))
    # blood drip from rim
    $blood = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 150, 0, 0))
    $dx = $cx + $w * 0.30
    $dy = $top + $h + $h * 0.05
    $g.FillRectangle($blood, ($dx - $w * 0.02), ($dy - $h * 0.04), ($w * 0.04), ($h * 0.16))
    $g.FillEllipse($blood, ($dx - $w * 0.035), ($dy + $h * 0.08), ($w * 0.07), ($w * 0.08))
    # crack
    $crack = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(230, 30, 10, 0)), ($w * 0.015)
    $pts = @(
        (New-Object System.Drawing.PointF(($cx - $w * 0.10), ($top + $h * 0.18))),
        (New-Object System.Drawing.PointF(($cx - $w * 0.02), ($top + $h * 0.38))),
        (New-Object System.Drawing.PointF(($cx - $w * 0.12), ($top + $h * 0.55))),
        (New-Object System.Drawing.PointF(($cx - $w * 0.03), ($top + $h * 0.78)))
    )
    $g.DrawLines($crack, $pts)
}

function New-Canvas([int]$w, [int]$h) {
    $bmp = New-Object System.Drawing.Bitmap $w, $h
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'
    $g.TextRenderingHint = 'AntiAliasGridFit'
    $g.InterpolationMode = 'HighQualityBicubic'
    # dark red radial background
    $bg = New-Object System.Drawing.Drawing2D.GraphicsPath
    $bg.AddEllipse((-$w * 0.3), (-$h * 0.3), ($w * 1.6), ($h * 1.6))
    $pgb = New-Object System.Drawing.Drawing2D.PathGradientBrush($bg)
    $pgb.CenterColor = [System.Drawing.Color]::FromArgb(255, 70, 5, 8)
    $pgb.SurroundColors = @([System.Drawing.Color]::FromArgb(255, 8, 2, 3))
    $g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 8, 2, 3))), 0, 0, $w, $h)
    $g.FillPath($pgb, $bg)
    return @($bmp, $g)
}

# ---- Avatar ----
$bmp, $g = New-Canvas 512 512
Draw-Bell $g 256 150 250 230
$bmp.Save((Join-Path $dir "avatar.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()

# ---- Banner ----
$bmp, $g = New-Canvas 1360 480
Draw-Bell $g 230 150 190 175
$title = New-Object System.Drawing.Font("Georgia", 62, [System.Drawing.FontStyle]::Bold)
$sub = New-Object System.Drawing.Font("Georgia", 30, [System.Drawing.FontStyle]::Italic)
$brass = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 214, 170, 70))
$pale = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 200, 180, 170))
$shadow = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(200, 0, 0, 0))
$g.DrawString("DEADBELL HOTEL", $title, $shadow, 444, 154)
$g.DrawString("DEADBELL HOTEL", $title, $brass, 440, 150)
$g.DrawString("The Night Manager is always awake.", $sub, $pale, 446, 262)
$line = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 150, 0, 0)), 4
$g.DrawLine($line, 446, 250, 1180, 250)
$bmp.Save((Join-Path $dir "banner.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
Write-Host "saved avatar.png and banner.png"
