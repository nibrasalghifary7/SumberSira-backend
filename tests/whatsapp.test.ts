import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";

// Environment uji diset sebelum modul aplikasi dimuat. Semua nilai palsu: tes tidak menyentuh database
// maupun server Meta (body webhook yang diuji tidak berisi pesan, jadi bot tidak mengirim apa pun).
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "silent";
process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:5432/test";
process.env.PAYMENT_MODE = "simulation";
process.env.STORAGE_DRIVER = "local";
process.env.WHATSAPP_TOKEN = "token-uji-palsu";
process.env.WHATSAPP_PHONE_NUMBER_ID = "1234567890";
process.env.WHATSAPP_DISPLAY_NUMBER = "0812-0000-1111";
process.env.WHATSAPP_VERIFY_TOKEN = "verifikasi-uji";
process.env.WHATSAPP_APP_SECRET = "rahasia-uji";

import type { BookingStruk, TiketStruk } from "../src/services/whatsapp/isi-struk.js";
import type { StrukData } from "../src/services/whatsapp/struk.js";

const NOMOR = "081200001111";
const WA_ID = "6281200001111";

function tiket(ubah: Partial<TiketStruk> = {}): TiketStruk {
  return {
    code: "TK-1249",
    name: "Dean",
    whatsapp: NOMOR,
    adults: 2,
    kids: 1,
    parking: "motor",
    arrival: "08.00 - 10.00",
    visitDate: "2026-12-09",
    amount: 28000,
    paymentMethod: "qris",
    paymentStatus: "paid",
    status: "waiting",
    checkInAt: null,
    createdAt: new Date("2026-12-09T02:30:00Z"),
    ...ubah,
  };
}

function booking(ubah: Partial<BookingStruk> = {}): BookingStruk {
  return {
    code: "SS-20261209-001",
    name: "Dean",
    whatsapp: NOMOR,
    slot: "08-09",
    visitDate: "2026-12-09",
    amount: 75000,
    paymentStatus: "paid",
    createdAt: new Date("2026-12-09T02:30:00Z"),
    lines: [{ name: "Ban pelampung", qty: 2, unitPrice: 10000 }],
    ...ubah,
  };
}

async function siapkanBot(data: { tiket?: TiketStruk | null; booking?: BookingStruk | null } = {}) {
  const { buatBot } = await import("../src/services/whatsapp/bot.js");
  const terkirim: { jenis: "teks" | "gambar"; ke: string; isi: string; struk?: StrukData }[] = [];
  let strukTerakhir: StrukData | undefined;
  let jam = new Date("2026-12-09T03:00:00Z").getTime();
  const bot = buatBot({
    cariTiket: async (kode) => (data.tiket && data.tiket.code === kode ? data.tiket : null),
    cariBooking: async (kode) => (data.booking && data.booking.code === kode ? data.booking : null),
    buatPng: async (d) => {
      strukTerakhir = d;
      return Buffer.from("png-palsu");
    },
    kirimTeks: async (ke, isi) => terkirim.push({ jenis: "teks", ke, isi }),
    kirimGambar: async (ke, _png, _nama, isi) => terkirim.push({ jenis: "gambar", ke, isi, struk: strukTerakhir }),
    sekarang: () => new Date(jam),
  });
  let n = 0;
  const kirim = (teks: string, dari = WA_ID) => bot.proses({ id: `wamid.${++n}`, dari, teks });
  return { bot, terkirim, kirim, majukan: (ms: number) => (jam += ms) };
}

describe("bot WhatsApp: membaca kode", () => {
  it("mengenali berbagai cara menulis kode", async () => {
    const { cariKode } = await import("../src/services/whatsapp/bot.js");
    assert.deepEqual(cariKode("TIKET TK-1249"), { jenis: "tiket", kode: "TK-1249" });
    assert.deepEqual(cariKode("tolong kirim tk 1249 ya"), { jenis: "tiket", kode: "TK-1249" });
    assert.deepEqual(cariKode("TK1249"), { jenis: "tiket", kode: "TK-1249" });
    assert.deepEqual(cariKode("INVOICE SS-20261209-001"), { jenis: "booking", kode: "SS-20261209-001" });
    assert.deepEqual(cariKode("ss 20261209 001"), { jenis: "booking", kode: "SS-20261209-001" });
    assert.equal(cariKode("halo kak"), null);
    assert.equal(cariKode("ATK-1249"), null);
  });

  it("mengambil pesan teks dari body webhook dan mengabaikan status", async () => {
    const { ambilPesan } = await import("../src/services/whatsapp/bot.js");
    const body = {
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                messages: [{ id: "wamid.A", from: WA_ID, timestamp: "1797000000", type: "text", text: { body: "TIKET TK-1249" } }],
                statuses: [{ id: "wamid.B", status: "delivered" }],
              },
            },
            { field: "messages", value: { statuses: [{ id: "wamid.C", status: "read" }] } },
          ],
        },
      ],
    };
    assert.deepEqual(ambilPesan(body), [{ id: "wamid.A", dari: WA_ID, teks: "TIKET TK-1249", waktu: 1797000000 }]);
    assert.deepEqual(ambilPesan(null), []);
    assert.deepEqual(ambilPesan({ entry: "aneh" }), []);
  });
});

describe("bot WhatsApp: membalas", () => {
  it("mengirim gambar e-tiket ke pemilik nomor yang sama", async () => {
    const { kirim, terkirim } = await siapkanBot({ tiket: tiket() });
    assert.equal(await kirim("TIKET TK-1249"), "terkirim");
    assert.equal(terkirim.length, 1);
    assert.equal(terkirim[0].jenis, "gambar");
    assert.equal(terkirim[0].ke, WA_ID);
    assert.match(terkirim[0].isi, /TK-1249/);
    assert.equal(terkirim[0].struk?.judul, "Pembayaran Berhasil");
    assert.equal(terkirim[0].struk?.nominal, "Rp28.000");
  });

  it("nomor lain dan kode yang tidak ada mendapat balasan yang sama", async () => {
    const { kirim, terkirim } = await siapkanBot({ tiket: tiket() });
    assert.equal(await kirim("TIKET TK-1249", "6289999999999"), "tidak-ditemukan");
    assert.equal(await kirim("TIKET TK-9999"), "tidak-ditemukan");
    assert.equal(terkirim.length, 2);
    assert.ok(terkirim.every((t) => t.jenis === "teks"));
    assert.equal(terkirim[0].isi.replace("TK-1249", "X"), terkirim[1].isi.replace("TK-9999", "X"));
  });

  it("QRIS yang belum lunas tidak mendapat struk", async () => {
    const { kirim, terkirim } = await siapkanBot({ tiket: tiket({ paymentStatus: "pending" }) });
    assert.equal(await kirim("TIKET TK-1249"), "belum-lunas");
    assert.equal(terkirim[0].jenis, "teks");
  });

  it("tiket tunai yang belum dibayar tetap dikirim dengan judul bayar di loket", async () => {
    const { kirim, terkirim } = await siapkanBot({
      tiket: tiket({ paymentMethod: "cash", paymentStatus: "pending" }),
    });
    assert.equal(await kirim("TIKET TK-1249"), "terkirim");
    assert.equal(terkirim[0].struk?.judul, "Bayar Tunai di Loket");
    assert.equal(terkirim[0].struk?.lunas, false);
  });

  it("pesanan kedaluwarsa dibalas tidak berlaku", async () => {
    const { kirim, terkirim } = await siapkanBot({ booking: booking({ paymentStatus: "expired" }) });
    assert.equal(await kirim("INVOICE SS-20261209-001"), "tidak-berlaku");
    assert.match(terkirim[0].isi, /kedaluwarsa/);
  });

  it("mengirim invoice booking lengkap dengan rincian", async () => {
    const { kirim, terkirim } = await siapkanBot({ booking: booking() });
    assert.equal(await kirim("INVOICE SS-20261209-001"), "terkirim");
    assert.deepEqual(terkirim[0].struk?.rincian, [["2x Ban pelampung", "Rp20.000"]]);
    assert.match(terkirim[0].isi, /Rp75\.000/);
  });

  it("pesan tanpa kode dibalas bantuan paling sering sekali per 10 menit", async () => {
    const { kirim, terkirim, majukan } = await siapkanBot();
    assert.equal(await kirim("halo"), "bantuan");
    assert.equal(await kirim("halo lagi"), "bantuan-ditahan");
    majukan(10 * 60_000);
    assert.equal(await kirim("halo"), "bantuan");
    assert.equal(terkirim.length, 2);
  });

  it("pesan yang dikirim ulang Meta tidak dibalas dua kali", async () => {
    const { bot, terkirim } = await siapkanBot({ tiket: tiket() });
    const pesan = { id: "wamid.sama", dari: WA_ID, teks: "TK-1249" };
    assert.equal(await bot.proses(pesan), "terkirim");
    assert.equal(await bot.proses(pesan), "duplikat");
    assert.equal(terkirim.length, 1);
  });

  it("membatasi 10 permintaan struk per 10 menit per nomor", async () => {
    const { kirim, majukan } = await siapkanBot({ tiket: tiket() });
    for (let i = 0; i < 10; i++) assert.equal(await kirim("TK-1249"), "terkirim");
    assert.equal(await kirim("TK-1249"), "dibatasi");
    majukan(10 * 60_000);
    assert.equal(await kirim("TK-1249"), "terkirim");
  });
});

describe("isi dan gambar struk", () => {
  it("label sama dengan struk di aplikasi", async () => {
    const { strukTiket, samarkanNomor } = await import("../src/services/whatsapp/isi-struk.js");
    const s = strukTiket(tiket(), new Date("2026-12-09T03:15:00Z"));
    assert.deepEqual(s.baris, [
      ["Nama", "Dean"],
      ["Pengunjung", "2 orang + 1 balita"],
      ["Parkir", "Motor"],
      ["Jam datang", "08.00 - 10.00"],
      ["Berlaku", "Rabu, 9 Desember 2026"],
      ["Dibeli", "Pukul 09.30"],
      ["WhatsApp", "0812****1111"],
      ["Pembayaran", "QRIS, lunas"],
    ]);
    assert.equal(s.dibuat, "9 Des 2026, 10.15");
    assert.equal(samarkanNomor("081266767912"), "0812****7912");
  });

  it("menghasilkan PNG selebar 1080 piksel", async () => {
    const { buatStrukPng } = await import("../src/services/whatsapp/struk.js");
    const { strukTiket } = await import("../src/services/whatsapp/isi-struk.js");
    const sharp = (await import("sharp")).default;
    const png = await buatStrukPng(strukTiket(tiket()));
    const meta = await sharp(png).metadata();
    assert.equal(meta.format, "png");
    assert.equal(meta.width, 1080);
    assert.ok((meta.height ?? 0) > 1500);
  });
});

describe("endpoint WhatsApp", () => {
  let server: Server;
  let base = "";

  before(async () => {
    const { app } = await import("../src/app.js");
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("info memberi nomor bot dalam format internasional", async () => {
    const res = await fetch(`${base}/whatsapp/info`);
    assert.deepEqual(await res.json(), { enabled: true, number: "6281200001111" });
  });

  it("verifikasi webhook hanya lolos dengan verify token yang benar", async () => {
    const ok = await fetch(`${base}/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verifikasi-uji&hub.challenge=12345`);
    assert.equal(ok.status, 200);
    assert.equal(await ok.text(), "12345");
    const salah = await fetch(`${base}/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=salah&hub.challenge=12345`);
    assert.equal(salah.status, 403);
  });

  it("menolak body tanpa tanda tangan yang sah dan menerima yang sah", async () => {
    const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { statuses: [] } }] }] });
    const kirim = (sig?: string) =>
      fetch(`${base}/webhooks/whatsapp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(sig ? { "X-Hub-Signature-256": sig } : {}) },
        body,
      });
    assert.equal((await kirim()).status, 403);
    assert.equal((await kirim("sha256=" + "0".repeat(64))).status, 403);
    const sah = "sha256=" + crypto.createHmac("sha256", "rahasia-uji").update(body).digest("hex");
    assert.equal((await kirim(sah)).status, 200);
  });
});
