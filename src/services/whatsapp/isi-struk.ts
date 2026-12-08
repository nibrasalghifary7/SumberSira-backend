// Menyusun isi struk (StrukData) dari data tiket dan booking di database.
// Label dan urutannya sama dengan struk di aplikasi (eticket_screen.dart dan invoice_screen.dart).
import { getSlotLabel } from "../../models/booking.model.js";
import type { StrukData } from "./struk.js";

export interface TiketStruk {
  code: string;
  name: string;
  whatsapp: string;
  adults: number;
  kids: number;
  parking: "none" | "motor" | "mobil" | "bus";
  arrival: string;
  visitDate: string;
  amount: number;
  paymentMethod: "qris" | "cash";
  paymentStatus: "pending" | "paid" | "failed" | "expired" | "cancelled";
  status: "waiting" | "inside" | "out";
  checkInAt: Date | null;
  createdAt: Date;
}

export interface BookingStruk {
  code: string;
  name: string;
  whatsapp: string;
  slot: string;
  visitDate: string;
  amount: number;
  paymentStatus: TiketStruk["paymentStatus"];
  createdAt: Date;
  lines: { name: string; qty: number; unitPrice: number }[];
}

const ZONA = "Asia/Jakarta";
const PARKIR = { none: "Tidak", motor: "Motor", mobil: "Mobil", bus: "Bus" } as const;

export const rupiah = (n: number) => `Rp${n.toLocaleString("id-ID")}`;

// Tanggal kunjungan disimpan sebagai "YYYY-MM-DD"; dibaca pada siang WIB supaya tidak bergeser hari.
export function tanggalPanjang(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00+07:00`);
  if (Number.isNaN(d.getTime())) return ymd;
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: ZONA,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(d);
}

// "09.30"
export function jamWib(d: Date): string {
  return new Intl.DateTimeFormat("id-ID", { timeZone: ZONA, hour: "2-digit", minute: "2-digit", hour12: false })
    .format(d)
    .replace(":", ".");
}

// "9 Des 2026, 10.15"
export function waktuDibuat(d: Date): string {
  const tgl = new Intl.DateTimeFormat("id-ID", { timeZone: ZONA, day: "numeric", month: "short", year: "numeric" })
    .format(d)
    .replace(/\./g, "");
  return `${tgl}, ${jamWib(d)}`;
}

// "081266767912" menjadi "0812****7912", sama dengan samarkanNomor() di aplikasi.
export function samarkanNomor(n: string): string {
  if (n.length < 8) return n;
  return `${n.slice(0, 4)}${"*".repeat(n.length - 8)}${n.slice(-4)}`;
}

function labelPembayaranTiket(t: TiketStruk): string {
  if (t.paymentMethod === "cash") return t.paymentStatus === "paid" ? "Tunai, lunas" : "Tunai di loket";
  switch (t.paymentStatus) {
    case "paid":
      return "QRIS, lunas";
    case "expired":
      return "QRIS · Kedaluwarsa";
    case "failed":
    case "cancelled":
      return "QRIS · Gagal";
    default:
      return "QRIS · Menunggu pembayaran";
  }
}

export function strukTiket(t: TiketStruk, sekarang = new Date()): StrukData {
  const lunas = t.paymentStatus === "paid";
  const catatanQr =
    t.status === "inside"
      ? `Sudah masuk${t.checkInAt ? ` pukul ${jamWib(t.checkInAt)}` : ""}. Selamat bermain air!`
      : t.status === "out"
        ? "Tiket sudah dipakai. Terima kasih sudah berkunjung!"
        : "Tunjukkan QR ini ke petugas di pintu masuk.";
  return {
    jenis: "E-Tiket Masuk",
    judul: lunas ? "Pembayaran Berhasil" : "Bayar Tunai di Loket",
    lunas,
    kode: t.code,
    nominal: rupiah(t.amount),
    baris: [
      ["Nama", t.name],
      ["Pengunjung", `${t.adults} orang${t.kids > 0 ? ` + ${t.kids} balita` : ""}`],
      ["Parkir", PARKIR[t.parking] ?? t.parking],
      ["Jam datang", t.arrival || "-"],
      ["Berlaku", tanggalPanjang(t.visitDate)],
      ["Dibeli", `Pukul ${jamWib(t.createdAt)}`],
      ["WhatsApp", samarkanNomor(t.whatsapp)],
      ["Pembayaran", labelPembayaranTiket(t)],
    ],
    qr: t.code,
    catatanQr,
    dibuat: waktuDibuat(sekarang),
  };
}

export function strukBooking(b: BookingStruk, sekarang = new Date()): StrukData {
  return {
    jenis: "Invoice Sewa",
    judul: "Pembayaran Berhasil",
    lunas: true,
    kode: b.code,
    nominal: rupiah(b.amount),
    baris: [
      ["Nama Pemesan", b.name],
      ["Waktu Kunjungan", getSlotLabel(b.slot)],
      ["Dibayar", `${tanggalPanjang(b.visitDate)}, ${jamWib(b.createdAt)}`],
      ["WhatsApp", samarkanNomor(b.whatsapp)],
      ["Pembayaran", "QRIS, lunas"],
    ],
    rincian: b.lines.map((l) => [`${l.qty}x ${l.name}`, rupiah(l.qty * l.unitPrice)]),
    qr: b.code,
    catatanQr: "Tunjukkan QR ini di pintu masuk.",
    dibuat: waktuDibuat(sekarang),
  };
}
