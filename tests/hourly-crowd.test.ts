import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CROWD_HOURS, buildTodayHourly, closingTime, peoplePerHour } from "../src/utils/hourly-crowd.js";

// Waktu WIB (UTC+7) untuk tanggal uji.
const wib = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`);
const jam = (hour: string) => CROWD_HOURS.indexOf(hour);

describe("keramaian per jam dari tiket", () => {
  it("menghitung orang yang ada di lokasi pada tiap jam", () => {
    const date = "2026-12-01";
    const counts = peoplePerHour(
      [
        { checkInAt: wib(date, "09:30"), checkOutAt: wib(date, "11:15"), people: 4 },
        { checkInAt: wib(date, "10:10"), checkOutAt: wib(date, "10:40"), people: 2 },
        { checkInAt: wib(date, "15:20"), checkOutAt: null, people: 3 },
      ],
      date,
      closingTime(date),
    );
    assert.equal(counts[jam("08")], 0);
    assert.equal(counts[jam("09")], 4);
    assert.equal(counts[jam("10")], 6); // masuk dan keluar di jam yang sama tetap dihitung
    assert.equal(counts[jam("11")], 4);
    assert.equal(counts[jam("12")], 0);
    assert.equal(counts[jam("16")], 3); // belum scan keluar: dianggap di dalam sampai jam tutup
  });

  it("hari ini: jam berjalan memakai angka nyata, jam berikutnya rata-rata riwayat", () => {
    const today = "2026-12-09";
    const history = [
      CROWD_HOURS.map(() => 10),
      CROWD_HOURS.map(() => 20),
    ];
    const hasil = buildTodayHourly({
      today,
      now: wib(today, "10:20"),
      todayVisits: [{ checkInAt: wib(today, "09:05"), checkOutAt: null, people: 5 }],
      history,
    });
    assert.deepEqual(hasil[jam("08")], { hour: "08", count: 0, kind: "aktual" });
    assert.deepEqual(hasil[jam("09")], { hour: "09", count: 5, kind: "aktual" });
    assert.deepEqual(hasil[jam("10")], { hour: "10", count: 5, kind: "aktual" });
    assert.deepEqual(hasil[jam("11")], { hour: "11", count: 15, kind: "prakiraan" });
    assert.equal(hasil.length, CROWD_HOURS.length);

    // Tepat di awal jam, yang masih di dalam tetap terhitung pada jam itu.
    const awalJam = buildTodayHourly({ today, now: wib(today, "10:00"), todayVisits: [{ checkInAt: wib(today, "09:05"), checkOutAt: null, people: 5 }], history: [] });
    assert.deepEqual(awalJam[jam("10")], { hour: "10", count: 5, kind: "aktual" });
  });

  it("tanpa riwayat, prakiraan bernilai 0 (tidak ada angka karangan)", () => {
    const today = "2026-12-09";
    const hasil = buildTodayHourly({ today, now: wib(today, "06:00"), todayVisits: [], history: [] });
    assert.ok(hasil.every((h) => h.kind === "prakiraan" && h.count === 0));
  });
});
