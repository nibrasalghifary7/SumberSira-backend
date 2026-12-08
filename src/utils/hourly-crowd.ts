import { startOfDayJakarta } from "./time.js";

/**
 * Keramaian per jam dari data tiket (jam check-in dan check-out), untuk grafik Live Crowd.
 * Fungsi di sini murni (tanpa database) supaya bisa diuji; pengambilan datanya ada di crowd.controller.
 */

// Jam yang ditampilkan grafik (WIB). Taman tutup pukul 17.00.
export const CROWD_HOURS = ["08", "09", "10", "11", "12", "13", "14", "15", "16"];
const CLOSING_HOUR = 17;
const HOUR_MS = 60 * 60 * 1000;

export interface Visit {
  checkInAt: Date;
  checkOutAt: Date | null;
  people: number;
}

// aktual = angka nyata jam yang sudah lewat/berjalan; prakiraan = rata-rata hari-hari sebelumnya.
export interface HourlyCrowd {
  hour: string;
  count: number;
  kind: "aktual" | "prakiraan";
}

function hourStart(date: string, hour: number): Date {
  return new Date(startOfDayJakarta(date).getTime() + hour * HOUR_MS);
}

export function closingTime(date: string): Date {
  return hourStart(date, CLOSING_HOUR);
}

/**
 * Jumlah orang di lokasi pada tiap jam grafik untuk satu tanggal.
 * Seseorang dihitung pada jam H bila masuk sebelum jam H berakhir dan belum keluar saat jam H dimulai.
 * Tiket tanpa jam keluar dianggap masih di dalam sampai `until` (jam tutup, atau saat ini untuk hari ini).
 */
export function peoplePerHour(visits: Visit[], date: string, until: Date): number[] {
  return CROWD_HOURS.map((h) => {
    const start = hourStart(date, Number(h)).getTime();
    const end = start + HOUR_MS;
    let count = 0;
    for (const v of visits) {
      // Yang belum scan keluar tetap dihitung pada jam yang sedang berjalan (sampai `until`).
      const present = v.checkOutAt ? v.checkOutAt.getTime() > start : until.getTime() >= start;
      if (v.checkInAt.getTime() < end && present) count += v.people;
    }
    return count;
  });
}

/**
 * Grafik hari ini. Jam yang sudah dimulai memakai angka nyata; jam berikutnya memakai prakiraan,
 * yaitu rata-rata jam yang sama pada hari-hari sebelumnya yang ada kunjungannya (`history`).
 */
export function buildTodayHourly(input: {
  today: string;
  now: Date;
  todayVisits: Visit[];
  history: number[][];
}): HourlyCrowd[] {
  const { today, now, todayVisits, history } = input;
  const actual = peoplePerHour(todayVisits, today, now);
  return CROWD_HOURS.map((hour, i) => {
    if (hourStart(today, Number(hour)) <= now) return { hour, count: actual[i], kind: "aktual" };
    const total = history.reduce((sum, day) => sum + (day[i] ?? 0), 0);
    const count = history.length > 0 ? Math.round(total / history.length) : 0;
    return { hour, count, kind: "prakiraan" };
  });
}
