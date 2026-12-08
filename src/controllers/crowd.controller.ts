import { Router } from "express";
import { db } from "../config/database.js";
import { getPricing } from "../utils/pricing.js";
import { jakartaDate, startOfDayJakarta } from "../utils/time.js";
import { getCrowdLabel } from "../config/constants.js";
import { buildTodayHourly, closingTime, peoplePerHour, type HourlyCrowd, type Visit } from "../utils/hourly-crowd.js";
import { publicLimiter } from "../utils/limiters.js";
import { requireAuth } from "../middleware/auth.js";

export const crowdRouter = Router();
export const adminDashboardRouter = Router();

const DAY_MS = 24 * 60 * 60 * 1000;
// Prakiraan jam yang belum lewat memakai rata-rata 7 hari terakhir. Hasilnya disimpan 10 menit
// karena data hari-hari sebelumnya jarang berubah, sedangkan angka hari ini selalu dihitung ulang.
const HISTORY_DAYS = 7;
const HISTORY_TTL_MS = 10 * 60 * 1000;
let historyCache: { today: string; at: number; days: number[][] } | null = null;

// Tiket yang di-scan masuk dalam rentang waktu tertentu.
async function visitsBetween(from: Date, to: Date): Promise<Visit[]> {
  const rows = await db.ticket.findMany({
    where: { checkInAt: { gte: from, lt: to } },
    select: { checkInAt: true, checkOutAt: true, adults: true, kids: true },
  });
  return rows.map((r) => ({ checkInAt: r.checkInAt as Date, checkOutAt: r.checkOutAt, people: r.adults + r.kids }));
}

// Jumlah orang per jam pada tiap hari sebelumnya yang ada kunjungannya.
async function historyPerHour(today: string): Promise<number[][]> {
  if (historyCache && historyCache.today === today && Date.now() - historyCache.at < HISTORY_TTL_MS) {
    return historyCache.days;
  }
  const startToday = startOfDayJakarta(today);
  const visits = await visitsBetween(new Date(startToday.getTime() - HISTORY_DAYS * DAY_MS), startToday);
  const perDate = new Map<string, Visit[]>();
  for (const v of visits) {
    const date = jakartaDate(v.checkInAt);
    perDate.set(date, [...(perDate.get(date) ?? []), v]);
  }
  const days = [...perDate].map(([date, list]) => peoplePerHour(list, date, closingTime(date)));
  historyCache = { today, at: Date.now(), days };
  return days;
}

// Grafik keramaian per jam hari ini, seluruhnya dari database (lihat utils/hourly-crowd.ts).
export async function hourlyCrowdToday(today: string, now = new Date()): Promise<HourlyCrowd[]> {
  const startToday = startOfDayJakarta(today);
  const [todayVisits, history] = await Promise.all([
    visitsBetween(startToday, new Date(startToday.getTime() + DAY_MS)),
    historyPerHour(today),
  ]);
  return buildTodayHourly({ today, now, todayVisits, history });
}

export async function calculateCurrentCrowd() {
  const today = jakartaDate();
  const [pricing, forecast] = await Promise.all([getPricing(), hourlyCrowdToday(today)]);

  const insideTickets = await db.ticket.findMany({
    where: {
      visitDate: today,
      status: "inside",
    },
    select: {
      adults: true,
      kids: true,
    },
  });

  const inside = insideTickets.reduce((sum, t) => sum + t.adults + t.kids, 0);
  const capacity = pricing.capacity;
  const percent = Math.round((inside / capacity) * 100);
  const label = getCrowdLabel(percent);

  return {
    inside,
    capacity,
    percent,
    label,
    updatedAt: new Date().toISOString(),
    // Per jam hari ini: "aktual" untuk jam yang sudah berjalan, "prakiraan" untuk jam berikutnya.
    forecast,
  };
}

// GET /crowd (Publik)
crowdRouter.get("/", publicLimiter, async (_req, res) => {
  const crowd = await calculateCurrentCrowd();
  res.json(crowd);
});

// GET /admin/dashboard (Admin & Petugas)
adminDashboardRouter.get("/", requireAuth, async (_req, res) => {
  const today = jakartaDate();
  const startOfDay = startOfDayJakarta(today);
  const endOfDay = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000);

  const [
    paidTickets,
    paidBookingsCount,
    paidPayments,
    pendingCashTicketsCount,
    pendingQrisPaymentsCount,
    crowd,
  ] = await Promise.all([
    // Tiket lunas hari ini
    db.ticket.findMany({
      where: {
        visitDate: today,
        paymentStatus: "paid",
      },
      select: {
        adults: true,
        kids: true,
      },
    }),

    // Booking lunas hari ini
    db.booking.count({
      where: {
        visitDate: today,
        paymentStatus: "paid",
      },
    }),

    // Revenue hari ini (paidAt dalam hari ini WIB)
    db.payment.aggregate({
      where: {
        status: "paid",
        paidAt: {
          gte: startOfDay,
          lt: endOfDay,
        },
      },
      _sum: {
        amount: true,
      },
    }),

    // Pending Cash tiket hari ini
    db.ticket.count({
      where: {
        visitDate: today,
        paymentMethod: "cash",
        paymentStatus: "pending",
      },
    }),

    // Pending QRIS belum expired
    db.payment.count({
      where: {
        method: "qris",
        status: "pending",
        OR: [
          { expiresAt: { gt: new Date() } },
          { expiresAt: null },
        ],
      },
    }),

    // Data crowd hari ini
    calculateCurrentCrowd(),
  ]);

  const ticketsToday = paidTickets.length;
  const visitorsToday = paidTickets.reduce((sum, t) => sum + t.adults + t.kids, 0);
  const bookingsToday = paidBookingsCount;
  const revenueToday = paidPayments._sum.amount ?? 0;
  const pendingCash = pendingCashTicketsCount;
  const pendingQris = pendingQrisPaymentsCount;

  res.json({
    ticketsToday,
    visitorsToday,
    bookingsToday,
    revenueToday,
    pendingCash,
    pendingQris,
    crowd: {
      inside: crowd.inside,
      capacity: crowd.capacity,
      percent: crowd.percent,
      label: crowd.label,
    },
  });
});
