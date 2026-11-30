# Isolated release orchestration tests. Commands, build output and GitHub are fake;
# no network, credentials, real signing material or repository mutations are used.
$ErrorActionPreference = 'Stop'
$temporaryRoot = Join-Path ([IO.Path]::GetTempPath()) ('Certiflow-release-tests-' + [guid]::NewGuid())
$helper = Join-Path $temporaryRoot 'mobile\scripts\publish-android.ps1'
$global:releaseFixture = @{ commit = ('a' * 40); release = $null; builds = 0; mutations = 0; uploads = 0;
    failChecksum = $false; dirty = $false; remoteCommit = ('a' * 40); root = $temporaryRoot;
    hideReleaseReads = 0; incompleteReleaseReads = 0; hideAssetReads = 0; pendingDigestReads = 0;
    publishLagReads = 0; pendingAsset = ''; sleeps = 0; publications = 0; neverVisible = $false;
    neverAssetVisible = $false; neverPublishedVisible = $false }

function Assert-Equal($Actual, $Expected, [string]$Message) {
    if ($Actual -ne $Expected) { throw "$Message (expected $Expected; got $Actual)" }
}
function Assert-Fails([scriptblock]$Action, [string]$Pattern) {
    $failure = $null
    try { & $Action | Out-Null } catch { $failure = $_.Exception.Message }
    if (-not $failure -or $failure -notmatch $Pattern) { throw "Expected failure '$Pattern', got '$failure'." }
}
# Functions deliberately replace only the external command names. The production
# helper's Invoke-Git/Invoke-Gh wrappers must still execute their normal checks.
function global:git {
    $global:LASTEXITCODE = 0
    $a = @($args | Select-Object -Skip 2)
    switch ($a[0]) {
        'status' { if ($global:releaseFixture.dirty) { ' M mobile/web/app.js' }; return }
        'rev-parse' { return $global:releaseFixture.commit }
        'branch' { return 'main' }
        'remote' { return 'https://github.com/Chiraag-Aggarwal/Certiflow.git' }
        'config' { if ($a[1] -eq 'user.name') { return 'Chiraag-Aggarwal' }; return 'aggarwalchiraag2007@gmail.com' }
        'ls-remote' { if ($a[1] -eq '--heads') { return "$($global:releaseFixture.remoteCommit)`trefs/heads/main" }; return }
        default { throw "Unexpected fake git call: $a" }
    }
}
function global:node { $global:LASTEXITCODE = 0 }
function global:Start-Sleep { param([int]$Milliseconds) $global:releaseFixture.sleeps++ }
function Read-FixtureRelease {
    if ($null -eq $global:releaseFixture.release -or $global:releaseFixture.neverVisible) { return $null }
    if ($global:releaseFixture.hideReleaseReads -gt 0) { $global:releaseFixture.hideReleaseReads--; return $null }
    if ($global:releaseFixture.incompleteReleaseReads -gt 0) {
        $global:releaseFixture.incompleteReleaseReads--
        return @{ id = 123; tag_name = 'android-v1.1.0' }
    }
    $result = $global:releaseFixture.release | ConvertTo-Json -Depth 8 | ConvertFrom-Json
    if ($global:releaseFixture.hideAssetReads -gt 0 -or $global:releaseFixture.neverAssetVisible) {
        if ($global:releaseFixture.hideAssetReads -gt 0) { $global:releaseFixture.hideAssetReads-- }
        $result.assets = @($result.assets | Where-Object name -ne $global:releaseFixture.pendingAsset)
    } elseif ($global:releaseFixture.pendingDigestReads -gt 0) {
        $global:releaseFixture.pendingDigestReads--
        foreach ($asset in $result.assets) {
            if ($asset.name -eq $global:releaseFixture.pendingAsset) { $asset.digest = $null; $asset.state = 'starter' }
        }
    }
    if ($global:releaseFixture.publishLagReads -gt 0 -or $global:releaseFixture.neverPublishedVisible) {
        if ($global:releaseFixture.publishLagReads -gt 0) { $global:releaseFixture.publishLagReads-- }
        $result.draft = $true
    }
    return $result
}
function global:gh {
    $global:LASTEXITCODE = 0
    $a = $args
    if ($a[0] -eq 'api') {
        if ($a[1] -eq 'user') { return 'Chiraag-Aggarwal' }
        if ($a -contains 'repos/Chiraag-Aggarwal/Certiflow/releases?per_page=100') {
            $observed = Read-FixtureRelease
            if ($null -eq $observed) { return '[[]]' }
            # The match may be on a later page. This also catches accidental flattening.
            return ('[[],[' + ($observed | ConvertTo-Json -Depth 8 -Compress) + ']]')
        }
        if ($a[1] -eq 'repos/Chiraag-Aggarwal/Certiflow/releases/123') {
            return (Read-FixtureRelease | ConvertTo-Json -Depth 8 -Compress)
        }
        throw "Unexpected fake gh api call: $a"
    }
    if ($a[0] -ne 'release') { throw "Unexpected fake gh command: $a" }
    if ($a[1] -eq 'list') {
        if ($null -eq $global:releaseFixture.release) { return '[]' }
        return (ConvertTo-Json -InputObject @(@{ tagName = 'android-v1.1.0'; isDraft = $global:releaseFixture.release.draft; isPrerelease = $false }) -Compress)
    }
    $global:releaseFixture.mutations++
    if ($a[1] -eq 'create') {
        $global:releaseFixture.release = @{ id = 123; tag_name = 'android-v1.1.0'; draft = $true; prerelease = $false; target_commitish = $global:releaseFixture.commit; assets = @() }
        $global:releaseFixture.hideReleaseReads = 2
        $global:releaseFixture.incompleteReleaseReads = 1
        return 'Draft created'
    }
    if ($a[1] -eq 'edit') {
        if ($a -contains '--draft=false') {
            $global:releaseFixture.publications++
            if ($global:releaseFixture.release.assets.Count -ne 2 -or $global:releaseFixture.hideAssetReads -or $global:releaseFixture.pendingDigestReads) { throw 'Publication happened before both assets were visible and verified' }
            $global:releaseFixture.release.draft = $false
            $global:releaseFixture.publishLagReads = 2
        }
        return 'Release edited'
    }
    if ($a[1] -eq 'upload') {
        $path = $a[3]
        if ($global:releaseFixture.failChecksum -and $path.EndsWith('.sha256')) { throw 'Simulated checksum upload failure' }
        if ($a -contains '--clobber') { throw 'Clobber must never be used' }
        $global:releaseFixture.uploads++
        $global:releaseFixture.release.assets += @{ name = [IO.Path]::GetFileName($path); size = (Get-Item -LiteralPath $path).Length;
            digest = 'sha256:' + (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant(); state = 'uploaded' }
        $global:releaseFixture.pendingAsset = [IO.Path]::GetFileName($path)
        $global:releaseFixture.hideAssetReads = 2
        $global:releaseFixture.pendingDigestReads = 1
        return 'Asset uploaded'
    }
    throw "Unexpected fake gh release call: $a"
}

try {
    foreach ($directory in @('mobile\scripts', 'mobile\android\app\src\main', 'mobile\build', 'releases', '.tools\android-sdk\build-tools\36.0.0')) {
        New-Item -ItemType Directory -Path (Join-Path $temporaryRoot $directory) -Force | Out-Null
    }
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot '..\scripts\publish-android.ps1') -Destination $helper
    @'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.certiflow.mobile" android:versionCode="2" android:versionName="1.1.0" />
'@ | Set-Content -LiteralPath (Join-Path $temporaryRoot 'mobile\android\app\src\main\AndroidManifest.xml')
    @'
$global:releaseFixture.builds++
$apk = Join-Path $global:releaseFixture.root 'releases\Certiflow-Android-1.1.0.apk'
"isolated fixture build $($global:releaseFixture.builds)" | Set-Content -LiteralPath $apk -Encoding ascii
$hash = (Get-FileHash -LiteralPath $apk -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  Certiflow-Android-1.1.0.apk" | Set-Content -LiteralPath "$apk.sha256" -Encoding ascii
'@ | Set-Content -LiteralPath (Join-Path $temporaryRoot 'mobile\build-apk.ps1')
    @'
@echo off
echo Signer #1 certificate SHA-256 digest: 5bd1e4d23a7e1804eedafc0a2e72e18ae2ec838158afcd7625e3f1bbede140db
'@ | Set-Content -LiteralPath (Join-Path $temporaryRoot '.tools\android-sdk\build-tools\36.0.0\apksigner.bat') -Encoding ascii
    # Use a harmless PowerShell command at the expected executable path in this
    # fixture by replacing only the local copy's aapt.exe reference with aapt.ps1.
    $copy = (Get-Content -Raw -LiteralPath $helper).Replace("'aapt.exe'", "'aapt.ps1'")
    Set-Content -LiteralPath $helper -Value $copy
    @'
"package: name='com.certiflow.mobile' versionCode='2' versionName='1.1.0'"
$global:LASTEXITCODE = 0
'@ | Set-Content -LiteralPath (Join-Path $temporaryRoot '.tools\android-sdk\build-tools\36.0.0\aapt.ps1')

    & $helper -CheckOnly | Out-Null
    Assert-Equal $global:releaseFixture.builds 1 'CheckOnly builds and tests'
    Assert-Equal $global:releaseFixture.mutations 0 'CheckOnly must not publish'
    $global:releaseFixture.failChecksum = $true
    Assert-Fails { & $helper } 'Simulated checksum upload failure'
    Assert-Equal $global:releaseFixture.release.draft $true 'Failed uploads remain drafts'
    Assert-Equal $global:releaseFixture.uploads 1 'Only the APK was uploaded before failure'
    $global:releaseFixture.failChecksum = $false
    & $helper | Out-Null
    Assert-Equal $global:releaseFixture.builds 2 'Retry reuses the exact tested APK'
    Assert-Equal $global:releaseFixture.uploads 2 'Retry uploads only the missing checksum'
    Assert-Equal $global:releaseFixture.release.draft $false 'Verified draft publishes'
    Assert-Equal $global:releaseFixture.publications 1 'Publication is never retried'
    Assert-Equal $global:releaseFixture.publishLagReads 0 'Success waits for publication to become visible'
    if ($global:releaseFixture.sleeps -lt 11) { throw 'Expected bounded polling for delayed draft, assets, digest and publication.' }
    $before = $global:releaseFixture.mutations
    Assert-Fails { & $helper } 'already public'
    Assert-Equal $global:releaseFixture.mutations $before 'Public releases never change'
    $global:releaseFixture.release.draft = $true
    $global:releaseFixture.release.assets[0].digest = 'sha256:' + ('0' * 64)
    Assert-Fails { & $helper } 'does not match the tested local file'
    Assert-Equal $global:releaseFixture.release.draft $true 'Mismatched draft never publishes'
    Assert-Equal $global:releaseFixture.uploads 2 'Mismatched assets are never overwritten'
    $global:releaseFixture.dirty = $true
    Assert-Fails { & $helper } 'Review and commit'
    $global:releaseFixture.dirty = $false
    $global:releaseFixture.remoteCommit = 'b' * 40
    Assert-Fails { & $helper } 'Push the reviewed current branch'
    $global:releaseFixture.remoteCommit = 'a' * 40
    $global:releaseFixture.release = $null
    $global:releaseFixture.neverVisible = $true
    $beforeUploads = $global:releaseFixture.uploads
    $beforePublications = $global:releaseFixture.publications
    Assert-Fails { & $helper } 'did not confirm.*polling window'
    Assert-Equal $global:releaseFixture.uploads $beforeUploads 'Missing draft metadata never permits uploads'
    Assert-Equal $global:releaseFixture.publications $beforePublications 'Missing draft metadata never permits publication'
    $global:releaseFixture.neverVisible = $false
    $global:releaseFixture.neverAssetVisible = $true
    Assert-Fails { & $helper } 'did not confirm.*polling window'
    Assert-Equal $global:releaseFixture.uploads ($beforeUploads + 1) 'A delayed asset is uploaded only once'
    Assert-Equal $global:releaseFixture.publications $beforePublications 'Unconfirmed assets prevent publication'
    $global:releaseFixture.neverAssetVisible = $false
    $global:releaseFixture.neverPublishedVisible = $true
    Assert-Fails { & $helper } 'did not confirm.*polling window'
    Assert-Equal $global:releaseFixture.publications ($beforePublications + 1) 'Publication is issued once even if its read remains stale'
    Assert-Equal $global:releaseFixture.release.draft $false 'The test must not falsely report success when publication cannot be observed'
    Write-Output 'PASS: release retries, delayed draft/asset/digest/publication visibility, bounded failure, immutable assets and source guards.'
} finally {
    foreach ($name in @('git', 'gh', 'node', 'Start-Sleep')) { Remove-Item -LiteralPath "Function:\$name" -ErrorAction SilentlyContinue }
    Remove-Variable -Name releaseFixture -Scope Global -ErrorAction SilentlyContinue
    $resolved = [IO.Path]::GetFullPath($temporaryRoot)
    $parent = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
    if ($resolved.StartsWith($parent) -and [IO.Path]::GetFileName($resolved).StartsWith('Certiflow-release-tests-')) {
        if (Test-Path -LiteralPath $resolved) { Remove-Item -LiteralPath $resolved -Recurse -Force }
    } else { throw 'Unexpected fixture cleanup path; preserved for inspection.' }
}
