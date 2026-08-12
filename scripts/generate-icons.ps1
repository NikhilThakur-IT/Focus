param(
    [string]$OutputDirectory = (Join-Path $PSScriptRoot "..\assets")
)

Add-Type -AssemblyName System.Drawing

$resolvedOutput = [System.IO.Path]::GetFullPath($OutputDirectory)
[System.IO.Directory]::CreateDirectory($resolvedOutput) | Out-Null

function New-RoundedRectanglePath {
    param(
        [single]$X,
        [single]$Y,
        [single]$Width,
        [single]$Height,
        [single]$Radius
    )

    $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $diameter = $Radius * 2
    $path.AddArc($X, $Y, $diameter, $diameter, 180, 90)
    $path.AddArc($X + $Width - $diameter, $Y, $diameter, $diameter, 270, 90)
    $path.AddArc($X + $Width - $diameter, $Y + $Height - $diameter, $diameter, $diameter, 0, 90)
    $path.AddArc($X, $Y + $Height - $diameter, $diameter, $diameter, 90, 90)
    $path.CloseFigure()
    return $path
}

foreach ($size in @(16, 32, 48, 128)) {
    $bitmap = [System.Drawing.Bitmap]::new($size, $size)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.Clear([System.Drawing.Color]::Transparent)

    $inset = [single]($size * 0.04)
    $radius = [single]($size * 0.24)
    $backgroundPath = New-RoundedRectanglePath -X $inset -Y $inset -Width ($size - (2 * $inset)) -Height ($size - (2 * $inset)) -Radius $radius
    $backgroundBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 219, 58, 52))
    $graphics.FillPath($backgroundBrush, $backgroundPath)

    $penWidth = [single][Math]::Max(1.5, $size * 0.075)
    $lockPen = [System.Drawing.Pen]::new([System.Drawing.Color]::White, $penWidth)
    $lockPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $lockPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $lockPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round

    $bodyX = [single]($size * 0.31)
    $bodyY = [single]($size * 0.42)
    $bodyWidth = [single]($size * 0.38)
    $bodyHeight = [single]($size * 0.34)
    $bodyRadius = [single]($size * 0.06)
    $bodyPath = New-RoundedRectanglePath -X $bodyX -Y $bodyY -Width $bodyWidth -Height $bodyHeight -Radius $bodyRadius
    $graphics.DrawPath($lockPen, $bodyPath)

    $shackle = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $shackle.AddArc([single]($size * 0.36), [single]($size * 0.22), [single]($size * 0.28), [single]($size * 0.35), 180, 180)
    $graphics.DrawPath($lockPen, $shackle)

    $keyholeBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)
    $keyholeSize = [single][Math]::Max(1.5, $size * 0.065)
    $graphics.FillEllipse($keyholeBrush, [single](($size - $keyholeSize) / 2), [single]($size * 0.54), $keyholeSize, $keyholeSize)

    $outputPath = Join-Path $resolvedOutput "icon-$size.png"
    $bitmap.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)

    $keyholeBrush.Dispose()
    $shackle.Dispose()
    $lockPen.Dispose()
    $bodyPath.Dispose()
    $backgroundBrush.Dispose()
    $backgroundPath.Dispose()
    $graphics.Dispose()
    $bitmap.Dispose()
}
