import "dotenv/config";
import { z } from "zod";

/**
 * ADMIN_ORIGIN / EXTRA_ORIGINS boleh berisi satu atau beberapa origin
 * dipisah koma. Hasil: daftar origin tanpa garis miring di akhir, tanpa
 * entri kosong, dan tanpa duplikat (perbandingan case-insensitive).
 */
function parseOrigins(raw: string): string[] {
  const seen = new Set<string>();
  const origins: string[] = [];

  for (const part of raw.split(",")) {
    const origin = part.trim().replace(/\/+$/, "");
    if (!origin) continue;

    const key = origin.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    origins.push(origin);
  }

  return origins;
}

/**
 * Normalisasi PUBLIC_BASE_URL: buang spasi tepi dan garis miring di akhir.
 * Contoh: "https://api.contoh.com/" -> "https://api.contoh.com"
 */
function normalizePublicBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL wajib diisi"),
  PORT: z.coerce.number().default(4000),
  ADMIN_ORIGIN: z
    .string()
    .default("http://localhost:3000")
    .transform(parseOrigins),
  // Alamat tambahan yang boleh memanggil API (dipisah koma), mis. web Flutter yang dideploy.
  EXTRA_ORIGINS: z.string().default("").transform(parseOrigins),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  TRUST_PROXY: z.coerce.number().default(0),
  // Tingkat detail log terstruktur. "silent" dipakai saat test.
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  // Izinkan tombol "Saya Sudah Bayar" (simulate-pay) di produksi. Hanya untuk demo/tugas;
  // biarkan false bila pembayaran sungguhan (Midtrans) dipakai.
  ALLOW_SIMULATE_PAY: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  // Dipakai untuk dua hal: (1) membentuk URL foto galeri/AI Photo oleh
  // storage lokal (src/services/storage/index.ts), dan (2) header
  // X-Override-Notification/URL webhook Midtrans (src/services/payments/index.ts).
  // Nilainya selalu sudah dinormalisasi (tanpa garis miring di akhir).
  PUBLIC_BASE_URL: z.string().default("").transform(normalizePublicBaseUrl),
  PAYMENT_MODE: z.enum(["simulation", "midtrans"]).default("simulation"),
  MIDTRANS_ENV: z.enum(["sandbox", "production"]).default("sandbox"),
  MIDTRANS_SERVER_KEY: z.string().default(""),
  MIDTRANS_CLIENT_KEY: z.string().default(""),
  // Signature Secret Key dari Settings > Access Keys (akun Midtrans baru memisahkannya dari Server Key).
  // Dipakai memverifikasi signature_key webhook. Kosong = pakai Server Key seperti akun lama.
  MIDTRANS_SIGNATURE_KEY: z.string().default(""),
  STORAGE_DRIVER: z.enum(["local", "vercel-blob"]).default("local"),
  BLOB_READ_WRITE_TOKEN: z.string().default(""),
  // Fitur AI (hanya dua: chatbot Tanya Sira dan perbaikan foto), memakai tier GRATIS Google Gemini lewat antarmuka
  // yang kompatibel dengan OpenAI. Tanpa kunci, keduanya tetap jalan memakai cadangan tanpa AI: chatbot menjawab dari
  // FAQ kata kunci, foto diperbaiki dengan pengolahan gambar otomatis. Jangan hubungkan akun penagihan ke kuncinya.
  AI_API_KEY: z.string().default(""),
  // Alamat API. Bawaan Gemini; penyedia gratis lain yang kompatibel (mis. Groq, OpenRouter) cukup ganti alamat, kunci, dan model.
  AI_BASE_URL: z.string().url().default("https://generativelanguage.googleapis.com/v1beta/openai"),
  // Model untuk chatbot dan untuk membaca foto (gemini-3.5-flash-lite gratis dan paling longgar kuotanya).
  CHAT_MODEL: z.string().default("gemini-3.5-flash-lite"),
  PHOTO_AI_MODEL: z.string().default("gemini-3.5-flash-lite"),
  // Opsional: tingkat berpikir model (minimal, low, medium, high). Kosong = bawaan model; kosongkan bila penyedia menolaknya.
  AI_REASONING_EFFORT: z.string().default(""),
  // Batas panggilan AI per hari (WIB) supaya kuota gratis tidak habis oleh sedikit pengguna; lewat batas, fitur beralih
  // ke cadangan tanpa AI. 0 = matikan AI.
  CHAT_AI_DAILY_LIMIT: z.coerce.number().int().min(0).default(150),
  PHOTO_AI_DAILY_LIMIT: z.coerce.number().int().min(0).default(100),
  // Bot WhatsApp (WhatsApp Cloud API resmi dari Meta). Pengunjung mengirim kode tiket ke nomor bot, bot membalas
  // gambar e-tiket/invoice. Hanya membalas di jendela 24 jam (pesan layanan, gratis); tidak pernah mengirim template
  // berbayar. Semua kosong = bot mati dan aplikasi kembali ke menu bagikan biasa.
  // Token akses dan Phone number ID dari Meta for Developers > WhatsApp > API Setup.
  WHATSAPP_TOKEN: z.string().default(""),
  WHATSAPP_PHONE_NUMBER_ID: z.string().default(""),
  // Nomor bot yang ditampilkan ke aplikasi (tombol membuka wa.me/<nomor>), mis. 15551234567 atau 6281234567890.
  WHATSAPP_DISPLAY_NUMBER: z
    .string()
    .default("")
    .transform((v) => {
      const d = v.replace(/\D/g, "");
      return d.startsWith("0") ? `62${d.slice(1)}` : d;
    }),
  // Teks bebas buatan sendiri, dicocokkan saat Meta memverifikasi alamat webhook.
  WHATSAPP_VERIFY_TOKEN: z.string().default(""),
  // App Secret (App settings > Basic) untuk memeriksa tanda tangan X-Hub-Signature-256. Wajib di produksi.
  WHATSAPP_APP_SECRET: z.string().default(""),
  WHATSAPP_API_VERSION: z.string().regex(/^v\d+\.\d+$/).default("v25.0"),
}).superRefine((data, ctx) => {
  if (data.PUBLIC_BASE_URL) {
    let valid = false;
    try {
      const parsed = new URL(data.PUBLIC_BASE_URL);
      valid = parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      valid = false;
    }

    if (!valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "PUBLIC_BASE_URL harus URL http:// atau https:// yang valid",
        path: ["PUBLIC_BASE_URL"],
      });
    }
  }

  if (
    data.NODE_ENV === "production" &&
    data.STORAGE_DRIVER === "local" &&
    !data.PUBLIC_BASE_URL
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message:
        "PUBLIC_BASE_URL wajib diisi di produksi agar URL foto dapat diakses pengunjung.",
      path: ["PUBLIC_BASE_URL"],
    });
  }

  if (data.PAYMENT_MODE === "midtrans" && !data.MIDTRANS_SERVER_KEY) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "MIDTRANS_SERVER_KEY wajib diisi bila PAYMENT_MODE=midtrans",
      path: ["MIDTRANS_SERVER_KEY"],
    });
  }
  if (data.STORAGE_DRIVER === "vercel-blob" && !data.BLOB_READ_WRITE_TOKEN) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "BLOB_READ_WRITE_TOKEN wajib diisi bila STORAGE_DRIVER=vercel-blob",
      path: ["BLOB_READ_WRITE_TOKEN"],
    });
  }
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Konfigurasi environment tidak valid:", parsed.error.format());
  process.exit(1);
}

export const config = parsed.data;
