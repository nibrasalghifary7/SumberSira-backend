import { Router } from "express";
import { z } from "zod";
import { db } from "../config/database.js";
import { writeLimiter, publicLimiter } from "../utils/limiters.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { chatMessageSchema, createFaqSchema, quickQuestionsSchema, updateFaqSchema } from "../models/faq.model.js";
import { config } from "../config/index.js";
import { aiAktif, alasanJedaAi, sisaJedaDetik } from "../services/ai/client.js";
import { batasChat, tanyaAsisten } from "../services/ai/chatbot.js";
import { perluasKataKunci } from "../utils/kata-kunci.js";

export const chatRouter = Router();
export const adminFaqRouter = Router();







const TOMBOL_BAWAAN = ["Jam buka?", "Cara sewa ATV?", "Harga tiket?", "Parkir bus?"];

// Tombol jawaban cepat yang diatur admin (Setting quickQuestions); bila belum diatur, pakai bawaan.
async function bacaTombolCepat(): Promise<string[]> {
  const setting = await db.setting.findUnique({ where: { key: "quickQuestions" } });
  if (setting && Array.isArray(setting.value)) {
    const daftar = setting.value.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
    if (daftar.length) return daftar;
  }
  return TOMBOL_BAWAAN;
}

// Dipakai saat AI tidak tersedia (kunci kosong, jatah harian atau kuota gratis habis, galat) dan FAQ tidak cocok.
const JAWABAN_DITERUSKAN =
  "Tanya Sira sedang istirahat dulu, jadi pertanyaanmu sudah diteruskan ke pengelola. Jawabannya akan muncul di chat ini, tapi butuh waktu karena dibalas langsung oleh pengelola ya.";

// POST /chat (Publik)
// 1) Tombol jawaban cepat (teks persis sama dengan tombol yang diatur admin) dijawab langsung dengan jawaban FAQ admin,
//    tanpa AI: cepat, gratis, dan pasti sesuai yang ditulis admin.
// 2) Pertanyaan lain dijawab AI: angka dan aturan resmi (harga, wahana, jam, keramaian, FAQ) hanya dari data resmi,
//    pertanyaan seputar Sumber Sira dan rencana kunjungan boleh dari pengetahuan umum AI. Pertanyaan di luar ranah itu
//    (mis. ibukota negara) ditolak dengan teks tetap. Bila AI tidak bisa menjawab, pertanyaan diteruskan ke pengelola
//    (daftar Belum Terjawab) dan aplikasi menerima questionId untuk mengambil balasannya.
// 3) Tanpa AI (belum ada kunci, jatah habis, atau galat): FAQ kata kunci bila cocok; bila tidak, diteruskan ke
//    pengelola dengan pemberitahuan bahwa jawabannya butuh waktu.
chatRouter.post("/", writeLimiter, async (req, res) => {
  const parsed = chatMessageSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "VALIDATION", issues: parsed.error.issues });
  }

  const pesan = parsed.data.message;
  const pesanKecil = pesan.toLowerCase();

  // Ambil FAQ aktif urut sortOrder ascending
  const faqs = await db.faq.findMany({
    where: { active: true },
    orderBy: { sortOrder: "asc" },
  });
  // Kata gaul, singkatan, dan bahasa Inggris ditambah padanannya dulu (mis. "htm" -> "harga tiket masuk") supaya FAQ
  // tetap cocok saat AI tidak tersedia.
  const teksCocok = perluasKataKunci(pesan);
  const jawabanFaq = faqs.find((faq) => faq.keys.some((key) => teksCocok.includes(key.toLowerCase().trim())))?.answer ?? null;

  const tombol = await bacaTombolCepat();
  const dariTombol = tombol.some((t) => t.trim().toLowerCase() === pesanKecil.trim());
  if (dariTombol && jawabanFaq) {
    return res.json({ answer: jawabanFaq, matched: true, source: "faq" });
  }

  const ai = await tanyaAsisten(pesan, parsed.data.history ?? []);
  if (ai) {
    // Pertanyaan di luar ranah Sumber Sira: teks penolakan tetap dari server, tidak diteruskan ke pengelola.
    if (ai.luarTopik) {
      return res.json({ answer: ai.answer, matched: true, source: "ai", scope: "luar_topik" });
    }
    if (!ai.answered) {
      const q = await db.unansweredQuestion.create({ data: { question: pesan } });
      return res.json({ answer: ai.answer, matched: false, source: "ai", questionId: q.id });
    }
    return res.json({ answer: ai.answer, matched: true, source: "ai" });
  }

  if (jawabanFaq) {
    return res.json({ answer: jawabanFaq, matched: true, source: "faq" });
  }

  // Tidak cocok dan AI tidak tersedia: teruskan ke pengelola. Aplikasi menyimpan questionId untuk mengambil balasan.
  const q = await db.unansweredQuestion.create({ data: { question: pesan } });
  return res.json({ answer: JAWABAN_DITERUSKAN, matched: false, source: "pengelola", questionId: q.id });
});

// GET /chat/answers?ids=a,b,c (Publik): balasan pengelola untuk pertanyaan yang diteruskan dari aplikasi.
// Hanya pertanyaan yang sudah dijawab yang dikembalikan; id lain diabaikan.
const answerIdsSchema = z.string().max(1000).transform((v) => v.split(",").map((x) => x.trim()).filter(Boolean))
  .pipe(z.array(z.string().regex(/^[a-z0-9]{10,40}$/i)).max(20));
chatRouter.get("/answers", publicLimiter, async (req, res) => {
  const parsed = answerIdsSchema.safeParse(String(req.query.ids ?? ""));
  if (!parsed.success) return res.status(400).json({ error: "VALIDATION" });
  if (parsed.data.length === 0) return res.json([]);
  const list = await db.unansweredQuestion.findMany({
    where: { id: { in: parsed.data }, answer: { not: null } },
    orderBy: { answeredAt: "asc" },
  });
  res.json(list.map((q) => ({ id: q.id, question: q.question, answer: q.answer, answeredAt: q.answeredAt?.toISOString() ?? null })));
});

// GET /chat/quick-questions (Publik)
chatRouter.get("/quick-questions", publicLimiter, async (_req, res) => {
  return res.json(await bacaTombolCepat());
});

// GET /admin/faq/quick-questions (Admin): tombol jawaban cepat yang tampil di aplikasi
adminFaqRouter.get("/quick-questions", requireAuth, requireRole("admin"), async (_req, res) => {
  res.json({ questions: await bacaTombolCepat() });
});

// PUT /admin/faq/quick-questions (Admin): tambah, kurangi, atau ubah tombol (1 sampai 6)
adminFaqRouter.put("/quick-questions", requireAuth, requireRole("admin"), async (req, res) => {
  const parsed = quickQuestionsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "VALIDATION", issues: parsed.error.issues });
  }
  // Buang duplikat tanpa memedulikan huruf besar-kecil
  const unik = parsed.data.questions.filter((q, i, arr) => arr.findIndex((x) => x.toLowerCase() === q.toLowerCase()) === i);
  await db.setting.upsert({
    where: { key: "quickQuestions" },
    update: { value: unik },
    create: { key: "quickQuestions", value: unik },
  });
  res.json({ questions: unik });
});

// GET /admin/faq/ai-status (Admin): apakah chatbot AI aktif, berapa jatah hari ini terpakai, dan apakah AI sedang
// dijeda (kuota gratis habis atau kunci ditolak). Selama dijeda, pertanyaan dijawab FAQ atau diteruskan ke pengelola.
adminFaqRouter.get("/ai-status", requireAuth, requireRole("admin"), (_req, res) => {
  res.json({
    enabled: aiAktif() && config.CHAT_AI_DAILY_LIMIT > 0,
    model: config.CHAT_MODEL,
    dailyLimit: config.CHAT_AI_DAILY_LIMIT,
    usedToday: batasChat.terpakai(),
    pausedSeconds: sisaJedaDetik(),
    pauseReason: alasanJedaAi(),
  });
});

// GET /admin/faq (Admin, urut sortOrder)
adminFaqRouter.get("/", requireAuth, requireRole("admin"), async (_req, res) => {
  const faqs = await db.faq.findMany({
    orderBy: { sortOrder: "asc" },
  });
  res.json(faqs);
});

// POST /admin/faq (Admin)
adminFaqRouter.post("/", requireAuth, requireRole("admin"), async (req, res) => {
  const parsed = createFaqSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "VALIDATION", issues: parsed.error.issues });
  }

  const { keys, answer, sortOrder, active } = parsed.data;
  const lowerKeys = keys.map((k) => k.toLowerCase().trim());

  const created = await db.faq.create({
    data: {
      keys: lowerKeys,
      answer,
      sortOrder: sortOrder ?? 0,
      active: active ?? true,
    },
  });

  res.status(201).json(created);
});

// PATCH /admin/faq/:id (Admin)
adminFaqRouter.patch("/:id", requireAuth, requireRole("admin"), async (req, res) => {
  const id = req.params.id as string;
  const parsed = updateFaqSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "VALIDATION", issues: parsed.error.issues });
  }

  const existing = await db.faq.findUnique({ where: { id } });
  if (!existing) {
    return res.status(404).json({ error: "NOT_FOUND" });
  }

  const { keys, answer, sortOrder, active } = parsed.data;
  const data: any = {};
  if (keys !== undefined) {
    data.keys = keys.map((k) => k.toLowerCase().trim());
  }
  if (answer !== undefined) data.answer = answer;
  if (sortOrder !== undefined) data.sortOrder = sortOrder;
  if (active !== undefined) data.active = active;

  const updated = await db.faq.update({
    where: { id },
    data,
  });

  res.json(updated);
});

// DELETE /admin/faq/:id (Admin)
adminFaqRouter.delete("/:id", requireAuth, requireRole("admin"), async (req, res) => {
  const id = req.params.id as string;

  const existing = await db.faq.findUnique({ where: { id } });
  if (!existing) {
    return res.status(404).json({ error: "NOT_FOUND" });
  }

  await db.faq.delete({ where: { id } });
  res.json({ ok: true });
});

// GET /admin/faq/unanswered (Admin)
adminFaqRouter.get("/unanswered", requireAuth, requireRole("admin"), async (_req, res) => {
  // Hanya yang belum dijawab pengelola; yang sudah dijawab tetap disimpan supaya balasannya bisa diambil aplikasi.
  const list = await db.unansweredQuestion.findMany({
    where: { answer: null },
    orderBy: { createdAt: "desc" },
  });
  res.json(
    list.map((q) => ({
      ...q,
      createdAt: q.createdAt.toISOString(),
    }))
  );
});

// POST /admin/faq/unanswered/:id/answer (Admin): jawab pertanyaan yang diteruskan chatbot. Jawaban dikirim ke
// aplikasi pengunjung lewat GET /chat/answers, dan pertanyaan keluar dari daftar Belum Terjawab.
const answerBodySchema = z.object({ answer: z.string().trim().min(1).max(1000) });
adminFaqRouter.post("/unanswered/:id/answer", requireAuth, requireRole("admin"), async (req, res) => {
  const parsed = answerBodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "VALIDATION", issues: parsed.error.issues });
  const id = req.params.id as string;
  const existing = await db.unansweredQuestion.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "NOT_FOUND" });
  await db.unansweredQuestion.update({ where: { id }, data: { answer: parsed.data.answer, answeredAt: new Date() } });
  res.json({ ok: true });
});

// DELETE /admin/faq/unanswered/:id (Admin)
adminFaqRouter.delete("/unanswered/:id", requireAuth, requireRole("admin"), async (req, res) => {
  const id = req.params.id as string;

  const existing = await db.unansweredQuestion.findUnique({ where: { id } });
  if (!existing) {
    return res.status(404).json({ error: "NOT_FOUND" });
  }

  await db.unansweredQuestion.delete({ where: { id } });
  res.json({ ok: true });
});
