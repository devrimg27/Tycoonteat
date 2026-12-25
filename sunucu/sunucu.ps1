# Runs the game server on this computer. Started by the .bat files; see KURULUM.md.
# Saved as UTF-8 with BOM so that Windows PowerShell 5.1 reads the Turkish letters.
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('kur', 'adres', 'durdur', 'baslat', 'yedekle', 'geri', 'durum', 'panel')]
  [string]$Komut
)

$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Set-Location -LiteralPath $PSScriptRoot
$EnvFile = Join-Path $PSScriptRoot '.env'

function Fail([string]$text) {
  Write-Host ''
  Write-Host "HATA: $text" -ForegroundColor Red
  exit 1
}

function Test-Docker {
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Fail 'Docker Desktop kurulu değil. Önce KURULUM.md dosyasındaki 1. adımı yap.'
  }
  docker info 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Fail 'Docker çalışmıyor. Docker Desktop programını aç, "Engine running" yazınca tekrar dene.'
  }
}

function Read-Settings {
  $settings = @{}
  if (Test-Path -LiteralPath $EnvFile) {
    foreach ($line in [System.IO.File]::ReadAllLines($EnvFile)) {
      if ($line -match '^([A-Z_0-9]+)=(.*)$') { $settings[$Matches[1]] = $Matches[2].Trim("'") }
    }
  }
  return $settings
}

function Save-Settings($settings) {
  $lines = @('# Gizli ayarlar: bu dosyayı kimseyle paylaşma ve silme.')
  foreach ($key in ($settings.Keys | Sort-Object)) { $lines += "$key='$($settings[$key])'" }
  $utf8 = New-Object System.Text.UTF8Encoding $false
  [System.IO.File]::WriteAllText($EnvFile, (($lines -join "`n") + "`n"), $utf8)
}

function New-Password([int]$length = 24) {
  $bytes = New-Object byte[] $length
  $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $random.GetBytes($bytes)
  $random.Dispose()
  return (($bytes | ForEach-Object { $_.ToString('x2') }) -join '')
}

# The key that signs the phone app's updates. It is made here and never leaves this computer; the
# app only takes updates signed with it, so a lost key means a new version through the store.
function New-UpdateKey($settings) {
  $scripts = (Resolve-Path (Join-Path $PSScriptRoot '../apps/web/scripts')).Path
  $made = docker run --rm --network none -v "${scripts}:/s:ro" node:22-alpine node --no-warnings /s/update.ts keygen
  $parts = "$made".Trim() -split ' '
  if ($LASTEXITCODE -ne 0 -or $parts.Count -ne 2) { Fail 'Güncelleme anahtarı oluşturulamadı.' }
  $settings['UPDATE_PRIVATE_KEY'] = $parts[0]
  $settings['UPDATE_PUBLIC_KEY'] = $parts[1]
}

function Assert-Installed {
  if (-not (Test-Path -LiteralPath $EnvFile)) { Fail 'Önce 1-KUR.bat dosyasını çalıştır.' }
}

function Show-Address {
  $settings = Read-Settings
  $port = $settings['YEREL_PORT']
  Write-Host ''
  Write-Host "Bu bilgisayardan : http://localhost:$port"
  if ($settings['COMPOSE_PROFILES'] -eq 'sabit') {
    Write-Host "Herkes için      : https://$($settings['ALAN_ADI'])" -ForegroundColor Green
    Write-Host ''
    Write-Host 'Telefon uygulaması için Claude''a gönder (gizli değildir):'
    Write-Host "  Adres             : https://$($settings['ALAN_ADI'])"
    Write-Host "  Güncelleme kodu   : $($settings['UPDATE_PUBLIC_KEY'])"
    return
  }
  # The newest address in the tunnel's log is the live one.
  for ($try = 0; $try -lt 30; $try++) {
    $log = (docker compose logs --no-log-prefix tunel-gecici) -join "`n"
    $found = [regex]::Matches($log, 'https://(?!api\.)[a-z0-9-]+\.trycloudflare\.com')
    if ($found.Count -gt 0) {
      Write-Host "Herkes için      : $($found[$found.Count - 1].Value)" -ForegroundColor Green
      Write-Host 'Bu adres geçicidir: sunucu ya da bilgisayar yeniden başlayınca değişir.'
      return
    }
    Start-Sleep -Seconds 2
  }
  Fail 'Geçici adres alınamadı. İnterneti kontrol et, sonra 2-ADRES.bat ile tekrar bak.'
}

function Install-Server {
  $settings = Read-Settings
  if (-not $settings.ContainsKey('DB_PASSWORD')) {
    $volumes = docker volume ls --format '{{.Name}}'
    if ($volumes -contains 'enzenginler_db-data') {
      Fail ('Bu bilgisayarda eski oyun verisi var ama .env dosyası yok. Eski klasördeki ' +
        '.env dosyasını bu klasöre kopyalayıp tekrar dene. Hiçbir şey silinmedi.')
    }
    $settings['DB_PASSWORD'] = New-Password
  }
  if (-not $settings.ContainsKey('YEREL_PORT')) { $settings['YEREL_PORT'] = '8090' }
  if (-not $settings.ContainsKey('ADMIN_PASSWORD')) { $settings['ADMIN_PASSWORD'] = New-Password 8 }
  if (-not $settings.ContainsKey('PANEL_PORT')) { $settings['PANEL_PORT'] = '8091' }

  if (-not $settings.ContainsKey('YEDEK_2')) {
    Write-Host 'Yedeklerin ikinci kopyası nereye yazılsın? Başka bir disk seç, örnek: D:\EnZenginlerYedek'
    $folder = (Read-Host 'Klasör (boş bırakırsan bu klasörün içine)').Trim().Trim('"')
    if ($folder -ne '') {
      New-Item -ItemType Directory -Force -Path $folder -ErrorAction SilentlyContinue | Out-Null
      if (-not (Test-Path -LiteralPath $folder -PathType Container)) {
        Fail "Klasör açılamadı: $folder"
      }
      $settings['YEDEK_2'] = $folder.Replace('\', '/')
    }
  }

  Write-Host ''
  Write-Host 'Adres türü:  1 = geçici adres (hesap gerekmez, her açılışta değişir)'
  Write-Host '             2 = kendi alan adın (Cloudflare tünel anahtarı gerekir)'
  $default = if ($settings['COMPOSE_PROFILES'] -eq 'sabit') { '2' } else { '1' }
  $choice = (Read-Host "Seçimin (boş = $default)").Trim()
  if ($choice -eq '') { $choice = $default }
  if ($choice -eq '2') {
    $domain = (Read-Host "Adres, örnek: oyun.alanadin.com (boş = $($settings['ALAN_ADI']))").Trim()
    if ($domain -ne '') { $settings['ALAN_ADI'] = $domain -replace '^https?://', '' -replace '/.*$', '' }
    $token = (Read-Host 'Tünel anahtarı (kayıtlıysa boş bırak)').Trim()
    if ($token -ne '') { $settings['TUNNEL_TOKEN'] = $token }
    if (-not $settings['ALAN_ADI'] -or -not $settings['TUNNEL_TOKEN']) {
      Fail 'Kendi alan adın için hem adres hem tünel anahtarı gerekli.'
    }
    $settings['COMPOSE_PROFILES'] = 'sabit'
  } elseif ($choice -eq '1') {
    $settings['COMPOSE_PROFILES'] = 'gecici'
  } else {
    Fail '1 ya da 2 yazmalısın.'
  }
  if ($settings['ALAN_ADI'] -and -not ($settings['UPDATE_PRIVATE_KEY'] -and $settings['UPDATE_PUBLIC_KEY'])) {
    New-UpdateKey $settings
  }
  Save-Settings $settings

  Write-Host ''
  Write-Host 'Kuruluyor. İlk seferde internet hızına göre birkaç dakika sürer...'
  # The tunnel that is not chosen must not stay open.
  docker compose --profile gecici --profile sabit stop tunel-gecici tunel-sabit 2>&1 | Out-Null
  Start-Stack @('--build')
}

function Start-Stack([string[]]$extra) {
  docker compose up -d --wait @extra
  if ($LASTEXITCODE -ne 0) { Fail 'Sunucu açılamadı. 7-DURUM.bat çıktısını Claude''a gönder.' }
  Write-Host ''
  Write-Host 'Sunucu çalışıyor.' -ForegroundColor Green
  Show-Address
}

function Show-Panel {
  $settings = Read-Settings
  if (-not $settings['ADMIN_PASSWORD']) { Fail 'Panel bu kurulumda yok. 1-KUR.bat dosyasını yeniden çalıştır.' }
  $url = "http://localhost:$($settings['PANEL_PORT'])"
  Write-Host ''
  Write-Host "Yönetim paneli : $url" -ForegroundColor Green
  Write-Host "Şifre          : $($settings['ADMIN_PASSWORD'])"
  Write-Host 'Panel yalnızca bu bilgisayarda açılır. Şifreyi kimseye gönderme.'
  Set-Clipboard -Value $settings['ADMIN_PASSWORD'] -ErrorAction SilentlyContinue
  if ($?) { Write-Host 'Şifre kopyalandı: giriş ekranında Ctrl+V ile yapıştır.' }
  try { Start-Process $url } catch { Write-Host 'Bu adresi tarayıcıda aç.' }
}

function Restore-Backup {
  $files = @(Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'yedekler') -Filter 'tycoon-*.sql.gz' `
      -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 20)
  if ($files.Count -eq 0) { Fail 'yedekler klasöründe yedek yok.' }
  for ($i = 0; $i -lt $files.Count; $i++) { Write-Host "$($i + 1)) $($files[$i].Name)" }
  $number = 0
  $valid = [int]::TryParse((Read-Host 'Hangi yedek? (numara)'), [ref]$number)
  if (-not $valid -or $number -lt 1 -or $number -gt $files.Count) { Fail 'Geçersiz numara. Bir şey değişmedi.' }
  $file = $files[$number - 1].Name
  Write-Host 'Bu yedekten SONRA oynanan her şey silinir.' -ForegroundColor Yellow
  if ((Read-Host 'Devam etmek için EVET yaz') -cne 'EVET') { Fail 'Vazgeçildi. Bir şey değişmedi.' }
  # A fresh backup first, so that a wrong choice can be undone.
  docker compose exec -T backup sh /backup.sh
  if ($LASTEXITCODE -ne 0) { Fail 'Önce şimdiki durum yedeklenemedi, bu yüzden geri dönülmedi.' }
  docker compose stop server panel
  # One transaction: either the whole backup is loaded or nothing changes.
  docker compose exec -T -e "FILE=/backups/$file" backup sh -c 'gzip -t "$FILE" && gunzip -c "$FILE" | psql -q -1 -v ON_ERROR_STOP=1 "$DATABASE_URL" >/dev/null'
  $restored = $LASTEXITCODE -eq 0
  docker compose exec -T redis redis-cli FLUSHALL | Out-Null
  docker compose up -d --wait
  if (-not $restored) { Fail 'Yedek yüklenemedi, eski veriler duruyor.' }
  Write-Host "Geri yüklendi: $file" -ForegroundColor Green
}

Test-Docker
if ($Komut -ne 'kur') { Assert-Installed }
switch ($Komut) {
  'kur' { Install-Server }
  'adres' { Show-Address }
  'durdur' {
    docker compose --profile gecici --profile sabit stop
    Write-Host 'Sunucu durdu. Oyuncuların verileri duruyor. Açmak için 4-BASLAT.bat.'
  }
  'baslat' { Start-Stack @() }
  'yedekle' {
    docker compose exec -T backup sh /backup.sh
    if ($LASTEXITCODE -ne 0) { Fail 'Yedek alınamadı.' }
  }
  'geri' { Restore-Backup }
  'panel' { Show-Panel }
  'durum' {
    docker compose ps -a
    docker compose logs --tail 40 server web panel backup guncelleme
    docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}'
  }
}
