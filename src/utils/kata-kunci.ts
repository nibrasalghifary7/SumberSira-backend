// Padanan kata gaul, singkatan, dan bahasa Inggris untuk pencocokan FAQ kata kunci, yaitu cadangan chatbot saat AI tidak
// tersedia (kunci belum diisi, kuota gratis habis, atau galat). Pesan asli tidak diubah: kata padanannya hanya
// ditambahkan di belakang, jadi kata kunci FAQ yang ditulis admin (mis. "harga", "tiket", "parkir") tetap bisa cocok
// walau pengunjung menulis "htm brp kak" atau "how much is the ticket".
const PADANAN: Array<[RegExp, string]> = [
  [/\bhtm\b/, "harga tiket masuk"],
  [/\b(brp|brapa|berapaan|how much|price|prices|cost|fee|fees|tarif|biaya)\b/, "harga"],
  [/\b(ticket|tickets|tix|tkt|entry|entrance|admission)\b/, "tiket"],
  [/\b(open|opens|opening|close|closes|closing|hours|jm|bka|bukak|bukaa+)\b/, "jam buka tutup"],
  [/\b(parking|parkiran)\b/, "parkir"],
  [/\b(car|cars)\b/, "mobil"],
  [/\b(motorbike|motorbikes|motorcycle|motorcycles|scooter)\b/, "motor"],
  [/\b(crowded|crowd|busy|full|rame+|rmai)\b/, "ramai"],
  [/\b(quiet|empty)\b/, "sepi"],
  [/\b(pay|payment|cashless|transfer|ewallet|e-wallet|byr)\b/, "pembayaran"],
  [/\b(facility|facilities|toilet|toilets|restroom|prayer room|mushola|mushala|musala)\b/, "fasilitas"],
  [/\b(rent|rental|renting|nyewa)\b/, "sewa"],
  [/\b(ride|rides)\b/, "wahana"],
  [/\b(baby|babies|toddler|toddlers|infant|bayi)\b/, "balita"],
];

/** Pesan huruf kecil ditambah padanan kata kuncinya, hanya untuk dicocokkan dengan kata kunci FAQ. */
export function perluasKataKunci(pesan: string): string {
  const kecil = pesan.toLowerCase();
  const tambahan = PADANAN.filter(([pola]) => pola.test(kecil)).map(([, kata]) => kata);
  return tambahan.length ? `${kecil} ${tambahan.join(" ")}` : kecil;
}
