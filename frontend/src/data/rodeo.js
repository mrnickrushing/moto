export const EVENT = {
  name: "MOTO Mayhem Rodeo",
  tagline: "Ride Hard • Cause Mayhem • Have Fun",
  location: "Ed Hughes Memorial Arena",
  city: "Ione, CA",
  date: "January 30, 2027",
  dateISO: "2027-01-30T09:00:00-08:00",
  // AMA rule: a rider's age on January 1 of the event year sets their classes.
  // The server checks the same date (AGE_CUTOFF in backend/server.py).
  ageCutoff: "January 1, 2027",
  ageCutoffShort: "Jan 1, 2027",
  price: 100,
  email: "MotoMayhemRodeo@yahoo.com",
  // Not announced yet for January 30. Set it (e.g. "January 18, 2027") and the
  // banner, register page, rules and FAQ show it again.
  regDeadline: null,
  facebook: "https://www.facebook.com/profile.php?id=61590379212637",
};

export const SCHEDULE = [
  { time: "9:00 AM", label: "Check In", note: "Bike & gear check booth open" },
  { time: "10:00 AM", label: "Safety Meeting", note: "All riders must attend" },
  { time: "10:30 AM", label: "Warm-Up", note: "Get loose, learn the course" },
  { time: "12:00 PM", label: "Ride", note: "Mayhem begins" },
];

export const EVENTS = [
  {
    num: "01",
    name: "Barrels",
    desc: "Weave the drums, hold your line, and pin it on the straight. Precision and speed.",
    accent: "yellow",
  },
  {
    num: "02",
    name: "Pole Whipping",
    desc: "Cut it tight around the poles. Every tenth of a second counts.",
    accent: "pink",
  },
  {
    num: "03",
    name: "Single Stake",
    desc: "One stake. One line. Rail it and get gone. The purest test of throttle control.",
    accent: "cyan",
  },
];

// Every class is one entry at EVENT.price. `min`/`max` are the rider's age on
// EVENT.ageCutoff. The name a registration stores is `${cc} ${label} (${age})`
// (see classLabel in lib/roster.js); the server accepts exactly those names
// (CLASS_ORDER in backend/server.py), so change both together.
export const CLASSES = [
  { id: "50cc-peewee", group: "moto", cc: "50cc", label: "Pee-Wee", age: "3–5 yrs", min: 3, max: 5, note: "Parent must be present in arena", accent: "yellow" },
  { id: "50cc-68", group: "moto", cc: "50cc", label: "Young Buck", age: "6–8 yrs", min: 6, max: 8, note: "", accent: "yellow" },
  { id: "65cc-79", group: "moto", cc: "65cc", label: "Dirt Rebel", age: "7–9 yrs", min: 7, max: 9, note: "", accent: "cyan" },
  { id: "65cc-1012", group: "moto", cc: "65cc", label: "Outlaw", age: "10–12 yrs", min: 10, max: 12, note: "", accent: "cyan" },
  { id: "85cc-913", group: "moto", cc: "85cc", label: "Havoc", age: "9–13 yrs", min: 9, max: 13, note: "", accent: "pink" },
  { id: "110cc-open", group: "moto", cc: "110cc", label: "Renegade", age: "13 & Under", min: 0, max: 13, note: "", accent: "yellow" },
  { id: "teen", group: "moto", cc: "TEEN", label: "Next Gen", age: "13–17 yrs", min: 13, max: 17, note: "Open cc", accent: "cyan" },
  { id: "adult", group: "moto", cc: "ADULT", label: "Hellraiser", age: "18 & Over", min: 18, max: 200, note: "Open cc · 1st place cash prize", accent: "pink" },
  { id: "ebike-12", group: "ebike", cc: '12"', label: "eBike", age: "3–5 yrs", min: 3, max: 5, note: "", accent: "cyan" },
  { id: "ebike-16", group: "ebike", cc: '16"', label: "eBike", age: "6–9 yrs", min: 6, max: 9, note: "", accent: "pink" },
  { id: "ebike-1820", group: "ebike", cc: '18"–20"', label: "eBike", age: "9–12 yrs", min: 9, max: 12, note: "", accent: "yellow" },
];

export const MOTO_CLASSES = CLASSES.filter((c) => c.group === "moto");
export const EBIKE_CLASSES = CLASSES.filter((c) => c.group === "ebike");

// The team event: one entry is two people, and it has its own price. Shaped
// like a class so it is stored, priced and rostered the same way.
export const WRANGLER = {
  id: "ranch-wrangler",
  group: "team",
  cc: "Ranch Wrangler",
  label: "Racing",
  name: "Ranch Wrangler Racing",
  age: "18 & Over",
  min: 18,
  max: 200,
  price: 50,
  teamSize: 2,
  note: "Cash prize for the winning team",
  accent: "pink",
};

// Everything a rider can enter, in roster order.
export const ENTRIES = [...CLASSES, WRANGLER];
export const entryPrice = (c) => c.price ?? EVENT.price;

// Added once to every rider registration at checkout, whatever the classes.
// The server charges the same (REGISTRATION_FEES in backend/server.py).
export const REGISTRATION_FEES = [
  { id: "office", label: "Office fee", price: 5 },
  { id: "medical", label: "Medical standby fee", price: 10 },
];
export const feesTotal = REGISTRATION_FEES.reduce((sum, f) => sum + f.price, 0);

// Sponsor levels. The server sets the real prices (SPONSOR_PRICES in
// backend/server.py); `id` is what a sponsorship is stored under.
export const SPONSOR_TIERS = [
  { id: "Mayhem Unleashed", slug: "mayhem-unleashed", price: 500, accent: "yellow", perks: ["Custom banner", "Hat", "Shirt"] },
  { id: "Full Throttle", slug: "full-throttle", price: 250, accent: "cyan", perks: ["Custom banner", "Hat"] },
  { id: "Revved Up", slug: "revved-up", price: 150, accent: "pink", perks: ["Custom banner"] },
];
// What every level above gets.
export const SPONSOR_PERKS = ["Social media shoutout", "Website advertisement", "Announcement during the event"];



// To add a sponsor logo: drop the image in `frontend/public/images/sponsors/`
// and set that sponsor's `logo` to e.g. "/images/sponsors/golds-bakery.png".
// Leave `logo` empty to keep the current text-only card.
// `season` is the event a sponsor backed: SPONSOR_SEASON is this one, and any
// other season is listed under its own heading as past sponsors.
export const SPONSOR_SEASON = "January 2027";
export const SPONSORS = [
  {
    id: "golds-bakery",
    name: "Gold's Bakery",
    season: "Summer 2026",
    tier: "Champion Buckle Sponsor",
    accent: "yellow",
    note: "110cc 12 & Under Champion Buckle",
    category: "Bakery",
    location: "Ione, CA",
    website: "https://www.goldsbakery.com",
    logo: "/images/sponsors/golds-bakery.webp",
    teaser: "Hometown Ione bakery putting up the 110cc Champion Buckle.",
    blurb:
      "A hometown bakery on Main Street in Ione, baking fresh sourdough, cinnamon rolls, cookies and seasonal treats for all of Amador County. Gold's Bakery steps up as our Champion Buckle Sponsor — putting up the buckle for the 110cc 12 & Under class champion. Find them at (209) 790-9551 or goldsbakery.ioneca@gmail.com.",
  },
  {
    id: "solomon-livestock",
    name: "Solomon Livestock",
    season: "Summer 2026",
    tier: "Champion Buckle Sponsor",
    accent: "cyan",
    note: "50cc Ages 7–8 Championship Buckle",
    category: "Livestock",
    location: "Amador County, CA",
    website: "",
    logo: "/images/sponsors/solomon-livestock.webp",
    teaser: "Backing the 50cc Ages 7–8 Championship Buckle.",
    blurb:
      "A local livestock outfit investing in the youth and moto-western community of Amador County. Solomon Livestock puts up the championship buckle for the 50cc Ages 7–8 class, giving the youngest riders something to chase.",
  },
  {
    id: "milovina-construction",
    name: "Milovina Construction",
    season: "Summer 2026",
    tier: "Champion Buckle Sponsor",
    accent: "pink",
    note: "65cc Ages 7–9 Champion Buckle",
    category: "Construction",
    location: "Amador County, CA",
    website: "",
    logo: "/images/sponsors/milovina-construction.webp",
    teaser: "Building more than projects — backing the 65cc Ages 7–9 Buckle.",
    blurb:
      "A local construction outfit putting up the 65cc Ages 7–9 Champion Buckle. Milovina Construction is also behind the scenes of Moto Mayhem Rodeo itself — big projects or quality craftsmanship, they're building opportunities for our future riders.",
  },
  {
    id: "death-rattle-taxidermy",
    name: "Death Rattle Taxidermy",
    season: "Summer 2026",
    tier: "Champion Buckle Sponsor",
    accent: "cyan",
    note: "65cc Ages 10–12 Champion Buckle",
    category: "Taxidermy",
    location: "Amador County, CA",
    website: "https://deathrattletaxidermy.com",
    logo: "/images/sponsors/death-rattle-taxidermy.webp",
    teaser: "Preserving the outdoors — backing the 65cc Ages 10–12 Buckle.",
    blurb:
      "Full-service taxidermy studio in Amador County — mounts, rugs, tanning, skull work and custom bone carving for big game, birds and fish. Death Rattle Taxidermy sponsors the 65cc Ages 10–12 Champion Buckle. Reach them at (209) 257-8170 or Info@deathrattletaxidermy.com.",
  },
  {
    id: "gold-and-sons-trucking",
    name: "Gold & Sons Trucking & Ready Mix",
    season: "Summer 2026",
    tier: "Champion Buckle Sponsor",
    accent: "yellow",
    note: "85cc Ages 8–10 Champion Buckle",
    category: "Trucking & Ready Mix",
    location: "Ione, CA",
    website: "https://goldandsonstrucking.com",
    logo: "/images/sponsors/gold-and-sons-trucking.webp",
    teaser: "Hauling the loads, backing the 85cc Ages 8–10 Buckle.",
    blurb:
      "A certified Disabled Veteran Business Enterprise trucking outfit and locally owned ready-mix concrete supplier serving Ione and Amador County since 2000. Gold & Sons puts up the 85cc Ages 8–10 Champion Buckle. Trucking: (209) 274-4365 · Ready Mix: (209) 274-0150.",
  },
  {
    id: "tommys-garage",
    name: "Tommy's Garage",
    season: "Summer 2026",
    tier: "Champion Buckle Sponsor",
    accent: "pink",
    note: "85cc Ages 11–12 Champion Buckle",
    category: "Auto Repair",
    location: "Ione, CA",
    website: "",
    logo: "/images/sponsors/tommys-garage.webp",
    teaser: "Keeping engines strong, backing the 85cc Ages 11–12 Buckle.",
    blurb:
      "A full-service, NAPA AutoCare–affiliated repair shop at 340 Preston Ave in Ione, known for honest, thorough work at a fair price. Tommy's Garage sponsors the 85cc Ages 11–12 Champion Buckle. Call (209) 274-0605.",
  },
  {
    id: "cheatham-equine-barrel-racing",
    name: "Cheatham Equine Barrel Racing Association",
    season: "Summer 2026",
    tier: "Champion Buckle Sponsor",
    accent: "cyan",
    note: "50cc Ages 4–6 Championship Buckle",
    category: "Barrel Racing Association",
    location: "Amador County, CA",
    website: "",
    logo: "/images/sponsors/cheatham-equine-barrel-racing.webp",
    teaser: "Backing our youngest riders' 50cc Ages 4–6 Buckle.",
    blurb:
      "A local barrel racing association helping launch our youngest riders. CEBRA puts up the championship buckle for the 50cc Ages 4–6 class, giving pee-wee riders a shot at their first title.",
  },
  {
    id: "halls-electric",
    name: "Hall's Electric",
    season: "Summer 2026",
    tier: "Event Sponsor",
    accent: "yellow",
    note: "",
    category: "Electrical Contractor",
    location: "Jackson, CA",
    website: "https://www.hallselectric.com",
    logo: "/images/sponsors/halls-electric.webp",
    teaser: "Certified Generac dealer powering up Moto Mayhem.",
    blurb:
      "Commercial and residential electrical contractor at 842 Hwy 88 in Jackson, and a certified Generac dealer for home standby and commercial generators. Run by Mike & Pam Hall. Call (209) 257-1779 or email mike@hallselectric.com.",
  },
  {
    id: "n6-llc-general-engineering",
    name: "N6 LLC General Engineering",
    season: "Summer 2026",
    tier: "Event Sponsor",
    accent: "pink",
    note: "",
    category: "General Engineering",
    location: "Pine Grove, CA",
    website: "",
    logo: "/images/sponsors/n6-llc-general-engineering.webp",
    teaser: "Strong foundations, Lic #1088724.",
    blurb:
      "Licensed general engineering contractor based in Pine Grove (Lic #1088724), handling everything from the ground up. N6 LLC backs Moto Mayhem Rodeo just like they build — strong foundations for the community. Call (209) 996-2073.",
  },
  {
    id: "don-luis",
    name: "Don Luis Mexican Restaurant",
    season: "Summer 2026",
    tier: "Event Sponsor",
    accent: "cyan",
    note: "",
    category: "Restaurant",
    location: "Ione, CA",
    website: "https://donluismexicanrestaurantca.com",
    logo: "/images/sponsors/don-luis.webp",
    teaser: "Authentic Mexican-American cuisine in Ione since 2004.",
    blurb:
      "Ione's hometown Mexican-American kitchen at 21 W Main St, serving enchiladas, tacos, chiles rellenos and carne asada since 2004. Don Luis invests right back into the community it feeds. Call (209) 437-6683.",
  },
  {
    id: "rb-hauling",
    name: "RB Hauling",
    season: "Summer 2026",
    tier: "Event Sponsor",
    accent: "yellow",
    note: "",
    category: "Livestock Hauling",
    location: "Ione, CA",
    website: "",
    logo: "/images/sponsors/rb-hauling.webp",
    teaser: "Dependable livestock hauling for Amador County ranchers.",
    blurb:
      "Serving Amador County's agricultural community with dependable livestock hauling and deceased livestock removal, working with local vets for same-day service. RB Hauling is proud to back the next generation of riders. Call (209) 986-2099.",
  },
  {
    id: "dunlop-family-furniture",
    name: "Dunlop Family Furniture & Mattress",
    season: "Summer 2026",
    tier: "Event Sponsor",
    accent: "pink",
    note: "",
    category: "Furniture & Mattress",
    location: "Jackson, CA",
    website: "https://www.dunlopfamilyfurniture.com",
    logo: "/images/sponsors/dunlop-family-furniture.webp",
    teaser: "Local and affordable since 1997.",
    blurb:
      "A locally owned family furniture and mattress store serving Jackson, Ione and Sutter Creek since 1997 — quality furniture, comfortable mattresses, and real customer service. Open daily. Call (209) 223-2220.",
  },
];

export const getSponsor = (id) => SPONSORS.find((s) => s.id === id);
export const CURRENT_SPONSORS = SPONSORS.filter((s) => s.season === SPONSOR_SEASON);
// Past sponsors by season, newest first in the order the list gives them.
export const PAST_SPONSOR_SEASONS = [...new Set(SPONSORS.filter((s) => s.season !== SPONSOR_SEASON).map((s) => s.season))].map(
  (season) => ({ season, sponsors: SPONSORS.filter((s) => s.season === season) })
);

export const IMAGES = {
  hero: "https://images.unsplash.com/photo-1637431155699-8b379d496434?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjA1NDh8MHwxfHNlYXJjaHwzfHxtb3RvY3Jvc3MlMjByYWNlJTIwZGlydCUyMGp1bXB8ZW58MHx8fHwxNzg0NTY3MjY4fDA&ixlib=rb-4.1.0&q=85",
  event: "https://images.pexels.com/photos/144113/pexels-photo-144113.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940",
  kids: "https://images.pexels.com/photos/33639182/pexels-photo-33639182.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940",
  checker: "https://images.unsplash.com/photo-1703929755159-a1a8835a0536?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NDk1Nzh8MHwxfHNlYXJjaHwxfHxjaGVja2VyZWQlMjBmbGFnJTIwcmFjaW5nJTIwdGV4dHVyZXxlbnwwfHx8fDE3ODQ1NjcyNjh8MA&ixlib=rb-4.1.0&q=85",
};

// Event flyers shown in "The Poster Drop" gallery on the home page.
// To add more: drop images in `frontend/public/images/flyers/` and add
// their paths (e.g. "/images/flyers/2026-main.webp") to this list.
export const FLYERS = [
  "/images/flyers/main-event-flyer.webp",
  "/images/flyers/moto-mayhem-month.webp",
  "/images/flyers/10-days-to-go.webp",
  "/images/flyers/7-days-to-go.webp",
  "/images/flyers/5-days-to-go.webp",
];

export const accentClass = {
  yellow: "text-brand-yellow",
  pink: "text-brand-pink",
  cyan: "text-brand-cyan",
};
export const accentBorder = {
  yellow: "hover:border-brand-yellow",
  pink: "hover:border-brand-pink",
  cyan: "hover:border-brand-cyan",
};

export const MEMORIAL = {
  name: "Donny Tillery",
  number: "26s",
  born: "Jan 26, 1972",
  died: "Nov 20, 2022",
  image: "/images/memorial-donny-tillery.webp",
  lines: ["Forever in our hearts.", "Forever on the track.", "Never forgotten."],
  quote: "Some ride for fun, others ride for life. You rode with your soul.",
};
