import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ArrowRight, Check, Lock, TriangleAlert, Users } from "lucide-react";
import { Reveal } from "@/components/motion";
import Kicker from "@/components/Kicker";
import Agreements, { RULES, agreementsPayload, agreementsStatus, emptyAgreements } from "@/components/Agreements";
import api, { formatApiErrorDetail } from "@/lib/api";
import { classLabel } from "@/lib/roster";
import { EBIKE_CLASSES, ENTRIES, EVENT, MOTO_CLASSES, REGISTRATION_FEES, WRANGLER, accentClass, entryPrice, feesTotal } from "@/data/rodeo";

const empty = {
  rider_name: "",
  date_of_birth: "",
  age: "",
  parent_guardian: "",
  email: "",
  phone: "",
  emergency_name: "",
  emergency_relationship: "",
  emergency_phone: "",
  teammate_name: "",
  teammate_date_of_birth: "",
};

const entryOf = (id) => ENTRIES.find((x) => x.id === id);

function ClassButton({ c, active, onToggle }) {
  return (
    <button
      type="button"
      data-testid={`class-option-${c.id}`}
      aria-pressed={active}
      onClick={() => onToggle(c.id)}
      className={`text-left border-2 p-5 transition-colors ${
        active ? "border-brand-yellow bg-brand-yellow/10" : "border-ink-800 bg-black hover:border-brand-cyan"
      }`}
    >
      <div className="flex items-center justify-between">
        <span className={`font-mono font-extrabold text-2xl ${accentClass[c.accent]}`}>{c.cc}</span>
        <span className={`w-6 h-6 border-2 flex items-center justify-center ${active ? "border-brand-yellow bg-brand-yellow" : "border-ink-800"}`}>
          {active && <Check size={16} className="text-black" />}
        </span>
      </div>
      <p className="font-anton uppercase text-lg mt-3 leading-none">{c.label}</p>
      <p className="font-mono text-xs text-zinc-500 mt-1">Ages {c.age}</p>
      {c.note && <p className="font-mono text-[11px] uppercase tracking-wide text-brand-pink mt-2">{c.note}</p>}
    </button>
  );
}

function GroupHead({ children, price }) {
  return (
    <div className="flex items-baseline justify-between gap-4 mb-3 mt-8 first:mt-0">
      <h3 className="font-anton uppercase text-xl tracking-wide text-white">{children}</h3>
      <span className="font-mono text-sm text-brand-yellow">{price}</span>
    </div>
  );
}

function Done({ ok, children }) {
  return (
    <li className={`flex items-center gap-2 font-mono text-xs ${ok ? "text-zinc-300" : "text-zinc-600"}`}>
      <span className={`w-4 h-4 border-2 flex items-center justify-center shrink-0 ${ok ? "border-brand-cyan bg-brand-cyan" : "border-ink-800"}`}>
        {ok && <Check size={11} className="text-black" strokeWidth={4} />}
      </span>
      {children}
    </li>
  );
}

export default function Register() {
  const [form, setForm] = useState(empty);
  const [selected, setSelected] = useState([]);
  const [signed, setSigned] = useState(emptyAgreements);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const picked = ENTRIES.filter((c) => selected.includes(c.id));
  // The entries, plus the fees every registration pays once at checkout.
  const total = picked.length ? picked.reduce((sum, c) => sum + entryPrice(c), 0) + feesTotal : 0;
  const team = selected.includes(WRANGLER.id);
  const age = /^\d{1,2}$/.test(form.age.trim()) ? Number(form.age) : null;
  const minor = age !== null && age < 18;
  // Under 18, the parent or guardian is the one who signs.
  const signerName = minor ? form.parent_guardian : form.rider_name;
  const status = agreementsStatus(signed, signerName, team, form.teammate_name);
  // Classes whose age range the rider's age (on the cutoff date) falls outside.
  const outside = age === null ? [] : picked.filter((c) => age < c.min || age > c.max);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const field = "w-full bg-black border-2 border-ink-800 px-4 py-3 text-white font-mono focus:border-brand-cyan focus:outline-none focus:ring-2 focus:ring-brand-pink transition-colors placeholder:text-zinc-600";
  const labelCls = "font-mono uppercase text-xs tracking-widest text-zinc-400 block mb-2";

  const toggleClass = (id) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  // Says what is missing and scrolls to it. Returns true when there is a gap.
  const missing = (message, sectionId) => {
    toast.error(message);
    document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    return true;
  };

  const submit = async (e) => {
    e.preventDefault();
    if (selected.length < 1 && missing("Select at least one class to enter.", "step-classes")) return;
    if (team) {
      if (age !== null && age < 18 && missing("Ranch Wrangler Racing is for riders 18 and older.", "step-classes")) return;
      if ((!form.teammate_name.trim() || !form.teammate_date_of_birth.trim()) &&
        missing("Add your Ranch Wrangler teammate's name and date of birth.", "step-teammate")) return;
    }
    if (!signerName.trim() && missing(minor ? "Add the parent or guardian's name: they sign for the rider." : "Add the rider's name before signing.", "step-rider")) return;
    if (!status.waiver && missing("Sign the liability waiver.", "step-sign")) return;
    if (!status.allInitialed && missing(`Initial every rule (${status.initialed} of ${RULES.length} done).`, "step-sign")) return;
    if (!status.rules && missing("Sign the rules and regulations.", "step-sign")) return;
    setLoading(true);
    try {
      const { teammate_name, teammate_date_of_birth, ...rider } = form;
      const payload = {
        ...rider,
        ...(team ? { teammate_name, teammate_date_of_birth } : {}),
        classes: picked.map(classLabel),
        payment_method: "paypal",
        agreements: agreementsPayload(signed, team, teammate_name),
      };
      const { data } = await api.post("/registrations", payload);
      // The entry only counts once it's paid: on to the payment page.
      navigate(`/register/pay/${data.checkout_token}`);
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail) || err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div data-testid="register-page">
      <section className="pt-36 sm:pt-44 pb-14 bg-black border-b-2 border-ink-800">
        <div className="max-w-[1400px] mx-auto px-5 sm:px-8">
          <Reveal>
            <Kicker color="yellow">Rider Registration</Kicker>
            <h1 className="font-display uppercase text-6xl sm:text-8xl leading-[0.85]">
              Lock Your <span className="text-brand-pink">Spot</span>
            </h1>
            <p className="text-zinc-400 text-lg mt-6 max-w-2xl">
              ${EVENT.price} per class · 3 events (Barrels · Poles · Single Stake). {WRANGLER.name} is $
              {WRANGLER.price} per team of two.
              {EVENT.regDeadline ? ` Pre-registration due ${EVENT.regDeadline}.` : ` Race day is ${EVENT.date}.`}
            </p>
          </Reveal>
        </div>
      </section>

      <section className="py-16 bg-ink-900">
        <form onSubmit={submit} data-testid="register-form" className="max-w-[1400px] mx-auto px-5 sm:px-8 grid lg:grid-cols-3 gap-8">
          {/* LEFT: form */}
          <div className="lg:col-span-2 space-y-12">
            {/* classes */}
            <div id="step-classes" className="scroll-mt-28">
              <h2 className="font-display uppercase text-3xl mb-6">1. Choose Classes</h2>
              <div data-testid="class-selector">
                <GroupHead price={`$${EVENT.price} per class`}>Moto classes</GroupHead>
                <div className="grid sm:grid-cols-2 gap-px">
                  {MOTO_CLASSES.map((c) => (
                    <ClassButton key={c.id} c={c} active={selected.includes(c.id)} onToggle={toggleClass} />
                  ))}
                </div>

                <GroupHead price={`$${EVENT.price} per class`}>eBike classes</GroupHead>
                <div className="grid sm:grid-cols-3 gap-px">
                  {EBIKE_CLASSES.map((c) => (
                    <ClassButton key={c.id} c={c} active={selected.includes(c.id)} onToggle={toggleClass} />
                  ))}
                </div>

                <GroupHead price={`$${WRANGLER.price} per team`}>Team event</GroupHead>
                <button
                  type="button"
                  data-testid={`class-option-${WRANGLER.id}`}
                  aria-pressed={team}
                  onClick={() => toggleClass(WRANGLER.id)}
                  className={`w-full text-left border-2 p-5 sm:p-6 transition-colors ${
                    team ? "border-brand-pink bg-brand-pink/10" : "border-ink-800 bg-black hover:border-brand-pink"
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-4">
                      <Users className="text-brand-pink shrink-0 mt-1" size={30} />
                      <div>
                        <p className="font-display uppercase text-3xl leading-none">{WRANGLER.name}</p>
                        <p className="font-mono text-sm text-zinc-400 mt-2">
                          {WRANGLER.teamSize} participants per entry · {WRANGLER.age} only
                        </p>
                        <p className="font-mono text-[11px] uppercase tracking-wide text-brand-pink mt-2">{WRANGLER.note}</p>
                      </div>
                    </div>
                    <span className={`w-6 h-6 border-2 flex items-center justify-center shrink-0 ${team ? "border-brand-pink bg-brand-pink" : "border-ink-800"}`}>
                      {team && <Check size={16} className="text-white" />}
                    </span>
                  </div>
                </button>
              </div>
            </div>

            {/* rider info */}
            <div id="step-rider" className="scroll-mt-28">
              <h2 className="font-display uppercase text-3xl mb-6">2. Rider Info</h2>
              <div className="grid sm:grid-cols-2 gap-5">
                <div>
                  <label htmlFor="rider-name" className={labelCls}>Rider Name</label>
                  <input id="rider-name" data-testid="rider-name" autoComplete="name" required value={form.rider_name} onChange={set("rider_name")} className={field} placeholder="Rider full name" />
                </div>
                <div>
                  <label htmlFor="rider-dob" className={labelCls}>Date of Birth</label>
                  <input id="rider-dob" data-testid="rider-dob" autoComplete="bday" required value={form.date_of_birth} onChange={set("date_of_birth")} className={field} placeholder="MM/DD/YYYY" />
                </div>
                <div>
                  <label htmlFor="rider-age" className={labelCls}>Age (as of {EVENT.ageCutoffShort})</label>
                  <input id="rider-age" data-testid="rider-age" inputMode="numeric" required value={form.age} onChange={set("age")} className={field} placeholder="e.g. 9" />
                </div>
                <div>
                  <label htmlFor="parent-guardian" className={labelCls}>Parent / Guardian</label>
                  <input id="parent-guardian" data-testid="parent-guardian" autoComplete="name" value={form.parent_guardian} onChange={set("parent_guardian")} className={field} placeholder="If rider is a minor" />
                </div>
                <div>
                  <label htmlFor="rider-email" className={labelCls}>Email</label>
                  <input id="rider-email" data-testid="rider-email" type="email" autoComplete="email" required value={form.email} onChange={set("email")} className={field} placeholder="you@email.com" />
                </div>
                <div>
                  <label htmlFor="rider-phone" className={labelCls}>Phone</label>
                  <input id="rider-phone" data-testid="rider-phone" type="tel" autoComplete="tel" required value={form.phone} onChange={set("phone")} className={field} placeholder="(000) 000-0000" />
                </div>
              </div>
            </div>

            {/* teammate: only for the team event */}
            {team && (
              <div id="step-teammate" className="scroll-mt-28 border-2 border-brand-pink bg-brand-pink/5 p-6" data-testid="teammate-fields">
                <h2 className="font-display uppercase text-2xl mb-2">Ranch Wrangler Teammate</h2>
                <p className="font-mono text-sm text-zinc-400 mb-5">
                  One entry covers both of you. Both teammates must be 18 or older as of {EVENT.ageCutoffShort}.
                </p>
                <div className="grid sm:grid-cols-2 gap-5">
                  <div>
                    <label htmlFor="teammate-name" className={labelCls}>Teammate Name</label>
                    <input id="teammate-name" data-testid="teammate-name" value={form.teammate_name} onChange={set("teammate_name")} className={field} placeholder="Teammate full name" />
                  </div>
                  <div>
                    <label htmlFor="teammate-dob" className={labelCls}>Teammate Date of Birth</label>
                    <input id="teammate-dob" data-testid="teammate-dob" value={form.teammate_date_of_birth} onChange={set("teammate_date_of_birth")} className={field} placeholder="MM/DD/YYYY" />
                  </div>
                </div>
              </div>
            )}

            {/* emergency */}
            <div>
              <h2 className="font-display uppercase text-3xl mb-6">3. Emergency Contact</h2>
              <div className="grid sm:grid-cols-3 gap-5">
                <div>
                  <label htmlFor="emergency-name" className={labelCls}>Name</label>
                  <input id="emergency-name" data-testid="emergency-name" autoComplete="name" required value={form.emergency_name} onChange={set("emergency_name")} className={field} placeholder="Contact name" />
                </div>
                <div>
                  <label htmlFor="emergency-relationship" className={labelCls}>Relationship</label>
                  <input id="emergency-relationship" data-testid="emergency-relationship" required value={form.emergency_relationship} onChange={set("emergency_relationship")} className={field} placeholder="e.g. Parent" />
                </div>
                <div>
                  <label htmlFor="emergency-phone" className={labelCls}>Phone</label>
                  <input id="emergency-phone" data-testid="emergency-phone" type="tel" autoComplete="tel" required value={form.emergency_phone} onChange={set("emergency_phone")} className={field} placeholder="(000) 000-0000" />
                </div>
              </div>
            </div>

            {/* waiver + rules */}
            <div id="step-sign" className="scroll-mt-28">
              <h2 className="font-display uppercase text-3xl mb-6">4. Sign the Waiver &amp; Rules</h2>
              <Agreements
                value={signed}
                onChange={setSigned}
                signerName={signerName}
                minor={minor}
                riderName={form.rider_name}
                team={team}
                teammateName={form.teammate_name}
              />
            </div>

            {/* payment method */}
            <div>
              <h2 className="font-display uppercase text-3xl mb-6">5. Payment</h2>
              <div className="border-2 border-brand-yellow bg-brand-yellow/5 p-6" data-testid="pay-online">
                <Lock className="text-brand-pink mb-3" size={28} />
                <p className="font-anton uppercase text-xl leading-none">Pay online: Venmo, PayPal or card</p>
                <p className="font-mono text-sm text-zinc-400 mt-3 leading-relaxed">
                  Next you'll pay your{" "}
                  <span className="text-brand-yellow font-bold">{total ? `$${total} total` : "entry fees"}</span> securely through
                  PayPal, with Venmo, PayPal or a debit/credit card. Your spot is registered the moment
                  the payment goes through, and we'll email your confirmation.
                </p>
                <div className="flex flex-wrap gap-2 mt-4">
                  {["Venmo", "PayPal", "Card"].map((m) => (
                    <span key={m} className="font-mono uppercase text-[10px] tracking-widest border border-ink-800 bg-black px-2.5 py-1 text-zinc-300">{m}</span>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: summary */}
          <div className="lg:col-span-1">
            <div className="lg:sticky lg:top-28 border-2 border-brand-yellow bg-black p-8" data-testid="order-summary">
              <Kicker color="cyan" className="mb-6">Entry Summary</Kicker>
              <div className="space-y-3 mb-6 min-h-[60px]">
                {picked.length === 0 ? (
                  <p className="text-zinc-600 font-mono text-sm">No classes selected yet.</p>
                ) : (
                  picked.map((c) => (
                    <div key={c.id} className="flex justify-between gap-3 text-sm border-b border-ink-800 pb-2">
                      <span className="text-zinc-300">
                        {c.cc} {c.label}
                        {c.id === WRANGLER.id && <span className="block font-mono text-[11px] text-zinc-500">Team of {WRANGLER.teamSize}</span>}
                      </span>
                      <span className="font-mono text-brand-yellow">${entryPrice(c)}</span>
                    </div>
                  ))
                )}
                {picked.length > 0 &&
                  REGISTRATION_FEES.map((f) => (
                    <div key={f.id} className="flex justify-between gap-3 text-sm border-b border-ink-800 pb-2" data-testid={`fee-${f.id}`}>
                      <span className="text-zinc-400">{f.label}</span>
                      <span className="font-mono text-brand-yellow">${f.price}</span>
                    </div>
                  ))}
              </div>
              {outside.length > 0 && (
                <div className="flex items-start gap-2 border-2 border-brand-pink/70 p-3 mb-6" data-testid="age-warning" role="status">
                  <TriangleAlert size={16} className="text-brand-pink shrink-0 mt-0.5" />
                  <p className="font-mono text-xs text-zinc-300 leading-relaxed">
                    {outside.map((c) => `${c.cc} ${c.label} is for ages ${c.age}`).join("; ")}. This rider is {age} as of{" "}
                    {EVENT.ageCutoffShort}.
                  </p>
                </div>
              )}
              <div className="flex justify-between items-end border-t-2 border-ink-800 pt-5">
                <span className="font-mono uppercase text-xs tracking-widest text-zinc-400">
                  Total ({picked.length} {picked.length === 1 ? "entry" : "entries"})
                </span>
                <span className="font-mono font-extrabold text-4xl text-brand-yellow" data-testid="total-amount">${total}</span>
              </div>
              <ul className="space-y-2 mt-6" data-testid="register-checklist" aria-label="Before you pay">
                <Done ok={picked.length > 0}>Classes picked</Done>
                <Done ok={status.waiver}>Waiver signed</Done>
                <Done ok={status.allInitialed}>Rules initialed ({status.initialed}/{RULES.length})</Done>
                <Done ok={status.rules}>Rules signed</Done>
              </ul>
              <button
                type="submit"
                data-testid="register-submit"
                disabled={loading}
                className="w-full mt-8 inline-flex items-center justify-center gap-3 font-anton uppercase tracking-widest text-lg px-6 py-4 bg-brand-yellow text-black hover:bg-brand-cyan transition-colors shadow-[5px_5px_0px_#ec4899] disabled:opacity-50"
              >
                {loading ? "One sec…" : "Continue to payment"}
                <ArrowRight size={20} />
              </button>
              <p className="font-mono text-[10px] text-zinc-600 mt-4 text-center uppercase tracking-widest">
                All riders must wear a helmet + proper gear
              </p>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
