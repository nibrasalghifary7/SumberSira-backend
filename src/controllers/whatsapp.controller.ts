// Bot WhatsApp: info untuk aplikasi dan webhook dari Meta (WhatsApp Cloud API).
import { Router } from "express";
import crypto from "node:crypto";
import { db } from "../config/database.js";
import { config } from "../config/index.js";
import { logger } from "../logger.js";
import { ambilPesan, buatBot } from "../services/whatsapp/bot.js";
import { botAktif, kirimGambar, kirimTeks, tandaiDibaca } from "../services/whatsapp/cloud-api.js";
import { buatStrukPng } from "../services/whatsapp/struk.js";
import { publicLimiter } from "../utils/limiters.js";

export const whatsappRouter = Router();
export const whatsappWebhookRouter = Router();

const bot = buatBot({
  cariTiket: (kode) => db.ticket.findUnique({ where: { code: kode } }),
  cariBooking: (kode) => db.booking.findUnique({ where: { code: kode }, include: { lines: true } }),
  buatPng: buatStrukPng,
  kirimTeks,
  kirimGambar,
});

function samaPersis(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Header X-Hub-Signature-256 berisi "sha256=" + HMAC-SHA256 body mentah dengan App Secret.
export function tandaTanganSah(body: Buffer | undefined, header: string | undefined, rahasia: string): boolean {
  if (!body || !header || !rahasia) return false;
  const harapan = `sha256=${crypto.createHmac("sha256", rahasia).update(body).digest("hex")}`;
  return samaPersis(header, harapan);
}

// GET /whatsapp/info: aplikasi memakai ini untuk memilih tombol "Kirim ke WhatsApp" (bot) atau menu bagikan biasa.
whatsappRouter.get("/info", publicLimiter, (_req, res) => {
  const nomor = config.WHATSAPP_DISPLAY_NUMBER;
  const aktif = botAktif() && nomor.length >= 8;
  res.json({ enabled: aktif, number: aktif ? nomor : null });
});

// GET /webhooks/whatsapp: verifikasi alamat webhook oleh Meta (sekali saat didaftarkan).
whatsappWebhookRouter.get("/", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const tantangan = req.query["hub.challenge"];
  if (
    mode === "subscribe" &&
    typeof token === "string" &&
    typeof tantangan === "string" &&
    /^[\w-]{1,128}$/.test(tantangan) &&
    config.WHATSAPP_VERIFY_TOKEN &&
    samaPersis(token, config.WHATSAPP_VERIFY_TOKEN)
  ) {
    return res.type("text/plain").send(tantangan);
  }
  return res.sendStatus(403);
});

// POST /webhooks/whatsapp: pesan masuk. Langsung dibalas 200 supaya Meta tidak mengirim ulang,
// lalu tiap pesan diproses di belakang (membuat gambar dan mengunggahnya butuh beberapa detik).
whatsappWebhookRouter.post("/", (req, res) => {
  if (!botAktif()) return res.sendStatus(404);
  const rahasia = config.WHATSAPP_APP_SECRET;
  if (rahasia) {
    if (!tandaTanganSah(req.rawBody, req.get("x-hub-signature-256"), rahasia)) return res.sendStatus(403);
  } else if (config.NODE_ENV === "production") {
    req.log.warn("WHATSAPP_APP_SECRET kosong, webhook WhatsApp ditolak");
    return res.sendStatus(403);
  }

  res.sendStatus(200);
  for (const pesan of ambilPesan(req.body)) {
    tandaiDibaca(pesan.id).catch(() => {});
    bot
      .proses(pesan)
      .then((hasil) => logger.info({ hasil, idPesan: pesan.id }, "bot WhatsApp"))
      .catch((err) => logger.error({ err, idPesan: pesan.id }, "bot WhatsApp gagal membalas"));
  }
});
