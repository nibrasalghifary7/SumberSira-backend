import { nilaiFoto } from "./ai/photo-advisor.js";
import { perbaikiFoto, type Laporan, type Saran } from "./photo/engine.js";

/**
 * Perbaikan foto AI Photo Studio (fitur AI nomor 2).
 *
 * Alur: (1) AI menilai foto bila kunci tersedia, (2) mesin pengolahan gambar menerapkan koreksi warna, kabut, kecerahan,
 * kontras lokal, dan vibrance dengan angka dari penilaian itu atau dari statistik foto. Tidak ada gambar yang dibuat atau
 * diubah oleh AI, jadi wajah, bentuk, dan latar tetap persis sama (lihat services/photo/engine.ts). Berjalan di server,
 * jadi tidak bergantung pada kemampuan ponsel pengunjung.
 */
export interface OpsiEnhance {
  /** 0..100, bawaan 60 */
  strength?: number;
  /**
   * Penilaian yang sudah pernah dibuat untuk foto ini (mis. saat unggah). Diisi = AI tidak dipanggil lagi, jadi slider
   * kekuatan cepat, hasilnya konsisten, dan kuota gratis tidak terbuang. null = pakai statistik foto saja.
   * Tidak diisi = minta AI menilai foto.
   */
  saran?: Saran | null;
}

export interface ImageEnhancer {
  enhance(input: Buffer, opsi?: OpsiEnhance): Promise<{ jpeg: Buffer; laporan: Laporan; olehAi: boolean; saran: Saran | null }>;
}

export const autoEnhancer: ImageEnhancer = {
  async enhance(input, opsi = {}) {
    const saran = opsi.saran !== undefined ? opsi.saran : await nilaiFoto(input);
    const { jpeg, laporan } = await perbaikiFoto(input, { kekuatan: opsi.strength, saran });
    return { jpeg, laporan, olehAi: saran !== null, saran };
  },
};

// Penilaian AI per foto (id job), disimpan di memori server supaya geser slider kekuatan tidak menanyai AI lagi.
// Dibatasi jumlahnya; bila hilang (server mulai ulang), foto dinilai ulang satu kali lalu disimpan lagi.
const MAKS_PENILAIAN = 500;
const penilaianFoto = new Map<string, Saran | null>();

export function ingatPenilaian(idJob: string, saran: Saran | null) {
  penilaianFoto.delete(idJob);
  penilaianFoto.set(idJob, saran);
  while (penilaianFoto.size > MAKS_PENILAIAN) {
    const tertua = penilaianFoto.keys().next().value;
    if (tertua === undefined) break;
    penilaianFoto.delete(tertua);
  }
}

/** undefined bila belum pernah dinilai (atau sudah terhapus dari memori). */
export function ambilPenilaian(idJob: string): Saran | null | undefined {
  return penilaianFoto.get(idJob);
}
