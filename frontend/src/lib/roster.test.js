import { CLASSES, ENTRIES, WRANGLER } from "../data/rodeo";
import { classLabel, groupByClass, rosterTotals } from "./roster";

const peewee = classLabel(CLASSES[0]);
const teen = classLabel(CLASSES.find((c) => c.id === "teen"));

const reg = (name, classes, paid, extra = {}) => ({
  id: name,
  rider_name: name,
  classes,
  entries: classes.length,
  total: classes.length * 100,
  payment_status: paid ? "paid" : "pending",
  ...extra,
});

test("class names match what the API accepts", () => {
  // Same strings as ALLOWED_CLASSES in backend/server.py.
  // Same strings, in the same order, as CLASS_ORDER in backend/server.py.
  expect(ENTRIES.map(classLabel)).toEqual([
    "50cc Pee-Wee (3–5 yrs)",
    "50cc Young Buck (6–8 yrs)",
    "65cc Dirt Rebel (7–9 yrs)",
    "65cc Outlaw (10–12 yrs)",
    "85cc Havoc (9–13 yrs)",
    "110cc Renegade (13 & Under)",
    "TEEN Next Gen (13–17 yrs)",
    "ADULT Hellraiser (18 & Over)",
    '12" eBike (3–5 yrs)',
    '16" eBike (6–9 yrs)',
    '18"–20" eBike (9–12 yrs)',
    "Ranch Wrangler Racing (18 & Over)",
  ]);
  expect(classLabel(WRANGLER)).toBe("Ranch Wrangler Racing (18 & Over)");
  expect(CLASSES).not.toContain(WRANGLER);
});

test("riders are grouped by class in site order, A-Z, and listed under every class they entered", () => {
  const groups = groupByClass([
    reg("zoe", [teen], true),
    reg("Adam", [teen, peewee], false),
    reg("bea", [peewee], true),
  ]);
  expect(groups).toHaveLength(ENTRIES.length);
  expect(groups[0].riders.map((r) => r.rider_name)).toEqual(["Adam", "bea"]);
  const teenGroup = groups.find((g) => g.key === teen);
  expect(teenGroup.riders.map((r) => r.rider_name)).toEqual(["Adam", "zoe"]);
  expect(groups.find((g) => g.cls.id === "adult").riders).toEqual([]);
});

test("a class the site no longer lists goes to Other instead of disappearing", () => {
  const groups = groupByClass([reg("old", ["250cc Vintage"], false)]);
  const other = groups[groups.length - 1];
  expect(other.key).toBe("Other");
  expect(other.riders.map((r) => r.rider_name)).toEqual(["old"]);
});

test("totals count each rider once and split paid from owed", () => {
  const t = rosterTotals([reg("a", [teen, peewee], true), reg("b", [teen], false), reg("c", [peewee], false)]);
  expect(t).toEqual({ riders: 3, entries: 4, paid: 200, owed: 200, paidRiders: 1, unpaidRiders: 2 });
});
