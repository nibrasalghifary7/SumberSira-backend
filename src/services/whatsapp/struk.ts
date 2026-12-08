// Gambar struk pembayaran (PNG) untuk dikirim lewat WhatsApp, dibuat di server dari data database
// supaya isinya tidak bisa dipalsukan dari aplikasi. Tampilannya sama dengan struk di aplikasi Flutter
// (mobile/lib/widgets/struk.dart): logo, status, nominal, rincian, dan QR untuk pintu masuk.
//
// Cara kerja: tata letak ditulis sebagai pohon elemen bergaya flexbox, satori mengubahnya menjadi SVG
// (teks sudah berupa path dari font Inter dan Fraunces di src/assets/fonts, lisensi SIL OFL),
// lalu sharp mengubah SVG itu menjadi PNG selebar 1080 piksel.
import fs from "node:fs";
import path from "node:path";
import QRCode from "qrcode";
import satori from "satori";
import sharp from "sharp";

export interface StrukData {
  jenis: string; // "E-Tiket Masuk" / "Invoice Sewa"
  judul: string; // "Pembayaran Berhasil"
  lunas: boolean;
  kode: string;
  nominal: string; // "Rp28.000"
  baris: [string, string][]; // detail pesanan
  rincian?: [string, string][]; // item berbayar (booking)
  qr: string;
  catatanQr: string;
  dibuat: string; // "9 Des 2026, 09.30"
}

const LEBAR = 360;
const SKALA = 3;
const WARNA = {
  forest: "#1b4332",
  leaf: "#40916c",
  leaf12: "#e5f0ea",
  ink: "#172321",
  abu: "#4b5a57",
  garis: "#e3e6e5",
  latar: "#eff3f0",
  abuMuda: "#f5f6f5",
};

const ASET = path.resolve(process.cwd(), "src/assets");

// Font dan logo dibaca sekali saat pertama dipakai.
let siap: Promise<{ fonts: Parameters<typeof satori>[1]["fonts"]; logo: string }> | null = null;
function muatAset() {
  siap ??= (async () => {
    const font = (file: string) => fs.readFileSync(path.join(ASET, "fonts", file));
    const logoPng = await sharp(fs.readFileSync(path.join(ASET, "logo.svg")), { density: 216 })
      .resize(120, 120)
      .png()
      .toBuffer();
    return {
      fonts: [
        { name: "Inter", data: font("Inter-Regular.ttf"), weight: 400 as const, style: "normal" as const },
        { name: "Inter", data: font("Inter-Medium.ttf"), weight: 500 as const, style: "normal" as const },
        { name: "Inter", data: font("Inter-SemiBold.ttf"), weight: 600 as const, style: "normal" as const },
        { name: "Fraunces", data: font("Fraunces-SemiBold.ttf"), weight: 600 as const, style: "normal" as const },
        { name: "Fraunces", data: font("Fraunces-Bold.ttf"), weight: 700 as const, style: "normal" as const },
      ],
      logo: `data:image/png;base64,${logoPng.toString("base64")}`,
    };
  })();
  return siap;
}

// Pembuat elemen kecil untuk satori (setara JSX tanpa React).
type Gaya = Record<string, string | number>;
type Anak = Elemen | string | null | false;
interface Elemen {
  type: string;
  props: { style?: Gaya; children?: Anak | Anak[]; src?: string; width?: number; height?: number };
}
function div(style: Gaya, ...anak: Anak[]): Elemen {
  const isi = anak.filter((a) => a !== null && a !== false);
  return { type: "div", props: { style: { display: "flex", ...style }, children: isi.length === 1 ? isi[0] : isi } };
}
function teks(style: Gaya, isi: string): Elemen {
  return { type: "div", props: { style: { display: "flex", ...style }, children: isi } };
}
function gambar(src: string, ukuran: number): Elemen {
  return { type: "img", props: { src, width: ukuran, height: ukuran, style: { width: ukuran, height: ukuran } } };
}

const fLabel: Gaya = { fontFamily: "Inter", fontSize: 13, color: WARNA.abu };
const fIsi: Gaya = { fontFamily: "Inter", fontSize: 15, fontWeight: 600, color: WARNA.ink };

// Satu baris detail: label di kiri, isi rata kanan dan boleh turun baris.
function baris(label: string, isi: string, item = false): Elemen {
  return div(
    { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: "6px 0" },
    teks({ ...fLabel, flexShrink: item ? 1 : 0, marginRight: 16 }, label),
    teks({ ...fIsi, flexShrink: item ? 0 : 1, textAlign: "right", justifyContent: "flex-end" }, isi)
  );
}

// Garis putus-putus dengan lekukan di kedua sisi, seperti sobekan tiket.
function sobekan(): Elemen {
  const lekuk = (sisi: "left" | "right"): Elemen =>
    div({ position: "absolute", [sisi]: -12, top: 0, width: 24, height: 24, borderRadius: 12, backgroundColor: WARNA.latar });
  return div(
    { position: "relative", height: 24, alignItems: "center", padding: "0 18px" },
    div({ flexGrow: 1, borderTop: `1.5px dashed ${WARNA.garis}` }),
    lekuk("left"),
    lekuk("right")
  );
}

function garis(): Elemen {
  return div({ height: 1, backgroundColor: WARNA.garis, margin: "6px 0" });
}

export async function buatStrukPng(d: StrukData): Promise<Buffer> {
  const { fonts, logo } = await muatAset();
  const qrPng = await QRCode.toBuffer(d.qr, {
    type: "png",
    margin: 0,
    width: 450,
    color: { dark: WARNA.ink, light: "#ffffff" },
  });
  const qr = `data:image/png;base64,${qrPng.toString("base64")}`;

  const pohon = div(
    { flexDirection: "column", width: LEBAR, boxSizing: "border-box", backgroundColor: WARNA.latar, padding: "20px 18px 18px" },
    // Kepala: logo, nama tempat, dan jenis dokumen.
    div(
      { flexDirection: "row", alignItems: "center" },
      gambar(logo, 38),
      div(
        { flexDirection: "column", marginLeft: 10, flexGrow: 1 },
        teks({ fontFamily: "Fraunces", fontWeight: 600, fontSize: 18, color: WARNA.forest }, "Sumber Sira"),
        teks({ fontFamily: "Inter", fontWeight: 500, fontSize: 12, color: WARNA.abu }, "Desa Putukrejo, Malang")
      ),
      teks(
        {
          fontFamily: "Inter",
          fontWeight: 500,
          fontSize: 12,
          color: "#ffffff",
          backgroundColor: WARNA.forest,
          borderRadius: 99,
          padding: "5px 10px",
        },
        d.jenis
      )
    ),
    // Kartu putih: status, nominal, rincian, lalu QR.
    div(
      { flexDirection: "column", marginTop: 14, backgroundColor: "#ffffff", borderRadius: 24 },
      div(
        { flexDirection: "column", alignItems: "center", padding: "24px 20px 14px" },
        div(
          {
            width: 52,
            height: 52,
            borderRadius: 26,
            backgroundColor: d.lunas ? WARNA.leaf12 : WARNA.abuMuda,
            alignItems: "center",
            justifyContent: "center",
          },
          teks(
            { fontFamily: "Inter", fontWeight: 600, fontSize: 26, color: d.lunas ? WARNA.leaf : WARNA.abu },
            d.lunas ? "✓" : "…"
          )
        ),
        teks({ marginTop: 12, fontFamily: "Inter", fontWeight: 600, fontSize: 17, color: WARNA.ink }, d.judul),
        teks({ marginTop: 8, fontFamily: "Fraunces", fontWeight: 700, fontSize: 32, color: WARNA.forest }, d.nominal),
        teks({ marginTop: 6, fontFamily: "Inter", fontWeight: 600, fontSize: 14, color: WARNA.abu }, d.kode)
      ),
      sobekan(),
      div(
        { flexDirection: "column", padding: "6px 20px 8px" },
        ...d.baris.map(([l, v]) => baris(l, v)),
        ...(d.rincian?.length ? [garis(), ...d.rincian.map(([l, v]) => baris(l, v, true))] : []),
        garis(),
        div(
          { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: "6px 0" },
          teks({ fontFamily: "Inter", fontWeight: 600, fontSize: 15, color: WARNA.ink }, "Total"),
          teks({ fontFamily: "Fraunces", fontWeight: 700, fontSize: 20, color: WARNA.forest }, d.nominal)
        )
      ),
      sobekan(),
      div(
        { flexDirection: "column", alignItems: "center", padding: "6px 20px 22px" },
        gambar(qr, 150),
        teks({ marginTop: 10, fontFamily: "Inter", fontSize: 13, color: WARNA.abu, textAlign: "center" }, d.catatanQr)
      )
    ),
    teks(
      { marginTop: 14, fontFamily: "Inter", fontWeight: 500, fontSize: 12, color: WARNA.abu, textAlign: "center", justifyContent: "center" },
      "Struk ini dibuat otomatis oleh sistem Sumber Sira dari data server dan sah sebagai bukti pembayaran."
    ),
    teks(
      { marginTop: 4, fontFamily: "Inter", fontWeight: 500, fontSize: 12, color: WARNA.abu, justifyContent: "center" },
      `Dibuat ${d.dibuat}`
    )
  );

  // satori menerima pohon elemen berbentuk objek seperti hasil JSX.
  const svg = await satori(pohon as unknown as Parameters<typeof satori>[0], { width: LEBAR, fonts });
  return sharp(Buffer.from(svg), { density: 72 * SKALA }).png().toBuffer();
}
