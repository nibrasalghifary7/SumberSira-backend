# Panduan Menyalakan Bot WhatsApp (E-Tiket dan Invoice sebagai Gambar)

Dokumen ini untuk **manusia**. Isinya langkah menyalakan bot WhatsApp resmi (WhatsApp Cloud API dari Meta)
di server Railway, mulai dari membuat aplikasi Meta sampai uji coba.

Cara kerjanya:

1. Di aplikasi, pengunjung menekan **Kirim ke WhatsApp** di halaman e-tiket atau invoice.
2. WhatsApp terbuka ke nomor bot dengan pesan `TIKET TK-1249` yang sudah terisi. Pengunjung menekan kirim.
3. Meta meneruskan pesan itu ke `POST /webhooks/whatsapp`. Server mencocokkan nomor pengirim dengan nomor
   pemesan, membuat gambar struk dari data database, lalu membalas gambar itu ke chat pengunjung.

Biaya: bot hanya **membalas** pesan pengunjung di dalam jendela layanan 24 jam dan tidak pernah memakai template.
Menurut halaman harga Meta, balasan non-template di jendela layanan tidak ditagih. Tidak perlu memasang
metode pembayaran untuk nomor uji. Cek lagi <https://developers.facebook.com/docs/whatsapp/pricing> sebelum
memakai nomor sungguhan.

Selama variabel di bawah kosong, bot mati dan aplikasi memakai menu bagikan biasa (gambar dibuat di HP).

---

## 1. Buat aplikasi Meta dan nomor uji

1. Masuk ke <https://developers.facebook.com/apps> dengan akun Facebook, klik **Create App**.
2. Pilih use case **Connect with customers through WhatsApp**, lalu ikuti langkahnya sampai aplikasi jadi
   (buat atau pilih business portfolio bila diminta).
3. Buka **WhatsApp > API Setup**. Meta sudah menyiapkan **nomor uji** di bagian **From**.
   Catat dua hal:
   - **Phone number ID** (angka panjang di bawah nomor uji)
   - **nomor uji** itu sendiri, mis. `+1 555 123 4567`
4. Di bagian **To**, klik **Manage phone number list**, tambahkan nomor WhatsApp kamu sendiri, lalu masukkan kode
   verifikasi yang dikirim ke WhatsApp. Nomor uji **hanya bisa membalas nomor yang ada di daftar ini** (maksimal 5).
   Untuk demo ke orang lain, tambahkan nomor mereka juga.

## 2. Ambil token akses dan App Secret

Token sementara di halaman API Setup hanya berlaku sekitar 24 jam. Untuk demo yang tidak putus, buat token tetap:

1. Buka <https://business.facebook.com/settings>, pilih business portfolio yang sama.
2. **Users > System users > Add**, beri nama (mis. `sumbersira-bot`), peran **Admin**.
3. Pilih system user itu > **Assign assets**: centang aplikasi tadi (Full control) dan akun WhatsApp (Full control).
4. Klik **Generate token**, pilih aplikasi tadi, masa berlaku **Never**, centang izin
   `whatsapp_business_messaging` dan `whatsapp_business_management`. **Salin tokennya sekarang**, nilainya hanya
   tampil sekali.
5. Kembali ke aplikasi di developers.facebook.com > **App settings > Basic** > **App secret** > Show, salin.

Token dan App Secret adalah rahasia. Jangan ditaruh di README, chat, atau commit. Bila bocor, cabut tokennya di
halaman system user dan reset App Secret.

## 3. Isi variabel di Railway

Railway > project SumberSira-BlackBox > environment staging > service `sumbersira-api` > **Variables**:

| Variabel | Isi |
|---|---|
| `WHATSAPP_TOKEN` | token dari langkah 2 |
| `WHATSAPP_PHONE_NUMBER_ID` | Phone number ID dari langkah 1 |
| `WHATSAPP_DISPLAY_NUMBER` | nomor uji, angka saja, mis. `15551234567` |
| `WHATSAPP_VERIFY_TOKEN` | teks bebas buatanmu, mis. `sira-webhook-7f3k` (dipakai lagi di langkah 4) |
| `WHATSAPP_APP_SECRET` | App Secret dari langkah 2 |

Tempel tanpa spasi atau tanda kutip, tekan **Deploy**, tunggu status **Active**.
Cek <https://sumbersira-api-staging.up.railway.app/whatsapp/info>, harus muncul `"enabled":true`.

## 4. Daftarkan webhook

1. developers.facebook.com > aplikasi tadi > **WhatsApp > Configuration**.
2. **Callback URL**: `https://sumbersira-api-staging.up.railway.app/webhooks/whatsapp`
3. **Verify token**: sama persis dengan `WHATSAPP_VERIFY_TOKEN`.
4. Klik **Verify and save**. Bila gagal, pastikan deploy Railway sudah Active dan token sama.
5. Di **Webhook fields**, klik **Manage**, lalu **Subscribe** baris **messages**. Langkah ini sering terlewat.

## 5. Uji coba

1. Di aplikasi Sumber Sira, beli tiket memakai **nomor WhatsApp yang sudah didaftarkan** di langkah 1.4,
   lalu selesaikan pembayarannya (atau pilih tunai).
2. Buka e-tiket, tekan **Kirim ke WhatsApp**, lalu tekan kirim di WhatsApp.
3. Dalam beberapa detik bot membalas gambar e-tiket. Kirim `halo` untuk melihat pesan petunjuk.

## Bila bot tidak membalas

- Lihat log Railway, cari `bot WhatsApp`.
  - `bot WhatsApp gagal membalas` dengan kode `131030`: nomor penerima belum ada di daftar **To** (langkah 1.4).
  - `bot WhatsApp gagal membalas` dengan `WhatsApp API 401`: token kedaluwarsa atau salah, buat ulang di langkah 2.
  - `hasil: "tidak-ditemukan"`: nomor pengirim berbeda dengan nomor saat memesan.
- Tidak ada log sama sekali: baris **messages** belum di-subscribe, atau Callback URL salah.
- Log `403` pada `POST /webhooks/whatsapp`: `WHATSAPP_APP_SECRET` salah.
