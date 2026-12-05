import { ENTRIES, EVENT } from "../data/rodeo";

// The name a registration stores for a class, exactly as Register.jsx sends it
// and the API's ALLOWED_CLASSES accepts it.
export const classLabel = (c) => `${c.cc} ${c.label} (${c.age})`;

const byName = (a, b) =>
  (a.rider_name || "").localeCompare(b.rider_name || "", "en", { sensitivity: "base" });

export const isPaid = (r) => r.payment_status === "paid";

// One group per class, in the order the site lists them, each with its riders
// A-Z. A rider entered in two classes appears under both: the roster is what
// the organizer calls riders from, class by class. Empty classes are kept, so
// the printout shows a class nobody entered rather than silently leaving it out.
// A class name the site no longer offers lands in "Other" instead of vanishing.
export function groupByClass(regs) {
  const known = ENTRIES.map((c) => ({ key: classLabel(c), cls: c, riders: [] }));
  const index = new Map(known.map((g) => [g.key, g]));
  const other = { key: "Other", cls: null, riders: [] };
  for (const r of regs) {
    for (const name of r.classes || []) {
      (index.get(name) || other).riders.push(r);
    }
  }
  const groups = other.riders.length ? [...known, other] : known;
  for (const g of groups) g.riders.sort(byName);
  return groups;
}

// What each rider owes is their own total; a rider is counted once however
// many classes they entered.
export function rosterTotals(regs) {
  let entries = 0;
  let paid = 0;
  let owed = 0;
  let paidRiders = 0;
  for (const r of regs) {
    const total = Number(r.total) || (r.classes || []).length * EVENT.price;
    entries += Number(r.entries) || (r.classes || []).length;
    if (isPaid(r)) {
      paid += total;
      paidRiders += 1;
    } else {
      owed += total;
    }
  }
  return { riders: regs.length, entries, paid, owed, paidRiders, unpaidRiders: regs.length - paidRiders };
}

export const money = (n) => `$${Number(n || 0).toLocaleString("en-US")}`;

// How a registration was paid, in words. Online payments name what the payer
// chose inside PayPal's checkout; older registrations were Venmo/cash at the gate.
const PAYMENT_LABELS = {
  venmo: "Venmo",
  paypal: "PayPal",
  card: "Card (via PayPal)",
  stripe: "Card",
  venmo_cash: "Venmo / Cash",
};
export const paymentLabel = (method) => PAYMENT_LABELS[method] || "PayPal";
