// Bot WhatsApp Sumber Sira: pengunjung mengirim "TIKET TK-1249" (tombol di aplikasi mengisinya otomatis),
// bot membalas gambar e-tiket atau invoice yang dibuat server dari data database.
//
// Aturan keamanan:
// - Struk hanya dikirim bila nomor pengirim SAMA dengan nomor WhatsApp yang dipakai saat memesan.
//   Kode yang tidak ada dan kode milik nomor lain dibalas dengan pesan yang sama, jadi tidak membocorkan apa pun.
// - QRIS yang belum lunas tidak mendapat struk. Tiket tunai yang belum dibayar tetap dikirim dengan judul
//   "Bayar Tunai di Loket", sama seperti di aplikasi.
// - Satu nomor paling banyak 10 permintaan struk per 10 menit, dan pesan bantuan paling sering sekali per 10 menit.
import { normalizeWa } from "../../utils/phone.js";
import { rupiah, strukBooking, strukTiket, type BookingStruk, type TiketStruk } from "./isi-struk.js";
import type { StrukData } from "./struk.js";

export interface PesanMasuk {
  id: string;
  dari: string; // wa_id pengirim, mis. "6281234567890"
  teks: string;
  waktu?: number; // detik epoch dari Meta
}

export interface AlatBot {
  cariTiket(kode: string): Promise<TiketStruk | null>;
  cariBooking(kode: string): Promise<BookingStruk | null>;
  buatPng(d: StrukData): Promise<Buffer>;
  kirimTeks(ke: string, teks: string): Promise<unknown>;
  kirimGambar(ke: string, png: Buffer, namaFile: string, keterangan: string): Promise<unknown>;
  sekarang?: () => Date;
}

export type HasilBot =
  | "duplikat"
  | "kedaluwarsa"
  | "dibatasi"
  | "bantuan"
  | "bantuan-ditahan"
  | "tidak-ditemukan"
  | "belum-lunas"
  | "tidak-berlaku"
  | "terkirim";

const MENIT = 60_000;
const JEDA_BANTUAN = 10 * MENIT;
const JENDELA_BATAS = 10 * MENIT;
const BATAS_PERMINTAAN = 10;
// Balasan biasa hanya boleh dalam 24 jam sejak pesan pengunjung. Pesan yang lebih tua (mis. dikirim ulang
// Meta setelah server mati lama) dilewati supaya tidak memicu galat.
const UMUR_MAKS_PESAN = 23 * 60 * MENIT;

export const PESAN_BANTUAN =
  "Halo, ini layanan otomatis Sumber Sira.\n\n" +
  "Untuk menerima e-tiket atau invoice dalam bentuk gambar, kirim kodenya, misalnya:\n" +
  "TIKET TK-1249\n" +
  "INVOICE SS-20261209-001\n\n" +
  "Kodenya ada di aplikasi Sumber Sira, di halaman e-tiket atau invoice. " +
  'Tombol "Kirim ke WhatsApp" di sana sudah mengisi pesannya, tinggal tekan kirim.';

// Menerima "TK-1249", "tk 1249", "TK1249", "SS-20261209-001", dan variasi spasi atau huruf kecilnya.
export function cariKode(teks: string): { jenis: "tiket" | "booking"; kode: string } | null {
  const t = teks.toUpperCase();
  const ss = t.match(/\bSS[-\s]?(\d{8})[-\s]?(\d{3,4})\b/);
  if (ss) return { jenis: "booking", kode: `SS-${ss[1]}-${ss[2]}` };
  const tk = t.match(/\bTK[-\s]?(\d{3,7})\b/);
  if (tk) return { jenis: "tiket", kode: `TK-${tk[1]}` };
  return null;
}

// Mengambil pesan masuk dari body webhook Meta. Status pengiriman (sent, delivered, read) diabaikan.
export function ambilPesan(body: unknown): PesanMasuk[] {
  const hasil: PesanMasuk[] = [];
  const entri = (body as { entry?: unknown })?.entry;
  if (!Array.isArray(entri)) return hasil;
  for (const e of entri) {
    const perubahan = (e as { changes?: unknown })?.changes;
    if (!Array.isArray(perubahan)) continue;
    for (const c of perubahan) {
      if ((c as { field?: unknown })?.field !== "messages") continue;
      const pesan = (c as { value?: { messages?: unknown } })?.value?.messages;
      if (!Array.isArray(pesan)) continue;
      for (const m of pesan) {
        if (typeof m?.id !== "string" || typeof m?.from !== "string") continue;
        const teks = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? "";
        hasil.push({
          id: m.id,
          dari: m.from,
          teks: typeof teks === "string" ? teks : "",
          waktu: Number(m.timestamp) || undefined,
        });
      }
    }
  }
  return hasil;
}

function alasanTidakBerlaku(status: TiketStruk["paymentStatus"]) {
  return status === "expired" ? "kedaluwarsa" : status === "cancelled" ? "dibatalkan" : "gagal";
}

export function buatBot(alat: AlatBot) {
  const sekarang = () => (alat.sekarang ? alat.sekarang() : new Date()).getTime();
  const sudahDiproses = new Set<string>();
  const bantuanTerakhir = new Map<string, number>();
  const riwayatPermintaan = new Map<string, number[]>();

  // Mencegah balasan ganda bila Meta mengirim ulang pesan yang sama. Cukup 1.000 id terakhir.
  function tandai(id: string): boolean {
    if (sudahDiproses.has(id)) return false;
    sudahDiproses.add(id);
    if (sudahDiproses.size > 1000) sudahDiproses.delete(sudahDiproses.values().next().value as string);
    return true;
  }

  function bolehMinta(dari: string, kini: number): boolean {
    const daftar = (riwayatPermintaan.get(dari) ?? []).filter((t) => kini - t < JENDELA_BATAS);
    if (daftar.length >= BATAS_PERMINTAAN) {
      riwayatPermintaan.set(dari, daftar);
      return false;
    }
    daftar.push(kini);
    riwayatPermintaan.set(dari, daftar);
    if (riwayatPermintaan.size > 5000) riwayatPermintaan.delete(riwayatPermintaan.keys().next().value as string);
    return true;
  }

  async function proses(p: PesanMasuk): Promise<HasilBot> {
    if (!tandai(p.id)) return "duplikat";
    const kini = sekarang();
    if (p.waktu && kini - p.waktu * 1000 > UMUR_MAKS_PESAN) return "kedaluwarsa";

    const ditemukan = cariKode(p.teks);
    if (!ditemukan) {
      const terakhir = bantuanTerakhir.get(p.dari) ?? 0;
      if (kini - terakhir < JEDA_BANTUAN) return "bantuan-ditahan";
      bantuanTerakhir.set(p.dari, kini);
      if (bantuanTerakhir.size > 5000) bantuanTerakhir.delete(bantuanTerakhir.keys().next().value as string);
      await alat.kirimTeks(p.dari, PESAN_BANTUAN);
      return "bantuan";
    }
    if (!bolehMinta(p.dari, kini)) return "dibatasi";

    const { jenis, kode } = ditemukan;
    const nomor = normalizeWa(p.dari);
    const data = jenis === "tiket" ? await alat.cariTiket(kode) : await alat.cariBooking(kode);
    if (!data || !nomor || data.whatsapp !== nomor) {
      await alat.kirimTeks(
        p.dari,
        `Kode ${kode} tidak ditemukan untuk nomor ini. Pastikan pesan dikirim dari nomor WhatsApp ` +
          "yang dipakai saat memesan, lalu coba lagi."
      );
      return "tidak-ditemukan";
    }

    const namaDok = jenis === "tiket" ? "e-tiket" : "invoice";
    const tunaiBelumBayar =
      jenis === "tiket" && (data as TiketStruk).paymentMethod === "cash" && data.paymentStatus === "pending";
    if (data.paymentStatus === "pending" && !tunaiBelumBayar) {
      await alat.kirimTeks(
        p.dari,
        `Pembayaran ${kode} belum lunas. Selesaikan pembayaran QRIS di aplikasi Sumber Sira, ` +
          `lalu kirim kode ini lagi untuk menerima ${namaDok}.`
      );
      return "belum-lunas";
    }
    if (data.paymentStatus !== "paid" && !tunaiBelumBayar) {
      await alat.kirimTeks(
        p.dari,
        `Pesanan ${kode} sudah tidak berlaku karena pembayarannya ${alasanTidakBerlaku(data.paymentStatus)}. ` +
          "Silakan pesan ulang di aplikasi Sumber Sira."
      );
      return "tidak-berlaku";
    }

    const waktuBuat = new Date(kini);
    const struk =
      jenis === "tiket" ? strukTiket(data as TiketStruk, waktuBuat) : strukBooking(data as BookingStruk, waktuBuat);
    const png = await alat.buatPng(struk);
    const [namaFile, keterangan] =
      jenis === "tiket"
        ? [
            `E-Tiket-Sumber-Sira-${kode}.png`,
            `E-Tiket Sumber Sira ${kode}. Tunjukkan QR di gambar ini ke petugas di pintu masuk.`,
          ]
        : [
            `Invoice-Sumber-Sira-${kode}.png`,
            `Invoice Sumber Sira ${kode}, total ${rupiah(data.amount)}. Tunjukkan QR di gambar ini di pintu masuk.`,
          ];
    await alat.kirimGambar(p.dari, png, namaFile, keterangan);
    return "terkirim";
  }

  return { proses };
}
