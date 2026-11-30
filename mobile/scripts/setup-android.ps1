$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$sdkRoot = Join-Path $projectRoot '.tools\android-sdk'
$downloadRoot = Join-Path $projectRoot '.tools\android-downloads'
New-Item -ItemType Directory -Force -Path $sdkRoot, $downloadRoot | Out-Null
# Official Google SDK archives, pinned after comparison with Google's repository manifest.
$packages = @(
    @{File='platform-36_r02.zip'; Sha='37607369a28c5b640b3a7998868d45898ebcb777565a0e85f9acf36f29631d2e'; Inner='android-36'; Target='platforms\android-36'},
    @{File='build-tools_r36_windows.zip'; Sha='aa1095cb14d83e483818a748a2c06faaeb8e601561b06a356a119a1b2ca280d3'; Inner='android-16'; Target='build-tools\36.0.0'},
    @{File='platform-tools_r37.0.3-win.zip'; Sha='89d108360a3bf2924d3bea837239edaccc22fd6ff5befd3787c4348a9fe4f09d'; Inner='platform-tools'; Target='platform-tools'}
)
foreach ($package in $packages) {
    $destination = [System.IO.Path]::GetFullPath((Join-Path $sdkRoot $package.Target))
    if (Test-Path -LiteralPath $destination) { Write-Output "Already installed: $($package.Target)"; continue }
    $archive = Join-Path $downloadRoot $package.File
    Invoke-WebRequest -UseBasicParsing -Uri ('https://dl.google.com/android/repository/' + $package.File) -OutFile $archive
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLower() -ne $package.Sha) { throw 'SDK checksum mismatch. Do not use this download.' }
    $unpacked = Join-Path $downloadRoot ($package.File + '.unpacked')
    Expand-Archive -LiteralPath $archive -DestinationPath $unpacked -Force
    $source = [System.IO.Path]::GetFullPath((Join-Path $unpacked $package.Inner))
    if (-not $source.StartsWith($downloadRoot + '\') -or -not $destination.StartsWith($sdkRoot + '\')) { throw 'Invalid SDK destination.' }
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
    Move-Item -LiteralPath $source -Destination $destination
    Remove-Item -LiteralPath $archive
    if (@(Get-ChildItem -LiteralPath $unpacked -Force).Count -eq 0) { Remove-Item -LiteralPath $unpacked }
    Write-Output "Installed: $($package.Target)"
}
Write-Output 'Android tools ready. See mobile/README.md for testing and signing.'
