import assert from "node:assert/strict";
import { describe, it } from "node:test";

// Environment test diset SEBELUM modul dimuat. DATABASE_URL dummy: tes ini tidak menyentuh database dan tidak memanggil AI.
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "silent";
process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:5432/test";

describe("Chatbot: batas ranah Sumber Sira", async () => {
  const { tolakLuarTopik, BentukJawaban } = await import("../src/services/ai/chatbot.js");

  it("teks penolakan mengikuti bahasa pengunjung", () => {
    assert.match(tolakLuarTopik("id"), /^Maaf, aku Tanya Sira/);
    assert.match(tolakLuarTopik(undefined), /^Maaf, aku Tanya Sira/);
    assert.match(tolakLuarTopik("EN"), /^Sorry, I'm Tanya Sira/);
    const lain = tolakLuarTopik("ja");
    assert.match(lain, /Maaf, aku Tanya Sira/);
    assert.match(lain, /Sorry, I'm Tanya Sira/);
  });

  it("penolakan tidak memuat isi jawaban model", () => {
    for (const b of ["id", "en", "jv", "fr", ""]) assert.doesNotMatch(tolakLuarTopik(b), /Jakarta|Paris/);
  });

  it("balasan model wajib memuat penilaian ranah (dalam_topik)", () => {
    assert.equal(BentukJawaban.safeParse({ terjawab: true, jawaban: "Rp5.000" }).success, false);
    const ok = BentukJawaban.safeParse({ dalam_topik: false, terjawab: true, bahasa: "id", jawaban: "" });
    assert.equal(ok.success, true);
    assert.equal(ok.success && ok.data.dalam_topik, false);
  });

  it("dalam_topik dan terjawab yang ditulis sebagai teks tetap diterima", () => {
    const hasil = BentukJawaban.parse({ dalam_topik: "false", terjawab: "true", jawaban: "" });
    assert.equal(hasil.dalam_topik, false);
    assert.equal(hasil.terjawab, true);
  });
});
