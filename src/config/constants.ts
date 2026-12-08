export const BOOKING_SLOTS = [
  "08-09",
  "09-10",
  "10-11",
  "11-12",
  "12-13",
  "13-14",
  "14-15",
  "15-16",
] as const;

export const BOOKING_SLOT_ITEMS = BOOKING_SLOTS.map((slot) => {
  const [start, end] = slot.split("-");
  return {
    id: slot,
    label: `${start}.00 - ${end}.00`,
  };
});

export function getCrowdLabel(percent: number): "Sepi" | "Sedang" | "Ramai" {
  if (percent < 40) return "Sepi";
  if (percent <= 75) return "Sedang";
  return "Ramai";
}
