// Klien kecil WhatsApp Cloud API (Meta) untuk membalas pesan pengunjung.
// Dokumentasi: https://developers.facebook.com/docs/whatsapp/cloud-api
//
// Bot hanya MEMBALAS pesan yang dikirim pengunjung lebih dulu. Balasan di dalam jendela 24 jam itu adalah pesan
// layanan (service) yang tidak memakai template, jadi masuk kuota gratis Meta. Bot tidak pernah memulai percakapan.
import { config } from "../../config/index.js";

export function botAktif(): boolean {
  return Boolean(config.WHATSAPP_TOKEN && config.WHATSAPP_PHONE_NUMBER_ID);
}

function alamat(jalur: "media" | "messages") {
  return `https://graph.facebook.com/${config.WHATSAPP_API_VERSION}/${config.WHATSAPP_PHONE_NUMBER_ID}/${jalur}`;
}

async function panggil(jalur: "media" | "messages", body: BodyInit, json: boolean): Promise<any> {
  const res = await fetch(alamat(jalur), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.WHATSAPP_TOKEN}`,
      ...(json ? { "Content-Type": "application/json" } : {}),
    },
    body,
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Pesan galat Meta tidak memuat token, aman masuk log.
    const e = (data as { error?: { code?: number; message?: string } }).error;
    throw new Error(`WhatsApp API ${res.status}: ${e?.code ?? "-"} ${e?.message ?? "galat tanpa pesan"}`);
  }
  return data;
}

function kirim(ke: string, isi: Record<string, unknown>) {
  return panggil(
    "messages",
    JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: ke, ...isi }),
    true
  );
}

export function kirimTeks(ke: string, teks: string) {
  return kirim(ke, { type: "text", text: { preview_url: false, body: teks } });
}

// Gambar diunggah dulu ke Meta (media id berlaku 30 hari), lalu dikirim sebagai pesan gambar dengan keterangan.
export async function kirimGambar(ke: string, png: Buffer, namaFile: string, keterangan: string) {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "image/png");
  form.append("file", new Blob([new Uint8Array(png)], { type: "image/png" }), namaFile);
  const media = (await panggil("media", form, false)) as { id?: string };
  if (!media.id) throw new Error("WhatsApp API: unggah gambar tidak mengembalikan id");
  return kirim(ke, { type: "image", image: { id: media.id, caption: keterangan } });
}

// Menandai pesan masuk sudah dibaca (centang biru), supaya pengunjung tahu pesannya diproses.
export function tandaiDibaca(idPesan: string) {
  return panggil(
    "messages",
    JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: idPesan }),
    true
  );
}
