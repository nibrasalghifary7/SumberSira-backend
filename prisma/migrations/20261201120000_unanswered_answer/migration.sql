-- Jawaban pengelola untuk pertanyaan yang diteruskan chatbot (dikirim balik ke aplikasi pengunjung).
ALTER TABLE "UnansweredQuestion" ADD COLUMN "answer" TEXT;
ALTER TABLE "UnansweredQuestion" ADD COLUMN "answeredAt" TIMESTAMP(3);
