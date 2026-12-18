# Draws header images (1200x300) for the bot's panels into deadbell-bot\art\.
Add-Type -AssemblyName System.Drawing
$out = Join-Path $PSScriptRoot "art"
New-Item -ItemType Directory -Force $out | Out-Null

function C($a, $r, $g, $b) { [System.Drawing.Color]::FromArgb($a, $r, $g, $b) }

function Draw-Bell($g, [float]$cx, [float]$top, [float]$w, [float]$h, $accent) {
    $brass1 = C 255 214 170 70; $brass2 = C 255 110 70 20
    for ($i = 6; $i -ge 1; $i--) {
        $glow = New-Object System.Drawing.SolidBrush (C ([int](9 * $i)) $accent.R $accent.G $accent.B)
        $r = $w * (0.55 + 0.09 * $i)
        $g.FillEllipse($glow, ($cx - $r), ($top + $h * 0.55 - $r), ($r * 2), ($r * 2)); $glow.Dispose()
    }
    $g.FillEllipse((New-Object System.Drawing.SolidBrush $brass1), ($cx - $w * 0.09), ($top - $w * 0.16), ($w * 0.18), ($w * 0.18))
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath; $hw = $w / 2
    $p.AddBezier($cx, $top, ($cx + $hw * 0.55), $top, ($cx + $hw * 0.62), ($top + $h * 0.35), ($cx + $hw * 0.70), ($top + $h * 0.65))
    $p.AddBezier(($cx + $hw * 0.70), ($top + $h * 0.65), ($cx + $hw * 0.78), ($top + $h * 0.85), ($cx + $hw), ($top + $h * 0.88), ($cx + $hw), ($top + $h))
    $p.AddLine(($cx + $hw), ($top + $h), ($cx - $hw), ($top + $h))
    $p.AddBezier(($cx - $hw), ($top + $h), ($cx - $hw), ($top + $h * 0.88), ($cx - $hw * 0.78), ($top + $h * 0.85), ($cx - $hw * 0.70), ($top + $h * 0.65))
    $p.AddBezier(($cx - $hw * 0.70), ($top + $h * 0.65), ($cx - $hw * 0.62), ($top + $h * 0.35), ($cx - $hw * 0.55), $top, $cx, $top)
    $p.CloseFigure()
    $body = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.RectangleF(($cx - $hw), $top, $w, $h)), $brass1, $brass2, 0)
    $blend = New-Object System.Drawing.Drawing2D.ColorBlend(3); $blend.Colors = @($brass2, $brass1, $brass2); $blend.Positions = @(0.0, 0.35, 1.0)
    $body.InterpolationColors = $blend
    $g.FillPath($body, $p)
    $g.DrawPath((New-Object System.Drawing.Pen (C 255 40 20 5), ($w * 0.025)), $p)
    $g.FillRectangle((New-Object System.Drawing.SolidBrush (C 255 90 55 15)), ($cx - $w * 0.54), ($top + $h - $h * 0.02), ($w * 1.08), ($h * 0.09))
    $g.FillEllipse((New-Object System.Drawing.SolidBrush (C 255 60 35 10)), ($cx - $w * 0.08), ($top + $h + $h * 0.05), ($w * 0.16), ($w * 0.16))
    $crack = New-Object System.Drawing.Pen (C 230 30 10 0), ($w * 0.018)
    $g.DrawLines($crack, @((New-Object System.Drawing.PointF(($cx - $w * 0.10), ($top + $h * 0.18))), (New-Object System.Drawing.PointF(($cx - $w * 0.02), ($top + $h * 0.38))), (New-Object System.Drawing.PointF(($cx - $w * 0.12), ($top + $h * 0.55))), (New-Object System.Drawing.PointF(($cx - $w * 0.03), ($top + $h * 0.78)))))
}

function New-Header([string]$file, [string]$title, [string]$sub, $accent) {
    $W = 1200; $H = 300
    $bmp = New-Object System.Drawing.Bitmap $W, $H
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
    # background: near-black with accent glow on the left
    $g.FillRectangle((New-Object System.Drawing.SolidBrush (C 255 10 4 6)), 0, 0, $W, $H)
    $bg = New-Object System.Drawing.Drawing2D.GraphicsPath
    $bg.AddEllipse(-420, -380, 1300, 1060)
    $pgb = New-Object System.Drawing.Drawing2D.PathGradientBrush($bg)
    $pgb.CenterColor = C 255 ([int]($accent.R * 0.45)) ([int]($accent.G * 0.45)) ([int]($accent.B * 0.45))
    $pgb.SurroundColors = @(C 0 10 4 6)
    $g.FillPath($pgb, $bg)
    # faint hallway lines
    $ln = New-Object System.Drawing.Pen (C 18 255 255 255), 1
    for ($x = 330; $x -lt $W; $x += 46) { $g.DrawLine($ln, $x, 0, ($x + 120), $H) }
    # bottom accent bar
    $g.FillRectangle((New-Object System.Drawing.SolidBrush $accent), 0, ($H - 8), $W, 8)
    Draw-Bell $g 150 92 132 120 $accent
    # text
    $tf = New-Object System.Drawing.Font("Georgia", 64, [System.Drawing.FontStyle]::Bold)
    $sf = New-Object System.Drawing.Font("Georgia", 24, [System.Drawing.FontStyle]::Italic)
    $kf = New-Object System.Drawing.Font("Georgia", 15, [System.Drawing.FontStyle]::Bold)
    $g.DrawString("DEADBELL HOTEL", $kf, (New-Object System.Drawing.SolidBrush (C 255 150 120 60)), 318, 70)
    $g.DrawString($title, $tf, (New-Object System.Drawing.SolidBrush (C 220 0 0 0)), 314, 96)
    $g.DrawString($title, $tf, (New-Object System.Drawing.SolidBrush (C 255 226 184 84)), 310, 92)
    $g.DrawLine((New-Object System.Drawing.Pen $accent, 3), 318, 190, 760, 190)
    $g.DrawString($sub, $sf, (New-Object System.Drawing.SolidBrush (C 255 205 190 180)), 314, 200)
    $bmp.Save((Join-Path $out $file), [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
}

$red = C 255 170 20 20; $gold = C 255 201 162 39; $purple = C 255 120 50 190; $yt = C 255 230 20 50; $blue = C 255 88 101 242; $green = C 255 60 150 90
New-Header "welcome.png"  "WELCOME"      "Check-in is complete. The lift only goes up." $red
New-Header "rules.png"    "HOUSE RULES"  "Break them and the bell rings for you." $gold
New-Header "roles.png"    "PICK YOUR PINGS" "React below. The hotel will call you." $blue
New-Header "support.png"  "FRONT DESK"   "Ring the bell. Staff will answer." $green
New-Header "youtube.png"  "CREATOR CORNER" "Videos from the guests who made it out." $yt
New-Header "peeks.png"    "SNEAK PEEKS"  "What's waiting on the next floor..." $purple
New-Header "verify.png"   "CHECK-IN"     "Prove you're a guest, not a ghost." $green
Write-Host "headers saved"
