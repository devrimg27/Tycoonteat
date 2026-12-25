# Oyunu kendi bilgisayarında yayınlama (Windows 11)

Bu paket oyunun sunucusunu, veritabanını, web sürümünü ve günlük yedeği bilgisayarında çalıştırır.
Oyuncular Cloudflare tüneli üzerinden güvenli adresle (https) bağlanır. Modemde port açılmaz ve ev
IP adresin görünmez.

## 1. Docker Desktop'ı kur (bir kez)

1. <https://www.docker.com/products/docker-desktop/> adresinden **Windows – AMD64** sürümünü indir.
2. Kurarken **Use WSL 2** seçeneğini işaretli bırak. Bitince bilgisayarı yeniden başlat.
3. Docker Desktop'ı aç, sözleşmeyi onayla. Hesap açman gerekmez. Sol altta **Engine running**
   yazmasını bekle.
4. Ayarlar (dişli) → **General** → **Start Docker Desktop when you sign in** seçeneğini aç.

- "WSL" hatası çıkarsa: Başlat'a sağ tıkla → **Terminal (Yönetici)** → `wsl --update` yaz.
- "Virtualization" hatası çıkarsa: BIOS'ta **Intel Virtualization Technology (VT-x)** açılmalı.

## 2. Oyunu kur

1. `EnZenginler-Sunucu.zip` dosyasını kalıcı bir yere çıkar, örnek: `C:\EnZenginler-Sunucu`.
2. İçindeki `sunucu` klasörünü aç ve **1-KUR.bat** dosyasına çift tıkla. Windows uyarı verirse
   **Ek bilgi → Yine de çalıştır**.
3. Yedek klasörünü sorar. İkinci diskini yaz, örnek: `D:\EnZenginlerYedek`.
4. Adres türünü sorar. İlk deneme için **1** yaz.
5. Yeşil yazıyla çıkan adresi telefonunda ya da arkadaşının telefonunda aç. Oyun başlar.

## 3. Her zaman açık kalsın

- Ayarlar → Sistem → Güç: **Prize takılıyken** uyku = **Hiçbir zaman**.
- Denetim Masası → Güç Seçenekleri → **Kapağın kapatılması**: prize takılıyken = **Hiçbir şey yapma**.
- Windows Update → Gelişmiş: **etkin saatleri** oyuncuların en yoğun olduğu saatlere ayarla.
- Bilgisayar yeniden başlayınca **oturum açman gerekir**; Docker ondan sonra başlar, oyun da kendiliğinden
  açılır.
- Üreticinin programında varsa pil şarj sınırını %80 yap; mümkünse kabloyla internete bağla.

## 4. Sabit adres (alan adı)

Geçici adres her açılışta değişir. Adres değişince **misafir oyuncular eski oyunlarına ulaşamaz**,
çünkü girişleri tarayıcıda o adrese kayıtlıdır; e-posta bağlayanlar yeniden giriş yapabilir. Gerçek
oyunculara açmadan önce sabit adrese geç:

1. Ücretsiz bir Cloudflare hesabı aç ve bir alan adı al ya da elindekini Cloudflare'e ekle.
2. Cloudflare panelinde **Tunnels** bölümünden yeni bir **Cloudflared** tüneli oluştur.
3. Kurulum ekranında verilen komuttaki `eyJ…` ile başlayan uzun anahtarı kopyala. **Bu anahtar
   gizlidir, kimseye (Claude'a da) gönderme.**
4. Tünele bir adres (public hostname) ekle: örnek `oyun.alanadin.com`, tür **HTTP**, hedef
   **web:8080**.
5. **1-KUR.bat** dosyasını yeniden çalıştır, **2** seç, adresi ve anahtarı gir.

Telefon uygulaması (APK) da bu sabit adrese bağlanır. Kurulum sonunda (ya da `2-ADRES.bat` ile) iki
satır çıkar: **Adres** ve **Güncelleme kodu**. İkisini Claude'a gönder; gizli değildirler. Uygulama
bu ikisiyle hazırlanır.

## 5. Günlük kullanım

| Dosya                 | Ne yapar                                                    |
| --------------------- | ----------------------------------------------------------- |
| `1-KUR.bat`           | Kurar; yeni sürüme geçerken ya da adres değiştirirken de bu |
| `2-ADRES.bat`         | Şu anki adresi gösterir                                     |
| `3-DURDUR.bat`        | Sunucuyu kapatır, veriler kalır                             |
| `4-BASLAT.bat`        | Yeniden açar                                                |
| `5-SIMDI-YEDEKLE.bat` | Hemen yedek alır (zaten her açılışta ve her gün alınır)     |
| `6-YEDEKTEN-DON.bat`  | Seçtiğin yedeğe döner; önce şimdiki durumu da yedekler      |
| `7-DURUM.bat`         | Çalışan parçaları ve son kayıtları gösterir                 |
| `8-PANEL.bat`         | Yönetim panelini açar ve şifresini gösterir                 |

**Yeni sürüm gelince:** `5-SIMDI-YEDEKLE.bat` çalıştır, yeni zip'i **aynı klasörün üstüne** çıkar,
`1-KUR.bat` çalıştır. Oyuncuların verileri durur.

**Telefondaki oyuncular da kendiliğinden güncellenir**, Play Store'a yeni sürüm yüklemen gerekmez:

- Uygulama açılınca yeni sürümü arka planda indirir ve bir sonraki açılışta onunla başlar.
- Eski sürüm yeni sunucuyla çalışamıyorsa önce güncellenir, sonra oyun açılır.
- Yeni sürüm bir telefonda açılmazsa telefon kendiliğinden eski sürüme döner.
- Yalnızca uygulamanın telefon tarafı değişirse (örnek: yeni bir ödeme eklentisi) mağazaya yeni sürüm
  gerekir. O zaman Claude sana söyler, oyuncu da "Güncelleme gerekli" ekranını görür.

## 6. Yönetim paneli

**8-PANEL.bat** paneli tarayıcıda açar ve şifreyi kopyalar. Panel yalnızca bu bilgisayarda açılır;
internetten görünmez.

- **Genel durum:** kaç kişi oynuyor, sunucu ve son yedek yolunda mı.
- **Oyuncular:** isim ya da e-postayla ara; altın ya da oyun parası ver, hesabı kapat ya da aç,
  şirket adını değiştir, listelerden gizle. Her işlem için sebep yazılır.
- **Duyuru, bakım, hediye:** haber bandından duyuru, oyunu bakıma alma, giren herkese hediye.
- **Satışlar** ve **İşlem kaydı:** kayıt silinemez.

**Sunucuyu kapatmadan önce:** duyuru yap, vakti gelince bakıma al, sonra `3-DURDUR.bat`. Açınca
bakımdan çıkarmayı unutma.

## 7. Dikkat

- `sunucu\.env` dosyasında şifreler var: silme, paylaşma. Bir kopyasını güvenli bir yerde sakla.
- Aynı dosyada güncellemeleri imzalayan gizli anahtar da var (`UPDATE_PRIVATE_KEY`). Kaybolursa
  telefonlardaki oyun kendini güncelleyemez, mağazaya yeni sürüm yüklemek gerekir. Başkasının eline
  geçerse oyununa sahte güncelleme hazırlayabilir.
- Yedekler oyuncuların e-posta adreslerini içerir; kimseyle paylaşma. 14 günden eski yedekler silinir.
- İki disk de aynı bilgisayarda. Ara sıra bir yedeği USB belleğe ya da kendi bulut hesabına kopyala.
- Docker Desktop'ta **Clean / Purge data** ya da **volumes** silme seçeneklerini kullanma: oyun
  verileri oradadır.
