param(
  [string]$ServerRoot = (Join-Path $PSScriptRoot "../../Vekko-Server"),
  [switch]$SelfHostOnly
)
$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ServerRoot = (Resolve-Path $ServerRoot).Path
$Version = (Get-Content -Raw (Join-Path $Root "apps/desktop/src-tauri/tauri.conf.json") | ConvertFrom-Json).version
if ($Version -notmatch '^[0-9]+[.][0-9]+[.][0-9]+[-.a-zA-Z0-9]*$') { throw "Invalid desktop version" }
foreach ($repo in $Root, $ServerRoot) {
  $manifest = Get-Content -Raw (Join-Path $repo "Cargo.toml")
  if ($manifest -notmatch ('(?m)^version = "' + [regex]::Escape($Version) + '"')) { throw "Version mismatch in $repo" }
}
if ((Get-FileHash "$Root/crates/vox-protocol/src/messaging.rs").Hash -ne (Get-FileHash "$ServerRoot/crates/vox-protocol/src/messaging.rs").Hash) {
  throw "Desktop and server messaging contracts differ"
}
$Out = Join-Path $Root "target/release-artifacts/$Version"
$ServerOut = Join-Path $Out "server"
New-Item -ItemType Directory -Force -Path $ServerOut | Out-Null
$SelfHostZip = Join-Path $ServerOut "vekko-server-selfhost-v$Version.zip"
# Package tracked source and the current migrations. Never include local .env or generated configuration.
$files = git -C $ServerRoot ls-files -- Cargo.toml rustfmt.toml .dockerignore crates server infrastructure docs/deployment LICENSE README.md
if ($LASTEXITCODE) { throw "Cannot enumerate server source" }
$files += "docs/development/experimental-reliability.md","docs/assets/vekko-logo.svg"
$files += Get-ChildItem "$ServerRoot/server/migrations/*.sql" | ForEach-Object { "server/migrations/$($_.Name)" }
if (Test-Path "$ServerRoot/Cargo.lock") { $files += "Cargo.lock" }
$files = $files | Sort-Object -Unique
foreach ($required in "Cargo.toml","server/Cargo.toml","crates/vox-protocol/Cargo.toml","crates/vox-sfu/Cargo.toml","infrastructure/docker/Dockerfile.server","infrastructure/docker/docker-compose.experimental.yml","server/migrations/20261218000007_message_embeds.sql") {
  if ($required -notin $files) { throw "Missing $required" }
}
$stage = "$SelfHostZip.$([guid]::NewGuid()).tmp"
$archive = [IO.Compression.ZipFile]::Open($stage, "Create")
try {
  foreach ($file in $files) {
    if ($file -match '(^|/)[.]env(?!.*[.]example$)|[.]generated[.]') { throw "Unexpected local file in package" }
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, (Join-Path $ServerRoot $file), $file) | Out-Null
  }
} finally { $archive.Dispose() }
$check = [IO.Compression.ZipFile]::OpenRead($stage)
try {
  if ($check.Entries.Count -ne $files.Count) { throw "Archive entry count mismatch" }
  foreach ($name in $files) {
    $entry = $check.GetEntry($name)
    if (!$entry -or $entry.Length -ne (Get-Item -Force -LiteralPath (Join-Path $ServerRoot $name)).Length) {
      throw "Missing or truncated server file: $name"
    }
  }
} finally { $check.Dispose() }
Move-Item -LiteralPath $stage -Destination $SelfHostZip -Force
if ($SelfHostOnly) { Get-FileHash $SelfHostZip; return }
Set-Location $Root

Write-Host "==> Building Vekko Chat UI..."
pnpm build:desktop:ui
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "==> Building Vekko Chat Windows NSIS Installer..."
pnpm --filter @vekko/desktop tauri build -- --bundles nsis
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "==> Building Vekko Server release binary..."
cargo build --manifest-path "$ServerRoot/Cargo.toml" --release -p vekko-server
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$DesktopOut = Join-Path $Out "desktop"
New-Item -ItemType Directory -Force -Path $DesktopOut | Out-Null

# 1. Desktop Setup EXE + Portable ZIP
$SetupExe = Join-Path $Root "target\release\bundle\nsis\Vekko Chat Experimental_${Version}_x64-setup.exe"
if (-not (Test-Path $SetupExe)) {
  throw "Expected NSIS installer not found at $SetupExe"
}
Copy-Item $SetupExe (Join-Path $DesktopOut "Vekko-Chat_${Version}_x64-setup.exe")

$PortableStage = Join-Path $Root "target\release-artifacts\portable-stage"
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $PortableStage
New-Item -ItemType Directory -Force -Path $PortableStage | Out-Null
Copy-Item (Join-Path $Root "target\release\vekko-chat.exe") $PortableStage
Copy-Item (Join-Path $Root "LICENSE") $PortableStage
@"
Vekko Chat v$Version (Portable Windows x64)
=====================================
1. Double-click vekko-chat.exe to launch Vekko Chat.
2. Refresh tokens are stored in Windows Credential Manager.
3. User Guide: https://github.com/JustyPixels/Vekko-Chat/blob/main/docs/user-guide.md
4. Support: https://ko-fi.com/justypixels
"@ | Set-Content -Encoding UTF8 (Join-Path $PortableStage "README-PORTABLE.txt")

$PortableZip = Join-Path $DesktopOut "Vekko-Chat_${Version}_x64-portable.zip"
Compress-Archive -Path "$PortableStage\*" -DestinationPath $PortableZip -Force
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $PortableStage

# 2. Desktop SHA256SUMS.txt
$DesktopHashes = Get-ChildItem $DesktopOut -File -Exclude SHA256SUMS.txt | Sort-Object Name | ForEach-Object {
  $h = (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  "$h  $($_.Name)"
}
$DesktopHashes | Set-Content -Encoding ASCII (Join-Path $DesktopOut "SHA256SUMS.txt")

# 3. Server binary
$WinServerStage = Join-Path $Root "target\release-artifacts\winserver-stage"
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $WinServerStage
New-Item -ItemType Directory -Force -Path $WinServerStage | Out-Null
Copy-Item (Join-Path $ServerRoot "target\release\vekko-server.exe") $WinServerStage
Copy-Item (Join-Path $ServerRoot "LICENSE") $WinServerStage
Copy-Item (Join-Path $ServerRoot "infrastructure\docker\.env.example") (Join-Path $WinServerStage ".env.example")

$WinServerZip = Join-Path $ServerOut "vekko-server_${Version}_windows-x64.zip"
Compress-Archive -Path "$WinServerStage\*" -DestinationPath $WinServerZip -Force
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $WinServerStage

# 4. Server SHA256SUMS.txt
$ServerHashes = Get-ChildItem $ServerOut -File -Exclude SHA256SUMS.txt | Sort-Object Name | ForEach-Object {
  $h = (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  "$h  $($_.Name)"
}
$ServerHashes | Set-Content -Encoding ASCII (Join-Path $ServerOut "SHA256SUMS.txt")

Write-Host "==> Release artifacts generated:"
Get-ChildItem $DesktopOut, $ServerOut | Select-Object FullName, Length
