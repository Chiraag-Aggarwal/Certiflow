param([switch]$SkipTests)
$ErrorActionPreference = 'Stop'
$mobileRoot = $PSScriptRoot
$projectRoot = Split-Path -Parent $mobileRoot
$sdkRoot = Join-Path $projectRoot '.tools\android-sdk'
$jdkRoot = Join-Path $projectRoot '.tools\jdk-17'
$toolRoot = Join-Path $sdkRoot 'build-tools\36.0.0'
$platformJar = Join-Path $sdkRoot 'platforms\android-36\android.jar'
$buildRoot = Join-Path $mobileRoot 'build'
$sourceRoot = Join-Path $mobileRoot 'android\app\src\main'
$signingRoot = Join-Path $mobileRoot '.signing'
$releaseRoot = Join-Path $projectRoot 'releases'

function Invoke-Checked([string]$Command, [string[]]$Arguments) {
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Build step failed: $Command (exit $LASTEXITCODE)" }
}
foreach ($path in @($platformJar, (Join-Path $toolRoot 'aapt2.exe'), (Join-Path $jdkRoot 'bin\javac.exe'))) {
    if (-not (Test-Path -LiteralPath $path)) { throw "Missing tool: $path. See mobile/README.md for setup." }
}
if (-not $SkipTests) {
    $node = Get-Command node -ErrorAction SilentlyContinue
    if (-not $node) { throw 'Put Node.js 22+ on PATH to run tests, or use -SkipTests after running the tests separately.' }
    # Resolve paths explicitly: Windows shells do not expand Node's test globs.
    $testFiles = @(Get-ChildItem -LiteralPath (Join-Path $mobileRoot 'tests') -Filter '*.test.mjs' -File | Sort-Object Name | ForEach-Object FullName)
    Invoke-Checked $node.Source (@('--test') + $testFiles)
    Invoke-Checked (Get-Process -Id $PID).Path @('-NoProfile', '-File', (Join-Path $mobileRoot 'tests\publish-release.test.ps1'))
}
# Remove only generated packaging inputs, so deleted sources cannot survive in later APKs.
# Keep test screenshots/logs, the desktop project, and the signing identity intact.
$resolvedBuild = [System.IO.Path]::GetFullPath($buildRoot)
if ($resolvedBuild -ne [System.IO.Path]::GetFullPath((Join-Path $mobileRoot 'build'))) { throw 'Invalid build directory.' }
foreach ($name in @('classes', 'dex', 'generated', 'assets', 'resources.zip', 'unsigned.apk', 'aligned.apk')) {
    $generatedPath = [System.IO.Path]::GetFullPath((Join-Path $resolvedBuild $name))
    if (-not $generatedPath.StartsWith($resolvedBuild + [System.IO.Path]::DirectorySeparatorChar)) { throw 'Invalid generated path.' }
    if (Test-Path -LiteralPath $generatedPath) { Remove-Item -LiteralPath $generatedPath -Recurse -Force }
}
# All generated files stay in build/. Never clean the desktop project or signing folder.
foreach ($directory in @($buildRoot, "$buildRoot\classes", "$buildRoot\dex", "$buildRoot\generated", "$buildRoot\assets\web", $signingRoot, $releaseRoot)) {
    New-Item -ItemType Directory -Force -Path $directory | Out-Null
}
Copy-Item -Path "$mobileRoot\web\*" -Destination "$buildRoot\assets\web" -Recurse -Force
[xml]$manifest = Get-Content -Raw -LiteralPath "$sourceRoot\AndroidManifest.xml"
$version = $manifest.manifest.GetAttribute('versionName', 'http://schemas.android.com/apk/res/android')
$apk = Join-Path $releaseRoot "Certiflow-Android-$version.apk"
$env:JAVA_HOME = $jdkRoot
$previousPath = $env:PATH
$env:PATH = "$jdkRoot\bin;$env:PATH"
try {
    Invoke-Checked "$toolRoot\aapt2.exe" @('compile', '--dir', "$sourceRoot\res", '-o', "$buildRoot\resources.zip")
    Invoke-Checked "$toolRoot\aapt2.exe" @('link', '-I', $platformJar, '--manifest', "$sourceRoot\AndroidManifest.xml", '--java', "$buildRoot\generated", "$buildRoot\resources.zip", '-o', "$buildRoot\unsigned.apk")
    $javaFiles = @(Get-ChildItem -LiteralPath "$sourceRoot\java","$buildRoot\generated" -Recurse -Filter '*.java' | ForEach-Object FullName)
    Invoke-Checked "$jdkRoot\bin\javac.exe" (@('-encoding', 'UTF-8', '-source', '8', '-target', '8', '-classpath', $platformJar, '-d', "$buildRoot\classes") + $javaFiles)
    $classFiles = @(Get-ChildItem -LiteralPath "$buildRoot\classes" -Recurse -Filter '*.class' | ForEach-Object FullName)
    Invoke-Checked "$toolRoot\d8.bat" (@('--lib', $platformJar, '--min-api', '26', '--output', "$buildRoot\dex") + $classFiles)
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [System.IO.Compression.ZipFile]::Open("$buildRoot\unsigned.apk", [System.IO.Compression.ZipArchiveMode]::Update)
    try {
        # ZIP paths must use forward slashes, including builds made on Windows.
        # Add web assets here because Windows aapt2 versions can retain backslashes.
        $assetRoot = Join-Path $buildRoot 'assets'
        foreach ($asset in Get-ChildItem -LiteralPath $assetRoot -Recurse -File) {
            $relative = $asset.FullName.Substring($assetRoot.Length + 1).Replace('\', '/')
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $asset.FullName, "assets/$relative") | Out-Null
        }
        foreach ($dex in Get-ChildItem -LiteralPath "$buildRoot\dex" -Filter '*.dex') {
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $dex.FullName, $dex.Name) | Out-Null
        }
        if (-not $zip.GetEntry('assets/web/index.html') -or -not $zip.GetEntry('assets/web/app.js')) { throw 'Missing Android web assets.' }
    } finally { $zip.Dispose() }
    Invoke-Checked "$toolRoot\zipalign.exe" @('-f', '-p', '4', "$buildRoot\unsigned.apk", "$buildRoot\aligned.apk")

    # A persistent app key lets users install future updates without uninstalling.
    # Windows DPAPI protects its password for this Windows user; neither file is committed.
    $keyFile = Join-Path $signingRoot 'certiflow-release.p12'
    $passwordFile = Join-Path $signingRoot 'password.dpapi'
    if (-not (Test-Path -LiteralPath $keyFile)) {
        if (Test-Path -LiteralPath $passwordFile) { throw 'Signing password exists without its key. Restore the original key; do not create a different signing identity.' }
        $bytes = New-Object byte[] 32
        $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
        try { $random.GetBytes($bytes) } finally { $random.Dispose() }
        $env:CERTIFLOW_SIGN_PASSWORD = [Convert]::ToBase64String($bytes)
        ConvertTo-SecureString $env:CERTIFLOW_SIGN_PASSWORD -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $passwordFile
        Invoke-Checked "$jdkRoot\bin\keytool.exe" @('-genkeypair', '-keystore', $keyFile, '-storetype', 'PKCS12', '-alias', 'certiflow', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000', '-dname', 'CN=Certiflow, O=Certiflow', '-storepass:env', 'CERTIFLOW_SIGN_PASSWORD', '-keypass:env', 'CERTIFLOW_SIGN_PASSWORD')
    } else {
        if (-not (Test-Path -LiteralPath $passwordFile)) { throw 'The signing key password backup is missing.' }
        $secure = (Get-Content -Raw -LiteralPath $passwordFile).Trim() | ConvertTo-SecureString
        $credential = New-Object System.Management.Automation.PSCredential('certiflow', $secure)
        $env:CERTIFLOW_SIGN_PASSWORD = $credential.GetNetworkCredential().Password
    }
    Invoke-Checked "$toolRoot\apksigner.bat" @('sign', '--ks', $keyFile, '--ks-key-alias', 'certiflow', '--ks-pass', 'env:CERTIFLOW_SIGN_PASSWORD', '--key-pass', 'env:CERTIFLOW_SIGN_PASSWORD', '--out', $apk, "$buildRoot\aligned.apk")
    Invoke-Checked "$toolRoot\apksigner.bat" @('verify', '--verbose', '--print-certs', $apk)
    $hash = (Get-FileHash -LiteralPath $apk -Algorithm SHA256).Hash.ToLower()
    "$hash  $(Split-Path -Leaf $apk)" | Set-Content -LiteralPath "$apk.sha256" -Encoding ascii
    Write-Output "APK ready: $apk"
} finally {
    $env:PATH = $previousPath
    Remove-Item Env:CERTIFLOW_SIGN_PASSWORD -ErrorAction SilentlyContinue
}
