# Generates public/pwa-192.png, pwa-512.png and pwa-maskable-512.png
# from the 3x3 contribution-grid favicon design. No dependencies (GDI+).
Add-Type -AssemblyName System.Drawing

$colors = @('#0e4429', '#26a641', '#39d353', '#26a641', '#39d353', '#0e4429', '#39d353', '#0e4429', '#26a641')
$coords = @(4, 13, 22) # 7x7 squares on a 32-unit canvas, like the favicon

function New-Icon([int]$size, [string]$out, [double]$scale) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.Clear([System.Drawing.ColorTranslator]::FromHtml('#0d1117'))
    $u = $size / 32.0 * $scale
    $offset = ($size - 32.0 * $u) / 2.0
    $i = 0
    foreach ($y in $coords) {
        foreach ($x in $coords) {
            $brush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml($colors[$i]))
            $g.FillRectangle($brush, [single]($offset + $x * $u), [single]($offset + $y * $u), [single](7 * $u), [single](7 * $u))
            $brush.Dispose()
            $i++
        }
    }
    $g.Dispose()
    $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    Write-Output "wrote $out"
}

$pub = Join-Path $PSScriptRoot '..\public'
New-Icon 192 (Join-Path $pub 'pwa-192.png') 1.0
New-Icon 512 (Join-Path $pub 'pwa-512.png') 1.0
# Maskable: shrink art into the 80% safe zone
New-Icon 512 (Join-Path $pub 'pwa-maskable-512.png') 0.72
