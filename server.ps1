<#
.SYNOPSIS
  Vanguard Industrial Supply Co. — Persistent Backend & Static Web Server
  Provides JSON database storage (data/site-content.json), PBKDF2-protected
  admin authentication, HttpOnly sessions, and authenticated image uploads.
#>

param(
  [int]$Port = 8090
)

$ErrorActionPreference = 'Stop'

$RootDir = [System.IO.Path]::GetFullPath($PSScriptRoot)
$DataDir = Join-Path $RootDir 'data'
$UploadsDir = Join-Path $RootDir 'assets\uploads'
$ContentFile = Join-Path $DataDir 'site-content.json'
$AuthFile = Join-Path $DataDir 'admin-auth.json'

if (-not (Test-Path $DataDir)) { New-Item -ItemType Directory -Path $DataDir -Force | Out-Null }
if (-not (Test-Path $UploadsDir)) { New-Item -ItemType Directory -Path $UploadsDir -Force | Out-Null }

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function New-RandomHex([int]$ByteCount = 32) {
  $bytes = New-Object byte[] $ByteCount
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($bytes)
  } finally {
    $rng.Dispose()
  }
  return ([System.BitConverter]::ToString($bytes) -replace '-', '').ToLowerInvariant()
}

function Get-PasswordHash([string]$Password, [byte[]]$Salt, [int]$Iterations = 100000) {
  $pbkdf2 = New-Object System.Security.Cryptography.Rfc2898DeriveBytes($Password, $Salt, $Iterations)
  try {
    return $pbkdf2.GetBytes(32)
  } finally {
    $pbkdf2.Dispose()
  }
}

function Test-FixedTimeEquals([byte[]]$A, [byte[]]$B) {
  if ($null -eq $A -or $null -eq $B -or $A.Length -ne $B.Length) { return $false }
  $diff = 0
  for ($i = 0; $i -lt $A.Length; $i++) {
    $diff = $diff -bor ($A[$i] -bxor $B[$i])
  }
  return ($diff -eq 0)
}

function Initialize-AdminAuth {
  if (Test-Path $AuthFile) { return }
  $initUser = if ($env:VANGUARD_INIT_ADMIN_USER) { $env:VANGUARD_INIT_ADMIN_USER } else { 'admin' }
  $initPass = $env:VANGUARD_INIT_ADMIN_PASS
  $generated = $false
  if ([string]::IsNullOrWhiteSpace($initPass)) {
    $initPass = New-RandomHex 12
    $generated = $true
  }
  $salt = New-Object byte[] 16
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($salt) } finally { $rng.Dispose() }
  $iterations = 100000
  $hash = Get-PasswordHash -Password $initPass -Salt $salt -Iterations $iterations
  $authObj = [ordered]@{
    username   = $initUser
    iterations = $iterations
    salt       = [Convert]::ToBase64String($salt)
    hash       = [Convert]::ToBase64String($hash)
    updatedAt  = (Get-Date).ToString('o')
  }
  [System.IO.File]::WriteAllText($AuthFile, ($authObj | ConvertTo-Json -Depth 4), $Utf8NoBom)
  if ($generated) {
    Write-Output "Initialized data/admin-auth.json for user '$initUser' with generated one-time password: $initPass"
  }
}

Initialize-AdminAuth

$Sessions = @{}

function Get-SessionFromRequest($Request) {
  $token = $null
  $rawCookie = $Request.Headers['Cookie']
  if (-not [string]::IsNullOrWhiteSpace($rawCookie)) {
    foreach ($part in ($rawCookie -split ';')) {
      $kv = $part.Trim() -split '=', 2
      if ($kv.Count -eq 2 -and $kv[0].Trim() -eq 'vg_admin_session') {
        $token = $kv[1].Trim()
        break
      }
    }
  }
  if ([string]::IsNullOrWhiteSpace($token)) {
    $cookie = $Request.Cookies['vg_admin_session']
    if ($null -ne $cookie -and -not [string]::IsNullOrWhiteSpace($cookie.Value)) {
      $token = $cookie.Value
    }
  }
  if ([string]::IsNullOrWhiteSpace($token)) { return $null }
  if (-not $Sessions.ContainsKey($token)) { return $null }
  $session = $Sessions[$token]
  if ([DateTime]::UtcNow -gt $session.ExpiresAt) {
    $Sessions.Remove($token)
    return $null
  }
  return @{ Token = $token; Username = $session.Username }
}

function Read-RequestBody($Request, [int]$MaxBytes = 8388608) {
  if ($Request.ContentLength64 -gt $MaxBytes) {
    throw [System.InvalidOperationException]::new('PayloadTooLarge')
  }
  $reader = New-Object System.IO.StreamReader($Request.InputStream, [System.Text.Encoding]::UTF8)
  try {
    return $reader.ReadToEnd()
  } finally {
    $reader.Dispose()
  }
}

function Send-Json($Response, [int]$StatusCode, $Payload, [hashtable]$ExtraHeaders = @{}) {
  $json = if ($Payload -is [string]) { $Payload } else { $Payload | ConvertTo-Json -Depth 20 -Compress }
  $bytes = $Utf8NoBom.GetBytes($json)
  $Response.StatusCode = $StatusCode
  $Response.ContentType = 'application/json; charset=utf-8'
  $Response.Headers['Cache-Control'] = 'no-store, no-cache, must-revalidate'
  $Response.Headers['Pragma'] = 'no-cache'
  foreach ($hk in $ExtraHeaders.Keys) {
    if (-not [string]::IsNullOrEmpty($ExtraHeaders[$hk])) {
      $Response.Headers[$hk] = [string]$ExtraHeaders[$hk]
    }
  }
  $Response.ContentLength64 = $bytes.Length
  $Response.OutputStream.Write($bytes, 0, $bytes.Length)
  $Response.Close()
}

$MimeTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.png'  = 'image/png'
  '.webp' = 'image/webp'
  '.svg'  = 'image/svg+xml'
  '.ico'  = 'image/x-icon'
}

$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add("http://localhost:$Port/")
$Listener.Prefixes.Add("http://127.0.0.1:$Port/")
$Listener.Start()

Write-Output "Vanguard Industrial Server running at http://localhost:$Port/ (Admin Editor: http://localhost:$Port/admin.html)"

try {
  while ($Listener.IsListening) {
    $ctx = $null
    try {
      $ctx = $Listener.GetContext()
      $req = $ctx.Request
      $res = $ctx.Response
      $method = $req.HttpMethod.ToUpperInvariant()
      $path = [System.Uri]::UnescapeDataString($req.Url.AbsolutePath)

      # ---- API Routes ----
      if ($path -eq '/api/content' -and $method -eq 'GET') {
        if (-not (Test-Path $ContentFile)) {
          Send-Json $res 404 @{ error = 'Content file not initialized' }
          continue
        }
        $rawJson = [System.IO.File]::ReadAllText($ContentFile, $Utf8NoBom)
        Send-Json $res 200 $rawJson @{ 'X-Content-Source' = 'local-file' }
        continue
      }

      if ($path -eq '/api/content' -and $method -eq 'PUT') {
        $sess = Get-SessionFromRequest $req
        if ($null -eq $sess) {
          Send-Json $res 401 @{ error = 'Session expired or not logged in. Please sign in again.' }
          continue
        }
        $body = Read-RequestBody $req
        try {
          $parsed = $body | ConvertFrom-Json
        } catch {
          Send-Json $res 400 @{ error = 'Invalid JSON payload' }
          continue
        }
        $propNames = if ($null -ne $parsed) { @($parsed.PSObject.Properties.Name) } else { @() }
        if (
          'company' -notin $propNames -or
          'blocks' -notin $propNames -or
          'categories' -notin $propNames -or
          'products' -notin $propNames -or
          $null -eq $parsed.company -or
          $null -eq $parsed.blocks
        ) {
          Send-Json $res 400 @{ error = 'Invalid content schema (company, blocks, categories, products required)' }
          continue
        }
        $tmpFile = "$ContentFile.tmp"
        [System.IO.File]::WriteAllText($tmpFile, $body, $Utf8NoBom)
        Move-Item -Path $tmpFile -Destination $ContentFile -Force
        Send-Json $res 200 @{ ok = $true; savedAt = (Get-Date).ToString('o'); backends = @('local-file') }
        continue
      }

      if ($path -eq '/api/login' -and $method -eq 'POST') {
        $body = Read-RequestBody $req 65536
        $creds = $body | ConvertFrom-Json
        $auth = [System.IO.File]::ReadAllText($AuthFile, $Utf8NoBom) | ConvertFrom-Json

        if ([string]::IsNullOrWhiteSpace($creds.username) -or [string]::IsNullOrWhiteSpace($creds.password)) {
          Send-Json $res 400 @{ error = 'Username and password are required' }
          continue
        }

        $saltBytes = [Convert]::FromBase64String($auth.salt)
        $expectedHash = [Convert]::FromBase64String($auth.hash)
        $actualHash = Get-PasswordHash -Password $creds.password -Salt $saltBytes -Iterations ([int]$auth.iterations)
        $userOk = ($creds.username.Trim() -eq $auth.username)
        $passOk = Test-FixedTimeEquals -A $actualHash -B $expectedHash

        if (-not ($userOk -and $passOk)) {
          Start-Sleep -Milliseconds 350
          Send-Json $res 401 @{ error = 'Invalid username or password' }
          continue
        }

        $token = New-RandomHex 32
        $Sessions[$token] = @{
          Username  = $auth.username
          ExpiresAt = [DateTime]::UtcNow.AddHours(12)
        }
        $res.Headers.Add('Set-Cookie', "vg_admin_session=$token; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200")
        Send-Json $res 200 @{ authenticated = $true; username = $auth.username }
        continue
      }

      if ($path -eq '/api/session' -and $method -eq 'GET') {
        $sess = Get-SessionFromRequest $req
        if ($null -eq $sess) {
          Send-Json $res 200 @{ authenticated = $false; authConfigured = $true; storageConfigured = $true }
        } else {
          Send-Json $res 200 @{ authenticated = $true; username = $sess.Username; authConfigured = $true; storageConfigured = $true }
        }
        continue
      }

      if ($path -eq '/api/diagnostics' -and $method -eq 'GET') {
        $sess = Get-SessionFromRequest $req
        if ($null -eq $sess) {
          Send-Json $res 401 @{ error = 'Authentication required' }
          continue
        }
        $fileExists = Test-Path $ContentFile
        $isWritable = $true
        $writeErr = $null
        try {
          $probePath = Join-Path $DataDir '.write-probe.tmp'
          [System.IO.File]::WriteAllText($probePath, 'ok', $Utf8NoBom)
          Remove-Item -Path $probePath -Force -ErrorAction SilentlyContinue
        } catch {
          $isWritable = $false
          $writeErr = $_.Exception.Message
        }
        $blocking = New-Object 'System.Collections.Generic.List[string]'
        if (-not $isWritable) { [void]$blocking.Add("Cannot write to data directory: $writeErr") }
        $backendsList = New-Object 'System.Collections.Generic.List[string]'
        if ($isWritable) { [void]$backendsList.Add('local-file') }
        $warningsList = New-Object 'System.Collections.Generic.List[string]'
        [void]$warningsList.Add('Local server writes directly to data/site-content.json on disk. Push changes to GitHub if deploying static copies.')
        Send-Json $res 200 @{
          authenticatedAs = $sess.Username
          environment = 'local-powershell'
          summary = @{
            persistenceReady = $isWritable
            activeBackends = $backendsList
            blockingIssues = $blocking
            warnings = $warningsList
          }
          localFile = @{
            configured = $true
            fileExists = $fileExists
            writable = $isWritable
            contentFile = 'data/site-content.json'
            error = $writeErr
          }
        }
        continue
      }

      if ($path -eq '/api/logout' -and $method -eq 'POST') {
        $sess = Get-SessionFromRequest $req
        if ($null -ne $sess) {
          $Sessions.Remove($sess.Token)
        }
        $res.Headers.Add('Set-Cookie', 'vg_admin_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0')
        Send-Json $res 200 @{ ok = $true }
        continue
      }

      if ($path -eq '/api/change-password' -and $method -eq 'POST') {
        $sess = Get-SessionFromRequest $req
        if ($null -eq $sess) {
          Send-Json $res 401 @{ error = 'Authentication required' }
          continue
        }
        $body = Read-RequestBody $req 65536
        $payload = $body | ConvertFrom-Json
        if ([string]::IsNullOrWhiteSpace($payload.currentPassword) -or [string]::IsNullOrWhiteSpace($payload.newPassword) -or $payload.newPassword.Length -lt 8) {
          Send-Json $res 400 @{ error = 'New password must be at least 8 characters' }
          continue
        }
        $auth = [System.IO.File]::ReadAllText($AuthFile, $Utf8NoBom) | ConvertFrom-Json
        $saltBytes = [Convert]::FromBase64String($auth.salt)
        $expectedHash = [Convert]::FromBase64String($auth.hash)
        $actualHash = Get-PasswordHash -Password $payload.currentPassword -Salt $saltBytes -Iterations ([int]$auth.iterations)
        if (-not (Test-FixedTimeEquals -A $actualHash -B $expectedHash)) {
          Send-Json $res 403 @{ error = 'Current password is incorrect' }
          continue
        }
        $newSalt = New-Object byte[] 16
        $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($newSalt) } finally { $rng.Dispose() }
        $newHash = Get-PasswordHash -Password $payload.newPassword -Salt $newSalt -Iterations 100000
        $updatedAuth = [ordered]@{
          username   = $auth.username
          iterations = 100000
          salt       = [Convert]::ToBase64String($newSalt)
          hash       = [Convert]::ToBase64String($newHash)
          updatedAt  = (Get-Date).ToString('o')
        }
        [System.IO.File]::WriteAllText($AuthFile, ($updatedAuth | ConvertTo-Json -Depth 4), $Utf8NoBom)
        Send-Json $res 200 @{ ok = $true }
        continue
      }

      if ($path -eq '/api/upload' -and $method -eq 'POST') {
        $sess = Get-SessionFromRequest $req
        if ($null -eq $sess) {
          Send-Json $res 401 @{ error = 'Authentication required to upload images' }
          continue
        }
        $body = Read-RequestBody $req 8388608
        $payload = $body | ConvertFrom-Json
        if ([string]::IsNullOrWhiteSpace($payload.dataUrl)) {
          Send-Json $res 400 @{ error = 'Missing image data' }
          continue
        }
        $m = [regex]::Match($payload.dataUrl, '^data:image/(png|jpeg|jpg|webp|svg\+xml);base64,(.+)$')
        if (-not $m.Success) {
          Send-Json $res 400 @{ error = 'Unsupported image format. Allowed: PNG, JPEG, WebP, SVG' }
          continue
        }
        $fmt = $m.Groups[1].Value
        $ext = switch ($fmt) {
          'jpeg' { 'jpg' }
          'jpg'  { 'jpg' }
          'png'  { 'png' }
          'webp' { 'webp' }
          'svg+xml' { 'svg' }
          default { 'png' }
        }
        $imgBytes = [Convert]::FromBase64String($m.Groups[2].Value)
        if ($imgBytes.Length -gt 5242880) {
          Send-Json $res 413 @{ error = 'Image exceeds 5 MB maximum upload limit' }
          continue
        }
        $safeBase = if ($payload.filename) {
          ([System.IO.Path]::GetFileNameWithoutExtension($payload.filename) -replace '[^a-zA-Z0-9_-]', '-').Trim('-').ToLowerInvariant()
        } else { 'img' }
        if ([string]::IsNullOrWhiteSpace($safeBase)) { $safeBase = 'img' }
        if ($safeBase.Length -gt 32) { $safeBase = $safeBase.Substring(0, 32) }
        $outName = "$safeBase-$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())-$(New-RandomHex 3).$ext"
        $outPath = Join-Path $UploadsDir $outName
        [System.IO.File]::WriteAllBytes($outPath, $imgBytes)
        Send-Json $res 200 @{ ok = $true; url = "assets/uploads/$outName" }
        continue
      }

      # ---- Security: Block direct access to server files and auth/data internals ----
      if ($path -match '^/data/' -or $path -match '\.ps1$' -or $path -match '\.bat$') {
        $res.StatusCode = 403
        $bytes = $Utf8NoBom.GetBytes('403 Forbidden')
        $res.OutputStream.Write($bytes, 0, $bytes.Length)
        $res.Close()
        continue
      }

      # ---- Static File Serving ----
      if ($path -eq '/') { $path = '/index.html' }
      if ($path -eq '/admin') { $path = '/admin.html' }
      if ($path -eq '/login') { $path = '/login.html' }
      if ($path -eq '/favicon.ico') {
        $res.StatusCode = 204
        $res.Close()
        continue
      }

      $rel = $path.TrimStart('/').Replace('/', '\')
      $fullPath = [System.IO.Path]::GetFullPath((Join-Path $RootDir $rel))
      if (-not $fullPath.StartsWith($RootDir, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $fullPath -PathType Leaf)) {
        $res.StatusCode = 404
        $bytes = $Utf8NoBom.GetBytes('404 Not Found')
        if ($method -ne 'HEAD') {
          $res.OutputStream.Write($bytes, 0, $bytes.Length)
        }
        $res.Close()
        continue
      }

      $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
      $res.ContentType = if ($MimeTypes.ContainsKey($ext)) { $MimeTypes[$ext] } else { 'application/octet-stream' }
      $res.Headers['Cache-Control'] = 'no-cache'
      $bytes = [System.IO.File]::ReadAllBytes($fullPath)
      $res.ContentLength64 = $bytes.Length
      if ($method -ne 'HEAD') {
        $res.OutputStream.Write($bytes, 0, $bytes.Length)
      }
      $res.Close()
    } catch {
      if ($ctx -and $ctx.Response) {
        try {
          if ($_.Exception.Message -eq 'PayloadTooLarge') {
            Send-Json $ctx.Response 413 @{ error = 'Request payload too large' }
          } else {
            Send-Json $ctx.Response 500 @{ error = ($_.Exception.Message -replace '\r|\n', ' ') }
          }
        } catch {
          try { $ctx.Response.Abort() } catch {}
        }
      }
    }
  }
} finally {
  $Listener.Stop()
}
