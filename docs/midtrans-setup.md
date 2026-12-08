# Panduan Mengaktifkan Pembayaran Midtrans (QRIS) di SumberSira

Dokumen ini untuk **manusia** (bukan agen). Isinya langkah konkret mengubah backend SumberSira
dari mode `simulation` ke pembayaran QRIS sungguhan lewat Midtrans, mulai dari daftar akun
sampai produksi.

Kode yang dipakai: **Midtrans Core API `/v2/charge` dengan `payment_type: "qris"`**
(lihat `src/services/payments/index.ts`). Artinya **tidak** memakai Snap/`client_key`, tidak ada halaman
redirect Midtrans, dan aplikasi Flutter tetap menampilkan QR sendiri dari `qrString` yang dikirim backend.

---

## Jalur cepat: server Railway (staging), tanpa ngrok

Server Railway sudah punya alamat publik (`PUBLIC_BASE_URL`), jadi bagian ngrok (5 dan 7) tidak perlu.

1. Buat akun di <https://dashboard.midtrans.com/register>, pastikan environment kiri atas **Sandbox**.
2. **Settings > Access Keys > General Credentials** (sandbox). Sejak 28 Oktober 2026 Server Key
   tidak lagi tampil otomatis (lihat bagian 2):
   - klik **Generate server key**, beri nama (mis. `sumbersira-railway`), **centang izin Core API**,
     klik Generate, lalu **langsung salin**. Nilainya hanya ditampilkan sekali.
   - salin juga **Signature Secret Key** (ikon mata untuk menampilkan).
3. Railway > project SumberSira-BlackBox > environment staging > service `sumbersira-api` > **Variables**,
   isi keempatnya sekaligus:
   - `PAYMENT_MODE` = `midtrans`
   - `MIDTRANS_ENV` = `sandbox`
   - `MIDTRANS_SERVER_KEY` = Server Key hasil Generate
   - `MIDTRANS_SIGNATURE_KEY` = Signature Secret Key (wajib, dipakai memverifikasi webhook)
   Tempel tanpa spasi atau tanda kutip, lalu tekan **Deploy** dan tunggu status **Active**.
   Jangan mengganti `PAYMENT_MODE` dulu sebelum Server Key terisi, nanti pembuatan QRIS gagal.
4. Dashboard Midtrans > **Settings > Configuration** > **Payment Notification URL**
   (nama menu di dashboard baru bisa sedikit berbeda):
   `https://sumbersira-api-staging.up.railway.app/payments/midtrans/notification` > **Update**.
   (Backend juga mengirim header `X-Override-Notification`, jadi langkah ini cadangan.)
5. Beli tiket QRIS di aplikasi, salin **link gambar QR** (tombol di sheet QRIS, atau field
   `payment.qrUrl` dari `GET /tickets/<KODE>?whatsapp=<NOMOR>`), tempel di
   <https://simulator.sandbox.midtrans.com/v2/qris/index>, lalu bayar. Aplikasi berubah jadi Lunas
   dalam beberapa detik.
6. Kalau tiket gagal dibuat (`PAYMENT_PROVIDER_ERROR`), buka Railway > **Observability**, cari
   `logs{"Midtrans"}`. Baris `Midtrans charge gagal (HTTP 401, ...)` berarti kunci tidak dikenali,
   `HTTP 403` berarti izin Core API belum dicentang. Lihat bagian 9.
7. Kembali ke simulasi kapan saja: `PAYMENT_MODE` = `simulation` (dan `ALLOW_SIMULATE_PAY` = `true`
   bila tombol "Saya Sudah Bayar" ingin dipakai), lalu Deploy.

Jalur ini sudah diuji 9 Des 2026 di staging: tiket QRIS dibuat, dibayar lewat simulator v2, lunas
sekitar 1 menit kemudian, dan webhook dijawab `200` (signature cocok).

---

## 0. Ringkasan alur

```
Aplikasi Flutter            Backend SumberSira                 Midtrans
      |  POST /tickets             |                              |
      |--------------------------->|  POST /v2/charge (qris)      |
      |                            |----------------------------->|
      |                            |<----- qr_string, expiry -----|
      |<--- payment.qrString ------|                              |
      |  (tampilkan QR)            |                              |
      |                            |<---- webhook settlement -----|
      |  GET /payments/:id (poll)  |                              |
      |--------------------------->|  (verifikasi + apply status) |
      |<--- status: paid ----------|                              |
```

Dua jalur pengaman: **webhook** (Midtrans yang memanggil kita) dan **polling** (`GET /payments/:id`
memanggil `getStatus` ke Midtrans). Jadi kalau webhook telat/tidak sampai, status tetap benar
saat aplikasi melakukan polling.

---

## 1. Daftar akun Midtrans (sekali saja)

1. Buka <https://dashboard.midtrans.com> → **Sign Up**.
2. Isi email, password, lalu data bisnis (nama usaha: mis. "Sumber Sira", kategori: *Tourism / Recreation*).
3. Setelah masuk, pastikan **dropdown Environment di kiri atas menunjukkan `Sandbox`**.
   Sandbox = uang palsu, aman untuk uji coba.
4. Lengkapi **Settings → Business Profile** bila diminta. Untuk sandbox biasanya boleh data sederhana.

> Kalau akun belum lolos verifikasi bisnis, **sandbox tetap bisa dipakai**. Verifikasi baru wajib
> saat naik ke produksi (lihat bagian 8).

---

## 2. Ambil Access Keys (sandbox)

Sumber: <https://docs.midtrans.com/docs/access-keys>. Midtrans mengubah cara kerja kunci mulai
**28 Oktober 2026**, jadi panduan lama yang bilang "tinggal salin Server Key" sudah tidak berlaku.

1. Di dashboard sandbox: **Settings → Access Keys → General Credentials**. Yang tampil biasanya
   hanya **Signature Secret Key** dan **Client Key**.
2. **Server Key** harus dibuat sendiri:
   - klik **Generate server key**, beri nama bebas;
   - di bagian izin (permissions) **centang Core API**. Izin bawaannya kosong, dan tanpa Core API
     Midtrans menolak `charge` dan cek status dengan **HTTP 403**;
   - klik **Generate**, lalu **langsung salin**. Nilainya hanya ditampilkan sekali. Kalau terlewat,
     buat yang baru (maksimal 10 kunci) dan nonaktifkan yang lama.
3. **Signature Secret Key**: tampilkan dengan ikon mata, salin. Sejak 28 Oktober 2026 Midtrans
   menandatangani webhook dengan kunci ini, bukan dengan Server Key, jadi `MIDTRANS_SIGNATURE_KEY`
   wajib diisi.
4. **Client Key** tidak dipakai backend ini. Abaikan.
5. **Server Key dan Signature Secret Key = rahasia.** Hanya boleh ada di `.env` lokal dan Variables
   Railway. Jangan pernah ditaruh di aplikasi Flutter, repo, `.env.example`, screenshot, atau chat.
6. Kunci **sandbox** dan **produksi** berbeda. Kunci harus dibuat saat dropdown Environment di kiri
   atas menunjukkan **Sandbox**; kunci produksi ditolak server sandbox (HTTP 401), begitu pula sebaliknya.

Kalau kunci dicabut (revoke) di dashboard, ganti di semua tempat yang memakainya: Variables Railway
dan `.env` lokal.

---

## 3. Aktifkan channel QRIS

1. **Settings → Payment Channels** (nama menu bisa berbeda: *Payment Methods* / *Channels*).
2. Pastikan **QRIS** (dan/atau **GoPay**) berstatus aktif untuk sandbox.
   Di sandbox hampir semua channel langsung aktif.
3. Untuk **produksi**, QRIS harus diajukan aktivasi dan butuh persetujuan acquirer
   (GoPay/ShopeePay/DANA dll.). Siapkan dokumen usaha (NIB/KTP, rekening bank, foto lokasi).

---

## 4. Isi `.env`

Buka `.env` di root repo backend dan sesuaikan:

```dotenv
# --- Pembayaran ---
PAYMENT_MODE="midtrans"          # sebelumnya tidak diisi = simulation
MIDTRANS_ENV="sandbox"           # sandbox dulu, jangan langsung production
MIDTRANS_SERVER_KEY="<Server Key hasil Generate, izin Core API>"
MIDTRANS_SIGNATURE_KEY="<Signature Secret Key>"            # wajib untuk verifikasi webhook
MIDTRANS_CLIENT_KEY=""                                     # opsional, tidak dipakai kode saat ini

# --- URL publik (penting!) ---
# Dipakai untuk URL foto galeri/AI Photo DAN header X-Override-Notification ke Midtrans.
PUBLIC_BASE_URL="https://xxxx-xx-xx-xx-xx.ngrok-free.app"
```

Catatan:

- `PAYMENT_MODE=midtrans` membutuhkan `MIDTRANS_SERVER_KEY`; kalau kosong server **menolak start**
  dengan pesan jelas (sudah dijaga di `src/config/index.ts`).
- Selama `PAYMENT_MODE=simulation`, tombol **"Saya Sudah Bayar"** muncul di aplikasi.
  Setelah `midtrans`, tombol itu hilang otomatis (endpoint `simulate-pay` membalas 404).
- `PUBLIC_BASE_URL` **wajib** diisi saat uji Midtrans di lokal, karena Midtrans tidak bisa
  memanggil `localhost`. Tanpa ini, webhook tidak akan sampai (polling masih menyelamatkan status,
  tapi webhook adalah jalur utama di produksi).

---

## 5. Buka akses publik untuk webhook (ngrok)

Webhook = Midtrans mengirim `POST` ke server kita saat pembayaran selesai. Di laptop,
pakai ngrok:

```powershell
# sekali saja
winget install ngrok.ngrok      # atau unduh dari https://ngrok.com/download

# tiap kali mau tes
ngrok config add-authtoken <TOKEN_DARI_DASHBOARD_NGROK>
ngrok http 4000
```

Salin URL `https://....ngrok-free.app` (versi **https**) ke:

1. `.env` → `PUBLIC_BASE_URL="https://....ngrok-free.app"` (tanpa garis miring di akhir),
2. Dashboard Midtrans → **Settings → Configuration** → **Payment Notification URL**:
   `https://....ngrok-free.app/payments/midtrans/notification`

Lalu **restart backend** (`npm run dev`) supaya `.env` terbaca. Perhatikan: setiap kali ngrok
dinyalakan ulang, URL gratis berubah → perbarui `.env` **dan** dashboard.

> Kode juga mengirim header `X-Override-Notification` per transaksi (berisi
> `PUBLIC_BASE_URL + /payments/midtrans/notification`), jadi transaksi baru akan memakai URL itu
> walau dashboard belum diperbarui.

---

## 6. Uji di sandbox (end-to-end)

1. Nyalakan backend: `npm run dev` (port 4000).
2. Jalankan aplikasi: `flutter run` (emulator) atau `flutter run -d edge`.
3. Beli tiket **QRIS** di aplikasi → akan muncul QR asli Midtrans.
4. Buka simulator QRIS: <https://simulator.sandbox.midtrans.com/v2/qris/index>
   (akun sandbox lama, sebelum 4 Nov 2024: <https://simulator.sandbox.midtrans.com/qris/index>)
   → tempel **URL gambar QR** (`qrUrl`, dari tombol "Salin link gambar QR" di aplikasi atau dari
   `GET http://localhost:4000/payments/<id>`), bukan isi `qrString` → **Pay**.
5. Periksa hasilnya:
   - Log backend muncul `POST /payments/midtrans/notification` (webhook masuk).
   - Dashboard Midtrans → **Transactions** → status transaksi `settlement`.
   - `GET /payments/<id>` → `"status": "paid"`.
   - Aplikasi (polling tiap 3 detik) berubah jadi **Lunas** tanpa menekan tombol apa pun.

Cek cepat lewat PowerShell:

```powershell
# lihat status pembayaran
Invoke-RestMethod "http://localhost:4000/payments/<PAYMENT_ID>" | ConvertTo-Json

# webhook palsu akan ditolak 403: signature dihitung dari Signature Secret Key asli.
# gunakan simulator Midtrans agar webhook yang sah dikirim oleh Midtrans sendiri.
```

Kalau QR tidak muncul / muncul `PAYMENT_PROVIDER_ERROR`, lihat bagian 9.

---

## 7. Uji tanpa ngrok (opsional, khusus pengembangan)

Kalau hanya ingin memastikan QR keluar dan status berubah **tanpa** webhook:

- Biarkan `PUBLIC_BASE_URL` kosong dan **jangan** daftarkan notifikasi.
- Setelah membayar di simulator, tunggu aplikasi melakukan polling `GET /payments/:id`.
  Backend akan memanggil `getStatus(order_id)` ke Midtrans dan menandai lunas sendiri.
- Ini cukup untuk demo, tetapi **jangan** diandalkan di produksi: webhook tetap jalur utama.

---

## 8. Naik ke produksi

1. **Verifikasi bisnis (KYB)** di dashboard produksi: data usaha, NPWP/NIB, rekening bank atas
   nama usaha, situs/aplikasi, kebijakan privasi & refund.
2. Minta **aktivasi QRIS produksi** (Settings → Payment Channels). Butuh review acquirer, bisa
   beberapa hari kerja. Ada biaya MDR per transaksi (umumnya ~0,7% untuk QRIS; tarif final sesuai
   kontrak dengan Midtrans/acquirer).
3. Setelah disetujui, pindah dropdown Environment ke **Production**, lalu ulangi bagian 2:
   generate Server Key produksi (izin Core API) dan salin Signature Secret Key produksi.
4. Ubah `.env` server produksi:

   ```dotenv
   NODE_ENV="production"
   PAYMENT_MODE="midtrans"
   MIDTRANS_ENV="production"
   MIDTRANS_SERVER_KEY="<server key produksi>"
   MIDTRANS_SIGNATURE_KEY="<signature secret key produksi>"
   PUBLIC_BASE_URL="https://api.domainmu.com"    # HTTPS permanen, wajib
   ```

5. Daftarkan **Payment Notification URL** produksi:
   `https://api.domainmu.com/payments/midtrans/notification`
6. Uji nominal kecil dengan uang sungguhan (mis. Rp1.000), lalu refund manual dari dashboard
   bila perlu.
7. Pastikan `simulate-pay` mati di produksi (otomatis: `NODE_ENV=production` → 404).

**Jangan** memakai kunci sandbox di produksi dan sebaliknya.

---

## 9. Troubleshooting

| Gejala | Penyebab umum | Perbaikan |
| --- | --- | --- |
| `PAYMENT_PROVIDER_ERROR`, log `Midtrans charge gagal (HTTP 401, ...)` | Server Key tidak dikenali: salah salin (tertukar dengan Signature Secret Key atau Client Key), ada spasi/kutip, dibuat di environment Production, atau sudah dicabut | Generate Server Key baru di **Sandbox**, hapus isi variabel lalu tempel ulang, Deploy. Uji kuncinya dengan skrip di bawah tabel |
| `PAYMENT_PROVIDER_ERROR`, log `Midtrans charge gagal (HTTP 403, ...)` | Server Key dikenali tapi izin **Core API** tidak dicentang | Ubah izin kunci atau generate kunci baru dengan Core API |
| `PAYMENT_PROVIDER_ERROR`, status lain | Channel QRIS belum aktif, atau Midtrans sedang gangguan | Cek menu Payment Channels, coba lagi beberapa menit kemudian |
| Server gagal start: "MIDTRANS_SERVER_KEY wajib diisi..." | `PAYMENT_MODE=midtrans` tapi key kosong | Isi key sandbox |
| QR muncul tapi tidak pernah lunas | Webhook tidak sampai (localhost/URL salah) dan polling tidak jalan | Isi `PUBLIC_BASE_URL`, daftarkan notifikasi, atau tunggu polling `GET /payments/:id` |
| Webhook masuk tapi `403 FORBIDDEN` | Signature tidak cocok: akun baru menandatangani webhook dengan **Signature Secret Key**, atau server key tertukar environment | Isi `MIDTRANS_SIGNATURE_KEY`, samakan key dengan environment transaksi. Polling tetap menandai lunas walau webhook ditolak |
| Webhook `200 {ignored:true}` | `order_id` tidak ada di DB, atau `gross_amount` ≠ `payment.amount` | Pastikan transaksi dibuat lewat backend ini, jangan ubah nominal manual |
| QR kedaluwarsa (15 menit) | Batas waktu Midtrans | Buat pesanan/tiket baru |
| Foto galeri tidak tampil di HP | `PUBLIC_BASE_URL` kosong → URL `localhost` | Isi `PUBLIC_BASE_URL` (lihat tabel variabel lingkungan di README) |
| Error 500 "is not valid JSON" pada aksi tanpa body | body-parser menolak `"null"` (bug lama) | Sudah diperbaiki di klien; sisi server ditangani Task 3 |

Log server Railway: project > **Observability**, ketik `logs{"Midtrans"}` untuk error pembuatan QRIS,
atau `logs{"request completed"}` untuk melihat apakah `POST /payments/midtrans/notification` masuk.

**Uji Server Key tanpa menampilkannya.** Salin kuncinya (dari dashboard atau dari Variables Railway),
lalu jalankan di PowerShell. Yang tercetak hanya panjang, awalan 7 huruf, dan kode HTTP:

```powershell
$k = Get-Clipboard -Raw; $b = $k.Trim(); $auth = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("$($b):")); try { $r = Invoke-WebRequest -UseBasicParsing -Uri "https://api.sandbox.midtrans.com/v2/cek-kunci-sumbersira/status" -Headers @{ Authorization = "Basic $auth"; Accept = "application/json" }; $h = "HTTP $($r.StatusCode)" } catch { $h = "HTTP $([int]$_.Exception.Response.StatusCode)" }; "panjang: $($b.Length) | spasi di tepi: $($k -ne $b) | awalan: $($b.Substring(0, [Math]::Min(7, $b.Length))) | hasil: $h"
```

`HTTP 401` = kunci ditolak. `HTTP 404` atau `HTTP 200` = kunci diterima (404 wajar karena order uji
itu memang tidak ada). Untuk kunci produksi, ganti host menjadi `api.midtrans.com`.

---

## 10. Yang tidak perlu dilakukan

- **Tidak perlu** memasang SDK Midtrans di Flutter. Aplikasi hanya menampilkan `qrString`.
- **Tidak perlu** `MIDTRANS_CLIENT_KEY` untuk alur QRIS Core API ini (hanya relevan kalau nanti
  memakai Snap/redirect).
- **Tidak perlu** mengubah bentuk JSON API. Kontrak `payment` tetap sama:
  `id, method, provider, status, amount, qrString, qrUrl, expiresAt, paidAt, ...`.

---

## 11. Checklist singkat

- [ ] Akun Midtrans dibuat, environment **Sandbox** aktif
- [ ] Server Key sandbox di-generate (izin **Core API**) dan langsung disalin
- [ ] Signature Secret Key sandbox disalin
- [ ] QRIS aktif di Payment Channels
- [ ] `.env` / Variables Railway: `PAYMENT_MODE=midtrans`, `MIDTRANS_ENV=sandbox`,
      `MIDTRANS_SERVER_KEY`, `MIDTRANS_SIGNATURE_KEY`, `PUBLIC_BASE_URL=https://...`
- [ ] Backend di-restart
- [ ] Notifikasi URL didaftarkan (dashboard dan/atau `PUBLIC_BASE_URL`)
- [ ] Tiket QRIS dibayar lewat simulator → status `paid`
- [ ] Webhook terlihat di log backend
- [ ] Siap produksi: KYB, kunci produksi, HTTPS permanen, uji nominal kecil
