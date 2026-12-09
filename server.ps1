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
$InquiriesFile = Join-Path $DataDir 'inquiries.json'
$BuyersFile = Join-Path $DataDir 'buyers.json'
$AuthFile = Join-Path $DataDir 'admin-auth.json'

if (-not (Test-Path $DataDir)) { New-Item -ItemType Directory -Path $DataDir -Force | Out-Null }
if (-not (Test-Path $UploadsDir)) { New-Item -ItemType Directory -Path $UploadsDir -Force | Out-Null }
if (-not (Test-Path $InquiriesFile)) { [System.IO.File]::WriteAllText($InquiriesFile, '[]', (New-Object System.Text.UTF8Encoding($false))) }
if (-not (Test-Path $BuyersFile)) { [System.IO.File]::WriteAllText($BuyersFile, '[]', (New-Object System.Text.UTF8Encoding($false))) }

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

function Read-InquiriesList {
  if (-not (Test-Path $InquiriesFile)) { return @() }
  try {
    $raw = [System.IO.File]::ReadAllText($InquiriesFile, $Utf8NoBom)
    if ([string]::IsNullOrWhiteSpace($raw)) { return @() }
    $parsed = $raw | ConvertFrom-Json
    if ($null -eq $parsed) { return @() }
    return @($parsed)
  } catch {
    return @()
  }
}

function Write-InquiriesList($List) {
  $arr = @($List)
  $json = if ($arr.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject $arr -Depth 20 -Compress }
  if ($arr.Count -eq 1 -and -not $json.TrimStart().StartsWith('[')) {
    $json = "[$json]"
  }
  $tmpFile = "$InquiriesFile.tmp"
  [System.IO.File]::WriteAllText($tmpFile, $json, $Utf8NoBom)
  Move-Item -Path $tmpFile -Destination $InquiriesFile -Force
}

function Sanitize-InquiryText($Val, [int]$MaxLen = 400) {
  $s = if ($null -eq $Val) { '' } else { [string]$Val }
  $s = $s.Trim()
  if ($s.Length -gt $MaxLen) { $s = $s.Substring(0, $MaxLen) }
  return $s
}

function Normalize-PhoneKey($Raw) {
  $digits = ([string]($Raw -as [string])) -replace '[^\d]', ''
  if ($digits.StartsWith('00')) { $digits = $digits.Substring(2) }
  if ($digits.Length -gt 10) { return $digits.Substring($digits.Length - 10) }
  return $digits
}

function Read-BuyersList {
  if (-not (Test-Path $BuyersFile)) { return @() }
  try {
    $raw = [System.IO.File]::ReadAllText($BuyersFile, $Utf8NoBom)
    if ([string]::IsNullOrWhiteSpace($raw)) { return @() }
    $parsed = $raw | ConvertFrom-Json
    if ($null -eq $parsed) { return @() }
    return @($parsed)
  } catch {
    return @()
  }
}

function Write-BuyersList($List) {
  $arr = @($List)
  $json = if ($arr.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject $arr -Depth 20 -Compress }
  if ($arr.Count -eq 1 -and -not $json.TrimStart().StartsWith('[')) {
    $json = "[$json]"
  }
  $tmpFile = "$BuyersFile.tmp"
  [System.IO.File]::WriteAllText($tmpFile, $json, $Utf8NoBom)
  Move-Item -Path $tmpFile -Destination $BuyersFile -Force
}

$AllowedCustomerCats = @('new-customer', 'months-with-us', '1-year', '3-years', '5-years-vip', 'dealer')
$AllowedLeadStages = @('none', 'standard', 'warm', 'hot', 'qualified', 'converted')

function Get-DateOnlyString($Val, [string]$FallbackIso = '') {
  $raw = if ($null -ne $Val) { ([string]$Val).Trim() } else { '' }
  if ($raw -match '^(\d{4}-\d{2}-\d{2})') { return $Matches[1] }
  $fb = if ($FallbackIso) { $FallbackIso.Trim() } else { '' }
  if ($fb -match '^(\d{4}-\d{2}-\d{2})') { return $Matches[1] }
  return [DateTime]::UtcNow.ToString('yyyy-MM-dd')
}

function Calculate-TenureBreakdown([string]$ConnectedSinceStr) {
  $dateOnly = Get-DateOnlyString $ConnectedSinceStr ''
  $parts = $dateOnly -split '-'
  $startDt = [DateTime]::new([int]$parts[0], [int]$parts[1], [int]$parts[2])
  $today = [DateTime]::Now.Date
  if ($startDt -gt $today) { $startDt = $today }
  $sy = $startDt.Year; $sm = $startDt.Month; $sd = $startDt.Day
  $ey = $today.Year; $em = $today.Month; $ed = $today.Day
  $years = $ey - $sy
  $months = $em - $sm
  $days = $ed - $sd
  if ($days -lt 0) {
    $prevMonth = $today.AddMonths(-1)
    $days += [DateTime]::DaysInMonth($prevMonth.Year, $prevMonth.Month)
    $months -= 1
    if ($days -lt 0) {
      $prev2 = $today.AddMonths(-2)
      $days += [DateTime]::DaysInMonth($prev2.Year, $prev2.Month)
      $months -= 1
    }
  }
  if ($months -lt 0) {
    $months += 12
    $years -= 1
  }
  if ($years -lt 0) { $years = 0; $months = 0; $days = 0 }
  $totalDays = [Math]::Max(0, [int](($today - $startDt).TotalDays))
  $formatted = "$years Yr$(if($years -ne 1){'s'}), $months Mo$(if($months -ne 1){'s'}), $days Day$(if($days -ne 1){'s'})"
  return [ordered]@{
    connectedSince = $dateOnly
    years          = $years
    months         = $months
    days           = $days
    totalDays      = $totalDays
    formatted      = $formatted
  }
}

function ConvertTo-PublicInquiryStatus($Inq, $BuyersList) {
  $bObj = $Inq.buyer
  $bPhone = if ($bObj -and $bObj.phone) { [string]$bObj.phone } else { '' }
  $bEmail = if ($bObj -and $bObj.email) { ([string]$bObj.email).Trim().ToLowerInvariant() } else { '' }
  $pKey = Normalize-PhoneKey $bPhone
  $matchedB = $null
  if ($Inq.customerId) {
    foreach ($c in $BuyersList) {
      if ($c.id -eq $Inq.customerId) { $matchedB = $c; break }
    }
  }
  if ($null -eq $matchedB -and ($pKey -or $bEmail)) {
    foreach ($c in $BuyersList) {
      $cp = Normalize-PhoneKey $c.phone
      $ce = if ($c.email) { ([string]$c.email).Trim().ToLowerInvariant() } else { '' }
      if (($pKey -and $cp -eq $pKey) -or ($bEmail -and $ce -eq $bEmail)) {
        $matchedB = $c; break
      }
    }
  }
  $connSince = Get-DateOnlyString $(if ($Inq.connectedSince) { $Inq.connectedSince } elseif ($matchedB -and $matchedB.connectedSince) { $matchedB.connectedSince } elseif ($matchedB -and $matchedB.firstLoginAt) { $matchedB.firstLoginAt } else { '' }) ([string]$Inq.createdAt)
  $tenure = Calculate-TenureBreakdown $connSince
  $st = if ($Inq.status) { [string]$Inq.status } else { 'new' }
  $stLabels = @{ 'new' = 'Submitted'; 'in-progress' = 'Reviewing'; 'quoted' = 'Quoted'; 'closed' = 'Completed' }
  $msgCount = if ($Inq.messageHistory) { @($Inq.messageHistory).Count } else { 0 }
  return [ordered]@{
    id                = [string]$Inq.id
    status            = $st
    statusLabel       = $(if ($stLabels.ContainsKey($st)) { $stLabels[$st] } else { 'Submitted' })
    createdAt         = [string]$Inq.createdAt
    updatedAt         = $(if ($Inq.updatedAt) { [string]$Inq.updatedAt } else { [string]$Inq.createdAt })
    source            = $(if ($Inq.source) { [string]$Inq.source } else { 'whatsapp' })
    subject           = [string]$Inq.subject
    category          = [string]$Inq.category
    totalSkus         = $(if ($null -ne $Inq.totalSkus) { [int]$Inq.totalSkus } else { 0 })
    totalUnits        = $(if ($null -ne $Inq.totalUnits) { [int]$Inq.totalUnits } else { 0 })
    items             = $(if ($Inq.items) { @($Inq.items) } else { @() })
    buyerName         = $(if ($bObj -and $bObj.name) { [string]$bObj.name } else { '' })
    buyerCompany      = $(if ($bObj -and $bObj.company) { [string]$bObj.company } else { '' })
    customerCategory  = $(if ($Inq.customerCategory) { [string]$Inq.customerCategory } elseif ($matchedB -and $matchedB.customerCategory) { [string]$matchedB.customerCategory } else { 'new-customer' })
    connectedSince    = $connSince
    tenure            = $tenure
    messagesSentCount = $msgCount
    whatsappUrl       = [string]$Inq.whatsappUrl
  }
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

      if ($path -eq '/api/inquiry-status' -and $method -eq 'GET') {
        $qId = Sanitize-InquiryText $req.QueryString['id'] 64
        $qPhone = Normalize-PhoneKey $req.QueryString['phone']
        if ([string]::IsNullOrWhiteSpace($qId) -and [string]::IsNullOrWhiteSpace($qPhone)) {
          Send-Json $res 200 @{ inquiries = @(); message = 'Provide inquiry ID or phone number' }
          continue
        }
        $allInq = Read-InquiriesList
        $allBuyers = Read-BuyersList
        $matchedList = New-Object 'System.Collections.Generic.List[object]'
        foreach ($inqItem in $allInq) {
          $idHit = (-not [string]::IsNullOrWhiteSpace($qId)) -and (([string]$inqItem.id).ToLowerInvariant() -eq $qId.ToLowerInvariant())
          $iPhoneKey = if ($inqItem.buyer -and $inqItem.buyer.phone) { Normalize-PhoneKey $inqItem.buyer.phone } else { '' }
          $phoneHit = (-not [string]::IsNullOrWhiteSpace($qPhone)) -and ($qPhone.Length -ge 7) -and ($iPhoneKey -eq $qPhone)
          if ($idHit -or $phoneHit) {
            [void]$matchedList.Add((ConvertTo-PublicInquiryStatus $inqItem $allBuyers))
          }
        }
        Send-Json $res 200 @{ inquiries = [object[]]$matchedList.ToArray(); source = 'local-file' }
        continue
      }

      if ($path -eq '/api/inquiries' -and $method -eq 'GET') {
        $sess = Get-SessionFromRequest $req
        if ($null -eq $sess) {
          Send-Json $res 401 @{ error = 'Authentication required' }
          continue
        }
        $list = Read-InquiriesList
        Send-Json $res 200 @{ inquiries = [object[]]$list; source = 'local-file' }
        continue
      }

      if ($path -eq '/api/inquiries' -and $method -eq 'POST') {
        $body = Read-RequestBody $req 262144
        try {
          $payload = $body | ConvertFrom-Json
        } catch {
          Send-Json $res 400 @{ error = 'Invalid JSON payload' }
          continue
        }
        if ($null -eq $payload) {
          Send-Json $res 400 @{ error = 'Empty inquiry payload' }
          continue
        }

        $buyerObj = $payload.buyer
        $cleanItems = New-Object 'System.Collections.Generic.List[object]'
        if ($null -ne $payload.items) {
          foreach ($it in @($payload.items)) {
            if ($null -eq $it) { continue }
            $qty = 1
            try { $qty = [Math]::Max(1, [int]$it.qty) } catch { $qty = 1 }
            [void]$cleanItems.Add([ordered]@{
              id           = Sanitize-InquiryText $it.id 80
              sku          = Sanitize-InquiryText $it.sku 60
              name         = Sanitize-InquiryText $it.name 200
              categoryName = Sanitize-InquiryText $it.categoryName 120
              qty          = $qty
            })
          }
        }
        $totalSkus = $cleanItems.Count
        $totalUnits = 0
        foreach ($ci in $cleanItems) { $totalUnits += $ci.qty }

        $inqId = Sanitize-InquiryText $payload.id 64
        if ([string]::IsNullOrWhiteSpace($inqId)) {
          $inqId = "INQ-$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())-$(New-RandomHex 2)"
        }
        $createdAt = Sanitize-InquiryText $payload.createdAt 64
        if ([string]::IsNullOrWhiteSpace($createdAt)) {
          $createdAt = [DateTime]::UtcNow.ToString('o')
        }
        $waUrl = Sanitize-InquiryText $payload.whatsappUrl 4000
        if ($waUrl -and $waUrl -notmatch '^https://(wa\.me|api\.whatsapp\.com)/') {
          $waUrl = ''
        }

        $buyerName = $(if ($buyerObj) { Sanitize-InquiryText $buyerObj.name 120 } else { '' })
        $buyerComp = $(if ($buyerObj) { Sanitize-InquiryText $buyerObj.company 160 } else { '' })
        $buyerPhone = $(if ($buyerObj) { Sanitize-InquiryText $buyerObj.phone 60 } else { '' })
        $buyerEmail = $(if ($buyerObj) { Sanitize-InquiryText $buyerObj.email 120 } else { '' })
        $buyerNotes = $(if ($buyerObj) { Sanitize-InquiryText $buyerObj.notes 500 } else { '' })

        $phoneKey = Normalize-PhoneKey $buyerPhone
        $emailKey = $buyerEmail.ToLowerInvariant()

        $custCategory = 'new-customer'
        $yearsWithUs = '0'
        $isLeadFlag = $false
        $leadStageVal = 'none'
        $matchedCustId = ''
        $connSince = Get-DateOnlyString $payload.connectedSince $createdAt

        $buyersAll = Read-BuyersList
        foreach ($bRec in $buyersAll) {
          $bPhoneKey = Normalize-PhoneKey $bRec.phone
          $bEmailKey = if ($bRec.email) { ([string]$bRec.email).Trim().ToLowerInvariant() } else { '' }
          if (($phoneKey -and $bPhoneKey -eq $phoneKey) -or ($emailKey -and $bEmailKey -eq $emailKey)) {
            $matchedCustId = [string]$bRec.id
            if ($bRec.customerCategory -and ($AllowedCustomerCats -contains [string]$bRec.customerCategory)) {
              $custCategory = [string]$bRec.customerCategory
            }
            if ($bRec.connectedSince) {
              $connSince = Get-DateOnlyString $bRec.connectedSince $createdAt
            } elseif ($bRec.firstLoginAt) {
              $connSince = Get-DateOnlyString $bRec.firstLoginAt $createdAt
            }
            if ($bRec.yearsWithUs) { $yearsWithUs = [string]$bRec.yearsWithUs }
            $isLeadFlag = [bool]$bRec.isLead
            if ($bRec.leadStage -and ($AllowedLeadStages -contains [string]$bRec.leadStage)) {
              $leadStageVal = [string]$bRec.leadStage
            }
            break
          }
        }

        $existing = Read-InquiriesList
        if (-not $matchedCustId -and ($phoneKey -or $emailKey)) {
          foreach ($prevInq in $existing) {
            if (-not $prevInq.buyer) { continue }
            $pPhoneKey = Normalize-PhoneKey $prevInq.buyer.phone
            $pEmailKey = if ($prevInq.buyer.email) { ([string]$prevInq.buyer.email).Trim().ToLowerInvariant() } else { '' }
            if (($phoneKey -and $pPhoneKey -eq $phoneKey) -or ($emailKey -and $pEmailKey -eq $emailKey)) {
              if ($prevInq.customerCategory -and ($AllowedCustomerCats -contains [string]$prevInq.customerCategory)) {
                $custCategory = [string]$prevInq.customerCategory
              }
              if ($prevInq.connectedSince) {
                $connSince = Get-DateOnlyString $prevInq.connectedSince $createdAt
              } elseif ($prevInq.createdAt) {
                $connSince = Get-DateOnlyString $prevInq.createdAt $createdAt
              }
              if ($prevInq.yearsWithUs) { $yearsWithUs = [string]$prevInq.yearsWithUs }
              if ([bool]$prevInq.isLead) { $isLeadFlag = $true }
              if ($prevInq.leadStage -and ($AllowedLeadStages -contains [string]$prevInq.leadStage)) {
                $leadStageVal = [string]$prevInq.leadStage
              }
              break
            }
          }
        }

        $entry = [ordered]@{
          id               = $inqId
          createdAt        = $createdAt
          updatedAt        = $createdAt
          connectedSince   = $connSince
          source           = $(if ($payload.source) { Sanitize-InquiryText $payload.source 40 } else { 'quote-drawer' })
          status           = 'new'
          isLead           = $isLeadFlag
          leadStage        = $leadStageVal
          customerCategory = $custCategory
          yearsWithUs      = $yearsWithUs
          customerId       = $matchedCustId
          buyer            = [ordered]@{
            name    = $buyerName
            company = $buyerComp
            phone   = $buyerPhone
            email   = $buyerEmail
            notes   = $buyerNotes
          }
          items            = [object[]]$cleanItems.ToArray()
          totalSkus        = $totalSkus
          totalUnits       = $totalUnits
          category         = Sanitize-InquiryText $payload.category 120
          subject          = Sanitize-InquiryText $payload.subject 200
          messageText      = Sanitize-InquiryText $payload.messageText 4000
          whatsappUrl      = $waUrl
          adminNotes       = ''
          messageHistory   = @()
        }

        $next = New-Object 'System.Collections.Generic.List[object]'
        [void]$next.Add($entry)
        foreach ($ex in $existing) {
          if ($ex.id -ne $entry.id -and $next.Count -lt 500) {
            [void]$next.Add($ex)
          }
        }
        Write-InquiriesList $next.ToArray()
        Send-Json $res 201 @{ ok = $true; stored = $true; inquiry = $entry; source = 'local-file' }
        continue
      }

      if ($path -eq '/api/inquiries' -and $method -eq 'PATCH') {
        $sess = Get-SessionFromRequest $req
        if ($null -eq $sess) {
          Send-Json $res 401 @{ error = 'Authentication required' }
          continue
        }
        $body = Read-RequestBody $req 65536
        $payload = $body | ConvertFrom-Json
        $targetId = Sanitize-InquiryText $payload.id 64
        if ([string]::IsNullOrWhiteSpace($targetId)) {
          Send-Json $res 400 @{ error = 'Inquiry id is required' }
          continue
        }
        $allowedStatuses = @('new', 'in-progress', 'quoted', 'closed')
        $propNames = @($payload.PSObject.Properties.Name)
        $existing = Read-InquiriesList
        $updatedItem = $null
        $next = New-Object 'System.Collections.Generic.List[object]'
        foreach ($ex in $existing) {
          if ($ex.id -eq $targetId) {
            if (('status' -in $propNames) -and ($allowedStatuses -contains [string]$payload.status)) {
              $ex | Add-Member -NotePropertyName status -NotePropertyValue ([string]$payload.status) -Force
            }
            if ('adminNotes' -in $propNames) {
              $ex | Add-Member -NotePropertyName adminNotes -NotePropertyValue (Sanitize-InquiryText $payload.adminNotes 600) -Force
            }
            if ('isLead' -in $propNames) {
              $leadBool = [bool]$payload.isLead
              $ex | Add-Member -NotePropertyName isLead -NotePropertyValue $leadBool -Force
            }
            if (('leadStage' -in $propNames) -and ($AllowedLeadStages -contains [string]$payload.leadStage)) {
              $ex | Add-Member -NotePropertyName leadStage -NotePropertyValue ([string]$payload.leadStage) -Force
            }
            if (('customerCategory' -in $propNames) -and ($AllowedCustomerCats -contains [string]$payload.customerCategory)) {
              $ex | Add-Member -NotePropertyName customerCategory -NotePropertyValue ([string]$payload.customerCategory) -Force
            }
            if ('yearsWithUs' -in $propNames) {
              $ex | Add-Member -NotePropertyName yearsWithUs -NotePropertyValue (Sanitize-InquiryText $payload.yearsWithUs 40) -Force
            }
            if ('connectedSince' -in $propNames) {
              $ex | Add-Member -NotePropertyName connectedSince -NotePropertyValue (Get-DateOnlyString $payload.connectedSince ([string]$ex.createdAt)) -Force
            }
            $ex | Add-Member -NotePropertyName updatedAt -NotePropertyValue ([DateTime]::UtcNow.ToString('o')) -Force
            if ('customerId' -in $propNames) {
              $ex | Add-Member -NotePropertyName customerId -NotePropertyValue (Sanitize-InquiryText $payload.customerId 64) -Force
            }
            if ('buyerPhone' -in $propNames) {
              if (-not $ex.buyer) {
                $ex | Add-Member -NotePropertyName buyer -NotePropertyValue ([pscustomobject]@{ name=''; company=''; phone=''; email=''; notes='' }) -Force
              }
              $ex.buyer | Add-Member -NotePropertyName phone -NotePropertyValue (Sanitize-InquiryText $payload.buyerPhone 60) -Force
            }
            if (('appendMessage' -in $propNames) -and $null -ne $payload.appendMessage) {
              $msgObj = $payload.appendMessage
              $hist = if ($ex.messageHistory) { New-Object 'System.Collections.Generic.List[object]' (, @($ex.messageHistory)) } else { New-Object 'System.Collections.Generic.List[object]' }
              $skusList = @()
              if ($msgObj.catalogSkus) {
                $skusList = @($msgObj.catalogSkus | ForEach-Object { Sanitize-InquiryText $_ 60 })
              }
              $msgEntry = [ordered]@{
                id          = "MSG-$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())-$(New-RandomHex 2)"
                sentAt      = [DateTime]::UtcNow.ToString('o')
                sentBy      = $sess.Username
                toPhone     = Sanitize-InquiryText $msgObj.toPhone 60
                text        = Sanitize-InquiryText $msgObj.text 4000
                catalogSkus = [object[]]$skusList
              }
              $hist.Insert(0, $msgEntry)
              if ($hist.Count -gt 50) { $hist = New-Object 'System.Collections.Generic.List[object]' (, @($hist[0..49])) }
              $ex | Add-Member -NotePropertyName messageHistory -NotePropertyValue ([object[]]$hist.ToArray()) -Force
            }
            $updatedItem = $ex
          }
          [void]$next.Add($ex)
        }
        if ($null -eq $updatedItem) {
          Send-Json $res 404 @{ error = 'Inquiry not found' }
          continue
        }
        Write-InquiriesList $next.ToArray()
        Send-Json $res 200 @{ ok = $true; inquiry = $updatedItem }
        continue
      }

      if ($path -eq '/api/inquiries' -and $method -eq 'DELETE') {
        $sess = Get-SessionFromRequest $req
        if ($null -eq $sess) {
          Send-Json $res 401 @{ error = 'Authentication required' }
          continue
        }
        $targetId = Sanitize-InquiryText $req.QueryString['id'] 64
        if ([string]::IsNullOrWhiteSpace($targetId)) {
          $body = Read-RequestBody $req 32768
          if (-not [string]::IsNullOrWhiteSpace($body)) {
            try {
              $payload = $body | ConvertFrom-Json
              $targetId = Sanitize-InquiryText $payload.id 64
            } catch {}
          }
        }
        if ([string]::IsNullOrWhiteSpace($targetId)) {
          Send-Json $res 400 @{ error = 'Inquiry id is required' }
          continue
        }
        $existing = Read-InquiriesList
        $next = @($existing | Where-Object { $_.id -ne $targetId })
        Write-InquiriesList $next
        Send-Json $res 200 @{ ok = $true; deletedId = $targetId }
        continue
      }

      if ($path -eq '/api/buyers' -and $method -eq 'GET') {
        $sess = Get-SessionFromRequest $req
        if ($null -eq $sess) {
          Send-Json $res 401 @{ error = 'Authentication required' }
          continue
        }
        $list = Read-BuyersList
        Send-Json $res 200 @{
          buyers      = [object[]]$list
          source      = 'local-file'
          adminSession = @{ username = $sess.Username; authMode = 'HttpOnly Session' }
        }
        continue
      }

      if ($path -eq '/api/buyers' -and $method -eq 'POST') {
        $body = Read-RequestBody $req 65536
        try {
          $payload = $body | ConvertFrom-Json
        } catch {
          Send-Json $res 400 @{ error = 'Invalid JSON payload' }
          continue
        }
        if ($null -eq $payload) {
          Send-Json $res 400 @{ error = 'Empty payload' }
          continue
        }
        $name = Sanitize-InquiryText $payload.name 120
        $company = Sanitize-InquiryText $payload.company 160
        $phone = Sanitize-InquiryText $payload.phone 60
        $email = Sanitize-InquiryText $payload.email 120
        $reqBuyerId = Sanitize-InquiryText $payload.id 64
        $prevPhoneKey = Normalize-PhoneKey $payload.previousPhone
        $prevEmailKey = if ($payload.previousEmail) { (Sanitize-InquiryText $payload.previousEmail 120).ToLowerInvariant() } else { '' }
        $isProfileUpdate = [bool]$payload.isProfileUpdate
        $propNamesPost = @($payload.PSObject.Properties.Name)
        if ([string]::IsNullOrWhiteSpace($name) -and [string]::IsNullOrWhiteSpace($phone) -and [string]::IsNullOrWhiteSpace($email)) {
          Send-Json $res 400 @{ error = 'Name or phone is required' }
          continue
        }

        $phoneKey = Normalize-PhoneKey $phone
        $emailKey = $email.ToLowerInvariant()
        $nowIso = [DateTime]::UtcNow.ToString('o')
        $existing = Read-BuyersList
        $matched = $null
        $next = New-Object 'System.Collections.Generic.List[object]'

        foreach ($b in $existing) {
          $bPhoneKey = Normalize-PhoneKey $b.phone
          $bEmailKey = if ($b.email) { ([string]$b.email).Trim().ToLowerInvariant() } else { '' }
          $isMatch = ($null -eq $matched) -and (
            ($reqBuyerId -and [string]$b.id -eq $reqBuyerId) -or
            ($prevPhoneKey -and $bPhoneKey -eq $prevPhoneKey) -or
            ($prevEmailKey -and $bEmailKey -eq $prevEmailKey) -or
            ($phoneKey -and $bPhoneKey -eq $phoneKey) -or
            ($emailKey -and $bEmailKey -eq $emailKey)
          )
          if ($isMatch) {
            if ($name) { $b | Add-Member -NotePropertyName name -NotePropertyValue $name -Force }
            if ($company -or ($isProfileUpdate -and ('company' -in $propNamesPost))) {
              $b | Add-Member -NotePropertyName company -NotePropertyValue $company -Force
            }
            if ($phone) { $b | Add-Member -NotePropertyName phone -NotePropertyValue $phone -Force }
            if ($email -or ($isProfileUpdate -and ('email' -in $propNamesPost))) {
              $b | Add-Member -NotePropertyName email -NotePropertyValue $email -Force
            }
            if (-not $isProfileUpdate) {
              $cnt = 1
              try { $cnt = [int]$b.loginCount + 1 } catch { $cnt = 1 }
              $b | Add-Member -NotePropertyName loginCount -NotePropertyValue $cnt -Force
              $b | Add-Member -NotePropertyName lastLoginAt -NotePropertyValue $nowIso -Force
            }
            $b | Add-Member -NotePropertyName updatedAt -NotePropertyValue $nowIso -Force
            $matched = $b
          } else {
            [void]$next.Add($b)
          }
        }

        if ($null -eq $matched) {
          $custCat = if ($payload.customerCategory -and ($AllowedCustomerCats -contains [string]$payload.customerCategory)) { [string]$payload.customerCategory } else { 'new-customer' }
          $yrs = if ($payload.yearsWithUs) { Sanitize-InquiryText $payload.yearsWithUs 40 } else { '0' }
          $connSinceBuyer = Get-DateOnlyString $payload.connectedSince $nowIso
          $leadFlg = [bool]$payload.isLead
          $leadStg = if ($payload.leadStage -and ($AllowedLeadStages -contains [string]$payload.leadStage)) { [string]$payload.leadStage } else { 'none' }
          $matched = [ordered]@{
            id               = "CUST-$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())-$(New-RandomHex 2)"
            name             = $name
            company          = $company
            phone            = $phone
            email            = $email
            customerCategory = $custCat
            yearsWithUs      = $yrs
            connectedSince   = $connSinceBuyer
            isLead           = $leadFlg
            leadStage        = $leadStg
            notes            = $(if ($payload.notes) { Sanitize-InquiryText $payload.notes 600 } else { '' })
            source           = $(if ($payload.source) { Sanitize-InquiryText $payload.source 40 } else { 'buyer-login' })
            loginCount       = 1
            firstLoginAt     = $nowIso
            lastLoginAt      = $nowIso
            updatedAt        = $nowIso
            messageHistory   = @()
          }
        }

        $finalList = New-Object 'System.Collections.Generic.List[object]'
        [void]$finalList.Add($matched)
        foreach ($item in $next) {
          if ($finalList.Count -lt 500) { [void]$finalList.Add($item) }
        }
        Write-BuyersList $finalList.ToArray()
        Send-Json $res 201 @{ ok = $true; stored = $true; buyer = $matched }
        continue
      }

      if ($path -eq '/api/buyers' -and $method -eq 'PATCH') {
        $sess = Get-SessionFromRequest $req
        if ($null -eq $sess) {
          Send-Json $res 401 @{ error = 'Authentication required' }
          continue
        }
        $body = Read-RequestBody $req 65536
        $payload = $body | ConvertFrom-Json
        $targetId = Sanitize-InquiryText $payload.id 64
        if ([string]::IsNullOrWhiteSpace($targetId)) {
          Send-Json $res 400 @{ error = 'Customer id is required' }
          continue
        }
        $propNames = @($payload.PSObject.Properties.Name)
        $existing = Read-BuyersList
        $updatedBuyer = $null
        $next = New-Object 'System.Collections.Generic.List[object]'
        foreach ($b in $existing) {
          if ($b.id -eq $targetId) {
            if ('name' -in $propNames) { $b | Add-Member -NotePropertyName name -NotePropertyValue (Sanitize-InquiryText $payload.name 120) -Force }
            if ('company' -in $propNames) { $b | Add-Member -NotePropertyName company -NotePropertyValue (Sanitize-InquiryText $payload.company 160) -Force }
            if ('phone' -in $propNames) { $b | Add-Member -NotePropertyName phone -NotePropertyValue (Sanitize-InquiryText $payload.phone 60) -Force }
            if ('email' -in $propNames) { $b | Add-Member -NotePropertyName email -NotePropertyValue (Sanitize-InquiryText $payload.email 120) -Force }
            if (('customerCategory' -in $propNames) -and ($AllowedCustomerCats -contains [string]$payload.customerCategory)) {
              $b | Add-Member -NotePropertyName customerCategory -NotePropertyValue ([string]$payload.customerCategory) -Force
            }
            if ('yearsWithUs' -in $propNames) { $b | Add-Member -NotePropertyName yearsWithUs -NotePropertyValue (Sanitize-InquiryText $payload.yearsWithUs 40) -Force }
            if ('connectedSince' -in $propNames) {
              $b | Add-Member -NotePropertyName connectedSince -NotePropertyValue (Get-DateOnlyString $payload.connectedSince ([string]$b.firstLoginAt)) -Force
            }
            $b | Add-Member -NotePropertyName updatedAt -NotePropertyValue ([DateTime]::UtcNow.ToString('o')) -Force
            if ('isLead' -in $propNames) { $b | Add-Member -NotePropertyName isLead -NotePropertyValue ([bool]$payload.isLead) -Force }
            if (('leadStage' -in $propNames) -and ($AllowedLeadStages -contains [string]$payload.leadStage)) {
              $b | Add-Member -NotePropertyName leadStage -NotePropertyValue ([string]$payload.leadStage) -Force
            }
            if ('notes' -in $propNames) { $b | Add-Member -NotePropertyName notes -NotePropertyValue (Sanitize-InquiryText $payload.notes 600) -Force }
            if (('appendMessage' -in $propNames) -and $null -ne $payload.appendMessage) {
              $msgObj = $payload.appendMessage
              $hist = if ($b.messageHistory) { New-Object 'System.Collections.Generic.List[object]' (, @($b.messageHistory)) } else { New-Object 'System.Collections.Generic.List[object]' }
              $skusList = @()
              if ($msgObj.catalogSkus) {
                $skusList = @($msgObj.catalogSkus | ForEach-Object { Sanitize-InquiryText $_ 60 })
              }
              $msgEntry = [ordered]@{
                id          = "MSG-$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())-$(New-RandomHex 2)"
                sentAt      = [DateTime]::UtcNow.ToString('o')
                sentBy      = $sess.Username
                toPhone     = Sanitize-InquiryText $msgObj.toPhone 60
                text        = Sanitize-InquiryText $msgObj.text 4000
                catalogSkus = [object[]]$skusList
              }
              $hist.Insert(0, $msgEntry)
              if ($hist.Count -gt 50) { $hist = New-Object 'System.Collections.Generic.List[object]' (, @($hist[0..49])) }
              $b | Add-Member -NotePropertyName messageHistory -NotePropertyValue ([object[]]$hist.ToArray()) -Force
            }
            $updatedBuyer = $b
          }
          [void]$next.Add($b)
        }
        if ($null -eq $updatedBuyer) {
          Send-Json $res 404 @{ error = 'Customer not found' }
          continue
        }
        Write-BuyersList $next.ToArray()
        Send-Json $res 200 @{ ok = $true; buyer = $updatedBuyer }
        continue
      }

      if ($path -eq '/api/buyers' -and $method -eq 'DELETE') {
        $sess = Get-SessionFromRequest $req
        if ($null -eq $sess) {
          Send-Json $res 401 @{ error = 'Authentication required' }
          continue
        }
        $targetId = Sanitize-InquiryText $req.QueryString['id'] 64
        if ([string]::IsNullOrWhiteSpace($targetId)) {
          $body = Read-RequestBody $req 32768
          if (-not [string]::IsNullOrWhiteSpace($body)) {
            try {
              $payload = $body | ConvertFrom-Json
              $targetId = Sanitize-InquiryText $payload.id 64
            } catch {}
          }
        }
        if ([string]::IsNullOrWhiteSpace($targetId)) {
          Send-Json $res 400 @{ error = 'Customer id is required' }
          continue
        }
        $existing = Read-BuyersList
        $next = @($existing | Where-Object { $_.id -ne $targetId })
        Write-BuyersList $next
        Send-Json $res 200 @{ ok = $true; deletedId = $targetId }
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
