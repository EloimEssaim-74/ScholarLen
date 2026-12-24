$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$dest = Join-Path $PSScriptRoot 'dist'
[IO.Directory]::CreateDirectory($dest) | Out-Null
$manifest = Get-Content (Join-Path $PSScriptRoot 'manifest.json') -Raw | ConvertFrom-Json
$version = $manifest.version
$app = $manifest.applications.zotero
foreach ($name in 'id','update_url','strict_min_version','strict_max_version') {
    if (-not $app.$name) { throw "Missing applications.zotero.$name" }
}
if ($app.update_url -notmatch '^https://') { throw 'HTTPS update URL required' }
$file = Join-Path $dest "ScholarLens-$version.xpi"
$zip = [IO.Compression.ZipFile]::Open($file, 'Create')
try {
    foreach ($name in 'manifest.json','bootstrap.js','core.js','research.js','settings.xhtml','settings.js','vendor/dist/katex.min.js','vendor/LICENSE') {
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $PSScriptRoot $name), $name) | Out-Null
    }
} finally {
    $zip.Dispose()
}
Get-FileHash -LiteralPath $file
