import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ArrowRight, Check, Handshake, Lock, Megaphone } from "lucide-react";
import { Reveal } from "@/components/motion";
import Kicker from "@/components/Kicker";
import api, { formatApiErrorDetail } from "@/lib/api";
import { SPONSOR_PERKS, SPONSOR_TIERS } from "@/data/rodeo";

const TONE = {
  yellow: { border: "border-brand-yellow", text: "text-brand-yellow" },
  cyan: { border: "border-brand-cyan", text: "text-brand-cyan" },
  pink: { border: "border-brand-pink", text: "text-brand-pink" },
};
// Prices are set by the server too; these are for display.
const TIERS = [
  ...SPONSOR_TIERS.map((t) => ({ ...t, name: t.id, accent: TONE[t.accent].border, text: TONE[t.accent].text })),
  { id: "Custom amount", slug: "custom", name: "Custom Donation", price: null, accent: "border-zinc-300", text: "text-zinc-200", perks: [], blurb: "Back the riders with any amount you choose." },
];
const CUSTOM_MIN = 25;
const CUSTOM_MAX = 10000;
const usd = (n) => "$" + Number(n).toLocaleString("en-US");

const empty = {
  business_name: "",
  contact_name: "",
  email: "",
  phone: "",
  tier: SPONSOR_TIERS[0].id,
  amount: "",
  message: "",
};

export default function BecomeSponsor() {
  const [form, setForm] = useState(empty);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const custom = form.tier === "Custom amount";
  const tier = TIERS.find((t) => t.id === form.tier);
  const amountNum = Number(form.amount);
  const total = custom ? (Number.isFinite(amountNum) && amountNum > 0 ? Math.floor(amountNum) : 0) : tier.price;

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const field =
    "w-full bg-black border-2 border-ink-800 px-4 py-3 text-white font-mono focus:border-brand-cyan focus:outline-none focus:ring-2 focus:ring-brand-pink transition-colors placeholder:text-zinc-600";
  const labelCls =
    "font-mono uppercase text-xs tracking-widest text-zinc-400 block mb-2";

  const submit = async (e) => {
    e.preventDefault();
    if (custom && (!Number.isInteger(amountNum) || amountNum < CUSTOM_MIN || amountNum > CUSTOM_MAX)) {
      toast.error("Enter a whole-dollar amount between " + usd(CUSTOM_MIN) + " and " + usd(CUSTOM_MAX) + ".");
      return;
    }
    setLoading(true);
    try {
      const payload = { ...form };
      if (custom) payload.amount = amountNum;
      else delete payload.amount;
      const { data } = await api.post("/sponsor-inquiry", payload);
      // A sponsorship only counts once it's paid: on to the payment page.
      navigate("/sponsor/pay/" + data.checkout_token);
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail) || err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div data-testid="become-sponsor-page">
      <section className="pt-36 sm:pt-44 pb-14 bg-black border-b-2 border-ink-800">
        <div className="max-w-[1400px] mx-auto px-5 sm:px-8">
          <Reveal>
            <Kicker color="pink">Become A Sponsor</Kicker>
            <h1 className="font-display uppercase text-6xl sm:text-8xl leading-[0.85]">
              Back The <span className="text-brand-yellow">Mayhem</span>
            </h1>
            <p className="text-zinc-400 text-lg mt-6 max-w-2xl">
              Get your business in front of the whole riding community and give young riders the chance
              to compete for a championship buckle. Pick a level, then pay online with Venmo, PayPal or card.
            </p>
          </Reveal>
        </div>
      </section>

      <section className="py-16 bg-ink-900">
        <div className="max-w-[900px] mx-auto px-5 sm:px-8">
          <form onSubmit={submit} data-testid="sponsor-form" className="space-y-8">
            <div className="grid sm:grid-cols-2 gap-5">
              <div>
                <label htmlFor="business_name" className={labelCls}>Business Name</label>
                <input id="business_name" data-testid="sponsor-business" required value={form.business_name} onChange={set("business_name")} className={field} placeholder="Your business" />
              </div>
              <div>
                <label htmlFor="contact_name" className={labelCls}>Contact Name</label>
                <input id="contact_name" data-testid="sponsor-contact-name" autoComplete="name" required value={form.contact_name} onChange={set("contact_name")} className={field} placeholder="Your name" />
              </div>
              <div>
                <label htmlFor="sponsor_email" className={labelCls}>Email</label>
                <input id="sponsor_email" data-testid="sponsor-email" type="email" autoComplete="email" required value={form.email} onChange={set("email")} className={field} placeholder="you@business.com" />
              </div>
              <div>
                <label htmlFor="sponsor_phone" className={labelCls}>Phone</label>
                <input id="sponsor_phone" data-testid="sponsor-phone" type="tel" autoComplete="tel" required value={form.phone} onChange={set("phone")} className={field} placeholder="(000) 000-0000" />
              </div>
              <fieldset className="sm:col-span-2">
                <legend className={labelCls}>Sponsorship Level</legend>
                <div className="grid sm:grid-cols-2 gap-3" data-testid="sponsor-tier">
                  {TIERS.map((t) => {
                    const active = form.tier === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={active}
                        data-testid={"sponsor-tier-" + t.slug}
                        onClick={() => setForm({ ...form, tier: t.id })}
                        className={"relative flex flex-col items-start justify-start text-left border-2 p-5 sm:p-6 transition-colors " + (active ? t.accent + " bg-white/5" : "border-ink-800 bg-black hover:border-zinc-500")}
                      >
                        <span className={"absolute top-4 right-4 w-6 h-6 border-2 flex items-center justify-center " + (active ? "border-brand-yellow bg-brand-yellow" : "border-ink-800")}>
                          {active && <Check size={14} className="text-black" strokeWidth={3} />}
                        </span>
                        <p className={"font-anton uppercase text-2xl sm:text-3xl leading-none pr-9 " + t.text}>{t.name}</p>
                        <p className="font-mono font-extrabold text-4xl mt-3 tabular-nums">{t.price ? usd(t.price) : "Any $"}</p>
                        {t.perks.length > 0 ? (
                          <ul className="mt-4 space-y-1.5">
                            {t.perks.map((perk) => (
                              <li key={perk} className="flex items-center gap-2 text-sm text-zinc-200">
                                <Check size={14} className={"shrink-0 " + t.text} strokeWidth={3} />
                                {perk}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-sm text-zinc-400 mt-4 leading-relaxed">{t.blurb}</p>
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-3 border-2 border-ink-800 bg-black p-5 flex items-start gap-4" data-testid="sponsor-perks">
                  <Megaphone className="text-brand-pink shrink-0" size={24} />
                  <div>
                    <p className="font-mono uppercase text-xs tracking-widest text-zinc-400">
                      All {SPONSOR_TIERS.length} sponsor levels also get
                    </p>
                    <ul className="flex flex-wrap gap-2 mt-3">
                      {SPONSOR_PERKS.map((perk) => (
                        <li key={perk} className="font-mono uppercase text-[11px] tracking-widest border border-brand-yellow/60 text-brand-yellow px-2.5 py-1">
                          {perk}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </fieldset>
              {custom && (
                <div className="sm:col-span-2">
                  <label htmlFor="sponsor_amount" className={labelCls}>Your amount (USD)</label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 font-mono text-brand-cyan text-xl">$</span>
                    <input
                      id="sponsor_amount"
                      data-testid="sponsor-amount"
                      inputMode="numeric"
                      required
                      value={form.amount}
                      onChange={(e) => setForm({ ...form, amount: e.target.value.replace(/[^0-9]/g, "").slice(0, 5) })}
                      className={field + " pl-9 text-xl"}
                      placeholder={CUSTOM_MIN + " – " + CUSTOM_MAX.toLocaleString("en-US")}
                    />
                  </div>
                  <p className="font-mono text-[11px] text-zinc-500 mt-2">Whole dollars, {usd(CUSTOM_MIN)} to {usd(CUSTOM_MAX)}.</p>
                </div>
              )}
              <div className="sm:col-span-2">
                <label htmlFor="sponsor_message" className={labelCls}>Message (optional)</label>
                <textarea id="sponsor_message" data-testid="sponsor-message" rows={5} value={form.message} onChange={set("message")} className={field} placeholder="Tell us how you'd like to support the event." />
              </div>
            </div>

            <div className="flex items-center gap-4 border-2 border-brand-yellow bg-brand-yellow/5 p-6">
              <Handshake className="text-brand-pink shrink-0" size={30} />
              <p className="font-mono text-sm text-zinc-300">
                Next you'll pay securely through PayPal, with Venmo, PayPal or a debit/credit card. Once
                it's paid you're on the board, and we'll follow up personally about your banner, logo and
                shoutout, plus hat and sweatshirt sizes where your level includes them.
              </p>
            </div>

            <button
              type="submit"
              data-testid="sponsor-submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-3 font-anton uppercase tracking-widest text-lg px-6 py-4 bg-brand-yellow text-black hover:bg-brand-cyan transition-colors shadow-[5px_5px_0px_#ec4899] disabled:opacity-50"
            >
              <Lock size={18} />
              {loading ? "One sec…" : total ? "Continue to pay " + usd(total) : "Continue to payment"}
              <ArrowRight size={20} />
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
