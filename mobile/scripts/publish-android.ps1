<#
Publish an Android release from reviewed, committed and pushed source.
This script never commits, pushes, changes Git identity or reads GitHub credentials.
The GitHub CLI supplies its own authentication. Private signing material stays local.
#>
param(
    [switch]$CheckOnly,
    [string]$NotesFile
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$mobileRoot = Join-Path $projectRoot 'mobile'
$repository = 'Chiraag-Aggarwal/Certiflow'
$owner = 'Chiraag-Aggarwal'
$expectedCertificate = '5bd1e4d23a7e1804eedafc0a2e72e18ae2ec838158afcd7625e3f1bbede140db'
$toolsRoot = Join-Path $projectRoot '.tools\android-sdk\build-tools\36.0.0'
$oldJavaHome = $env:JAVA_HOME
$env:JAVA_HOME = Join-Path $projectRoot '.tools\jdk-17'

function Invoke-Checked([string]$Command, [string[]]$Arguments) {
    $result = & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Command failed: $Command (exit $LASTEXITCODE)." }
    return ($result -join "`n").Trim()
}
function Invoke-Git([string[]]$Arguments) { Invoke-Checked 'git' (@('-C', $projectRoot) + $Arguments) }
function Invoke-Gh([string[]]$Arguments) { Invoke-Checked 'gh' $Arguments }
function Assert-CleanSource {
    if (Invoke-Git @('status', '--porcelain', '--untracked-files=normal')) {
        throw 'Review and commit your source changes first. This helper does not commit or publish unreviewed files.'
    }
    if ((Invoke-Git @('rev-parse', 'HEAD')) -ne $script:sourceCommit) { throw 'The current source changed during release preparation.' }
}
function Read-Release {
    if ($script:releaseId -gt 0) {
        return (Invoke-Gh @('api', "repos/$repository/releases/$script:releaseId") | ConvertFrom-Json)
    }
    # Authenticated release listings include drafts even before their tag exists.
    # Once visible, use its stable ID rather than depending on list/index freshness.
    $pages = Invoke-Gh @('api', '--paginate', '--slurp', "repos/$repository/releases?per_page=100") | ConvertFrom-Json
    foreach ($page in $pages) {
        foreach ($row in $page) {
            if ($null -ne $row -and $row.PSObject.Properties['tag_name'] -and $row.tag_name -eq $script:tag) {
                if ($row.PSObject.Properties['id'] -and $row.id -gt 0) { $script:releaseId = [long]$row.id }
                return $row
            }
        }
    }
    return $null
}
function Test-ReleaseMetadata($Release) {
    if ($null -eq $Release) { return $false }
    foreach ($name in @('id', 'tag_name', 'draft', 'prerelease', 'target_commitish', 'assets')) {
        if (-not $Release.PSObject.Properties[$name]) { return $false }
    }
    return $Release.id -gt 0 -and $Release.draft -is [bool] -and $Release.prerelease -is [bool] -and $null -ne $Release.assets
}
function Assert-MatchingRelease($Release) {
    if (-not (Test-ReleaseMetadata $Release)) { throw 'GitHub has not returned complete release metadata yet. Check the draft and retry; no assets were overwritten.' }
    if ($Release.tag_name -ne $script:tag) { throw 'GitHub returned a different release tag; publication stopped.' }
    if ($Release.prerelease) { throw 'The existing draft is a prerelease. Resolve it explicitly before publishing a stable update.' }
    if ($Release.target_commitish -ne $script:sourceCommit) { throw 'The existing draft does not target this exact source commit.' }
}
function Assert-MatchingDraft($Release) {
    Assert-MatchingRelease $Release
    if (-not $Release.draft) { throw "Release $script:tag is already public. Increase versionCode/versionName for changes; public assets are never overwritten." }
}
function Assert-Asset($Asset, [string]$Path) {
    $hash = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($Asset.size -ne (Get-Item -LiteralPath $Path).Length -or $Asset.digest -ne "sha256:$hash") {
        throw "Existing asset $($Asset.name) does not match the tested local file. Nothing was overwritten. Use a new version or review the draft manually."
    }
}
function Wait-Release([string[]]$AssetPaths = @(), [switch]$Published, [switch]$ExactAssets) {
    # GitHub may acknowledge creation/upload/publication before reads converge.
    # Poll reads only; never retry a mutation or mistake missing metadata for success.
    $lastReadError = ''
    for ($attempt = 0; $attempt -lt 12; $attempt++) {
        $observed = $null
        try { $observed = Read-Release; $lastReadError = '' } catch { $lastReadError = $_.Exception.Message }
        if (Test-ReleaseMetadata $observed) {
            Assert-MatchingRelease $observed
            if (-not $Published -and -not $observed.draft) { Assert-MatchingDraft $observed }
            $ready = $true
            foreach ($path in $AssetPaths) {
                $matching = @($observed.assets | Where-Object name -eq ([IO.Path]::GetFileName($path)))
                if ($matching.Count -gt 1) { throw 'The draft contains duplicate assets; review it manually.' }
                if ($matching.Count -eq 0) { $ready = $false; continue }
                $asset = $matching[0]
                if (-not $asset.PSObject.Properties['digest'] -or -not $asset.digest -or
                    -not $asset.PSObject.Properties['size'] -or
                    ($asset.PSObject.Properties['state'] -and $asset.state -ne 'uploaded')) { $ready = $false; continue }
                Assert-Asset $asset $path
            }
            if ($ExactAssets) {
                $names = @($AssetPaths | ForEach-Object { [IO.Path]::GetFileName($_) })
                if (@($observed.assets | Where-Object { $_.name -notin $names }).Count) { throw 'The draft contains unexpected assets. Review it before publishing.' }
                if (@($observed.assets).Count -ne $AssetPaths.Count) { $ready = $false }
            }
            if ($ready -and (!$Published -or -not $observed.draft)) { return $observed }
        }
        if ($attempt -lt 11) { Start-Sleep -Milliseconds 2500 }
    }
    throw "GitHub did not confirm the required release state and asset checks within the polling window. Check https://github.com/$repository/releases/tag/$script:tag before retrying. No assets were overwritten. $lastReadError"
}

Push-Location $projectRoot
try {
    foreach ($command in @('git', 'gh', 'node')) {
        if (-not (Get-Command $command -ErrorAction SilentlyContinue)) { throw "Install $command and put it on PATH. See mobile/README.md." }
    }
    $script:releaseId = 0
    $script:sourceCommit = Invoke-Git @('rev-parse', 'HEAD')
    Assert-CleanSource
    $branch = Invoke-Git @('branch', '--show-current')
    if (-not $branch) { throw 'Check out the reviewed release branch; detached HEAD releases are not supported.' }
    $remote = Invoke-Git @('remote', 'get-url', 'origin')
    if ($remote -notin @('https://github.com/Chiraag-Aggarwal/Certiflow.git', 'https://github.com/Chiraag-Aggarwal/Certiflow', 'git@github.com:Chiraag-Aggarwal/Certiflow.git')) {
        throw 'origin must be the Certiflow repository owned by Chiraag-Aggarwal.'
    }
    $humanName = Invoke-Git @('config', 'user.name')
    $humanEmail = Invoke-Git @('config', 'user.email')
    if (-not $humanName -or -not $humanEmail -or "$humanName $humanEmail" -match '(?i)codex|chatgpt|openai|assistant|\[bot\]|github-actions') {
        throw 'Configure your existing human Git identity before publishing. The script will not invent or replace attribution.'
    }
    $remoteHead = Invoke-Git @('ls-remote', '--heads', 'origin', "refs/heads/$branch")
    if (-not $remoteHead -or ($remoteHead -split '\s+')[0] -ne $script:sourceCommit) {
        throw 'Push the reviewed current branch before publishing. Local HEAD must equal its GitHub branch commit.'
    }
    $login = Invoke-Gh @('api', 'user', '--jq', '.login')
    if ($login -ne $owner) { throw "Run gh auth login using $owner before publishing this repository." }

    $manifestPath = Join-Path $mobileRoot 'android\app\src\main\AndroidManifest.xml'
    [xml]$manifest = Get-Content -Raw -LiteralPath $manifestPath
    $version = $manifest.manifest.GetAttribute('versionName', 'http://schemas.android.com/apk/res/android')
    $versionCode = $manifest.manifest.GetAttribute('versionCode', 'http://schemas.android.com/apk/res/android')
    if ($version -notmatch '^\d+\.\d+\.\d+$' -or $versionCode -notmatch '^[1-9]\d*$') { throw 'Use a stable numeric versionName and positive versionCode in the manifest.' }
    $script:tag = "android-v$version"
    $remoteTags = Invoke-Git @('ls-remote', '--tags', 'origin', "refs/tags/$script:tag", "refs/tags/$script:tag^{}")
    if ($remoteTags) {
        $tagLines = @($remoteTags -split "`n")
        $peeled = @($tagLines | Where-Object { $_ -match '\^\{\}$' })
        $tagCommit = (($peeled + $tagLines)[0] -split '\s+')[0]
        if ($tagCommit -ne $script:sourceCommit) { throw 'The release tag already points to another commit. Never move a published tag; increase the version.' }
    }
    $release = Read-Release
    if ($null -ne $release) { Assert-MatchingDraft $release }
    $releaseRows = Invoke-Gh @('release', 'list', '--repo', $repository, '--limit', '1000', '--json', 'tagName,isDraft,isPrerelease') | ConvertFrom-Json
    $stable = @($releaseRows | Where-Object { -not $_.isDraft -and -not $_.isPrerelease -and $_.tagName -match '^android-v\d+\.\d+\.\d+$' })
    foreach ($previous in $stable) {
        if ([version]$previous.tagName.Substring(9) -ge [version]$version) { throw 'A stable Android release already has this version or a newer one. Increase the version.' }
    }
    if ($stable.Count) {
        $latest = $stable | Sort-Object { [version]$_.tagName.Substring(9) } -Descending | Select-Object -First 1
        $encodedManifest = Invoke-Gh @('api', "repos/$repository/contents/mobile/android/app/src/main/AndroidManifest.xml?ref=$($latest.tagName)", '--jq', '.content')
        [xml]$previousManifest = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($encodedManifest))
        $previousCode = [int]$previousManifest.manifest.GetAttribute('versionCode', 'http://schemas.android.com/apk/res/android')
        if ([int]$versionCode -le $previousCode) { throw 'Increase versionCode above the previous stable release so Android can install this update.' }
    }
    if ($NotesFile) {
        $NotesFile = [IO.Path]::GetFullPath($NotesFile)
        if (-not (Test-Path -LiteralPath $NotesFile -PathType Leaf)) { throw 'The release notes file was not found.' }
    }

    $apk = Join-Path $projectRoot "releases\Certiflow-Android-$version.apk"
    $checksum = "$apk.sha256"
    $receiptPath = Join-Path $mobileRoot "build\release-validation-$version.json"
    $reuseTestedBuild = $false
    # A failed upload may leave a draft. Reuse its exact previously tested bytes;
    # rebuilding would change ZIP timestamps and make an otherwise safe retry fail.
    if ($null -ne $release -and (Test-Path -LiteralPath $receiptPath) -and (Test-Path -LiteralPath $apk) -and (Test-Path -LiteralPath $checksum)) {
        $receipt = Get-Content -Raw -LiteralPath $receiptPath | ConvertFrom-Json
        $reuseTestedBuild = $receipt.sourceCommit -eq $script:sourceCommit -and $receipt.version -eq $version -and
            $receipt.apkSha256 -eq (Get-FileHash -LiteralPath $apk -Algorithm SHA256).Hash.ToLowerInvariant() -and
            $receipt.checksumSha256 -eq (Get-FileHash -LiteralPath $checksum -Algorithm SHA256).Hash.ToLowerInvariant()
    }
    if (-not $reuseTestedBuild) {
        # No -SkipTests switch: the first attempt always builds and tests this source.
        & (Join-Path $mobileRoot 'build-apk.ps1')
    }
    Assert-CleanSource
    $signature = Invoke-Checked (Join-Path $toolsRoot 'apksigner.bat') @('verify', '--verbose', '--print-certs', $apk)
    if ($signature -notmatch "(?im)^Signer #1 certificate SHA-256 digest: $expectedCertificate\s*$") { throw 'APK signing identity differs from the published Certiflow app.' }
    $metadata = Invoke-Checked (Join-Path $toolsRoot 'aapt.exe') @('dump', 'badging', $apk)
    if ($metadata -notmatch ("(?m)^package: name='com.certiflow.mobile' versionCode='" + [regex]::Escape($versionCode) + "' versionName='" + [regex]::Escape($version) + "'")) { throw 'The APK package or version differs from the current manifest.' }
    $hash = (Get-FileHash -LiteralPath $apk -Algorithm SHA256).Hash.ToLowerInvariant()
    $expectedLine = "$hash  $([IO.Path]::GetFileName($apk))"
    if ((Get-Content -Raw -LiteralPath $checksum).Trim() -cne $expectedLine) { throw 'APK checksum file does not match the signed APK.' }
    @{ sourceCommit = $script:sourceCommit; version = $version; apkSha256 = $hash;
        checksumSha256 = (Get-FileHash -LiteralPath $checksum -Algorithm SHA256).Hash.ToLowerInvariant() } |
        ConvertTo-Json | Set-Content -LiteralPath $receiptPath -Encoding ascii
    $baseUrl = "https://github.com/$repository/releases/download/$script:tag"
    if ($CheckOnly) {
        Write-Output "Validated $script:tag at $script:sourceCommit. Tests, package, signature and checksum passed; nothing published."
        return
    }

    $notesPath = Join-Path $mobileRoot 'build\release-notes.md'
    $notes = if ($NotesFile) { (Get-Content -Raw -LiteralPath $NotesFile).Trim() + "`n`n" } else { "Certiflow for Android $version.`n`n" }
    $notes += "[Download the Android installer]($baseUrl/$([IO.Path]::GetFileName($apk))) · [SHA-256 checksum]($baseUrl/$([IO.Path]::GetFileName($checksum)))`n`n"
    $notes += "Android 8.0 or later. Install over the existing app to keep local settings and saved sign-in. Android asks for confirmation before installing. Existing 1.0.0 users need this installer once to gain in-app update checks.`n`nSource commit: $script:sourceCommit`nAPK SHA-256: $hash`n"
    [IO.File]::WriteAllText($notesPath, $notes, (New-Object Text.UTF8Encoding($false)))
    if ($null -eq $release) {
        Invoke-Gh @('release', 'create', $script:tag, '--repo', $repository, '--target', $script:sourceCommit, '--draft', '--title', "Certiflow Android $version", '--notes-file', $notesPath) | Out-Null
    } else {
        Invoke-Gh @('release', 'edit', $script:tag, '--repo', $repository, '--notes-file', $notesPath) | Out-Null
    }
    $release = Wait-Release
    foreach ($path in @($apk, $checksum)) {
        Assert-MatchingDraft $release
        $matching = @($release.assets | Where-Object name -eq ([IO.Path]::GetFileName($path)))
        if ($matching.Count -gt 1) { throw 'The draft contains duplicate assets; review it manually.' }
        if ($matching.Count -eq 0) { Invoke-Gh @('release', 'upload', $script:tag, $path, '--repo', $repository) | Out-Null }
        $release = Wait-Release -AssetPaths @($path)
    }
    $release = Wait-Release -AssetPaths @($apk, $checksum) -ExactAssets
    Assert-MatchingDraft $release
    Assert-CleanSource
    Invoke-Gh @('release', 'edit', $script:tag, '--repo', $repository, '--draft=false', '--latest') | Out-Null
    $published = Wait-Release -AssetPaths @($apk, $checksum) -ExactAssets -Published
    Write-Output "Published: https://github.com/$repository/releases/tag/$script:tag"
} finally {
    Pop-Location
    $env:JAVA_HOME = $oldJavaHome
}
