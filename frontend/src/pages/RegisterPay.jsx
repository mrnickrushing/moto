import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { ArrowLeft, CalendarDays, Check, Clock, Lock, MapPin, Mail, RotateCcw } from "lucide-react";
import api, { formatApiErrorDetail } from "@/lib/api";
import BrandLockup, { Bolt } from "@/components/BrandLockup";
import { EVENT, REGISTRATION_FEES, WRANGLER } from "@/data/rodeo";
import { paymentLabel } from "@/lib/roster";

const SDK_ID = "paypal-sdk";

// Loads PayPal's checkout script once per client id. The same script shows
// PayPal and Venmo (US buyers, where Venmo offers it). The organizers take
// PayPal and Venmo only, so the debit/credit card button is turned off.
function loadPayPal(clientId) {
  if (window.paypal) return Promise.resolve(window.paypal);
  const existing = document.getElementById(SDK_ID);
  if (existing) {
    return new Promise((resolve, reject) => {
      existing.addEventListener("load", () => resolve(window.paypal));
      existing.addEventListener("error", reject);
    });
  }
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.id = SDK_ID;
    s.src =
      "https://www.paypal.com/sdk/js?" +
      new URLSearchParams({
        "client-id": clientId,
        currency: "USD",
        intent: "capture",
        components: "buttons",
        "enable-funding": "venmo",
        "disable-funding": "paylater,card",
      }).toString();
    s.async = true;
    s.onload = () => resolve(window.paypal);
    s.onerror = reject;
    document.head.appendChild(s);
  });
}

function Steps({ done, sponsor }) {
  const steps = [
    { n: "01", label: sponsor ? "Details" : "Rider info", state: "done" },
    { n: "02", label: "Pay", state: done ? "done" : "now" },
    { n: "03", label: sponsor ? "On the board" : "Ride", state: done ? "now" : "next" },
  ];
  return (
    <ol className="flex items-center justify-center gap-2 sm:gap-4 font-mono uppercase text-[10px] sm:text-xs tracking-[0.2em]" aria-label="Progress">
      {steps.map((s, i) => (
        <li key={s.n} className="flex items-center gap-2 sm:gap-4">
          <span
            className={`flex items-center gap-2 px-3 py-1.5 border-2 ${
              s.state === "done"
                ? "border-brand-cyan text-brand-cyan"
                : s.state === "now"
                ? "border-brand-yellow bg-brand-yellow text-black"
                : "border-ink-800 text-zinc-500"
            }`}
            aria-current={s.state === "now" ? "step" : undefined}
          >
            {s.state === "done" ? <Check size={12} strokeWidth={3} /> : <span>{s.n}</span>}
            {s.label}
          </span>
          {i < steps.length - 1 && <span className="w-4 sm:w-10 h-0.5 bg-ink-800" aria-hidden />}
        </li>
      ))}
    </ol>
  );
}

// The entry as a race ticket: rider, each class at its price, total.
function Ticket({ reg, paid }) {
  const firstClass = (c) => c.replace(/\s*\(.*\)\s*$/, "");
  const ages = (c) => (c.match(/\((.*)\)/) || [])[1] || "";
  // Each entry with the price the server charges for it.
  const lines = reg.lines || (reg.classes || []).map((name) => ({ name, price: EVENT.price }));
  const isTeam = (name) => name.startsWith(WRANGLER.name);
  const isFee = (name) => REGISTRATION_FEES.some((f) => f.label === name);
  return (
    <div className="relative" data-testid="pay-ticket">
      <div className="relative bg-black border-2 border-brand-yellow poster-shadow-pink">
        <div className="checker-band text-brand-yellow/90 h-3" aria-hidden />
        <div className="p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-mono uppercase text-[10px] tracking-[0.3em] text-zinc-500">Rider entry</p>
              <p className="font-display uppercase text-4xl sm:text-5xl leading-[0.9] mt-2 break-words">{reg.rider_name}</p>
            </div>
            {paid ? (
              <span className="shrink-0 -rotate-6 border-4 border-brand-cyan text-brand-cyan font-display uppercase text-2xl px-3 py-1 tracking-wider" data-testid="paid-stamp">
                Paid
              </span>
            ) : (
              <Bolt className="w-12 h-12 shrink-0" />
            )}
          </div>

          <div className="grid grid-cols-2 gap-4 mt-6 font-mono text-xs text-zinc-400">
            <p className="flex items-center gap-2"><CalendarDays size={14} className="text-brand-pink" /> {EVENT.date}</p>
            <p className="flex items-center gap-2"><MapPin size={14} className="text-brand-pink" /> {EVENT.city}</p>
          </div>

          <ul className="mt-6 border-t-2 border-dashed border-ink-800">
            {lines.map(({ name: c, price }) => (
              <li key={c} className="flex items-center justify-between gap-4 py-3 border-b border-ink-800">
                {isFee(c) ? (
                  <span className="font-mono uppercase text-xs tracking-widest text-zinc-400">{c}</span>
                ) : (
                  <span>
                    <span className="font-anton uppercase text-lg leading-none">{firstClass(c)}</span>
                    <span className="block font-mono text-[11px] text-zinc-500 mt-1">
                      Ages {ages(c)}
                      {isTeam(c) && reg.teammate_name ? ` · with ${reg.teammate_name}` : ""}
                    </span>
                  </span>
                )}
                <span className="font-mono text-brand-yellow">${Number(price).toLocaleString("en-US")}</span>
              </li>
            ))}
          </ul>
          {lines.some(({ name }) => !isTeam(name) && !isFee(name)) && (
            <p className="font-mono text-[11px] text-zinc-500 mt-3">
              Each class: Barrels · Pole Whipping · Single Stake
            </p>
          )}

          <div className="flex items-end justify-between mt-6 pt-5 border-t-2 border-ink-800">
            <span className="font-mono uppercase text-xs tracking-widest text-zinc-400">
              Total · {reg.entries} {reg.entries === 1 ? "entry" : "entries"}
            </span>
            <span className="font-mono font-extrabold text-5xl text-brand-yellow tabular-nums" data-testid="pay-total">
              ${Number(reg.total).toLocaleString("en-US")}
            </span>
          </div>
        </div>
        {/* tear-off stub */}
        <div className="relative border-t-2 border-dashed border-brand-yellow/60 px-6 sm:px-8 py-3 flex items-center justify-between font-mono uppercase text-[10px] tracking-[0.25em] text-zinc-500">
          <span className="absolute -left-3 -top-3 w-6 h-6 rounded-full bg-ink-900 border-2 border-brand-yellow" aria-hidden />
          <span className="absolute -right-3 -top-3 w-6 h-6 rounded-full bg-ink-900 border-2 border-brand-yellow" aria-hidden />
          <span>{EVENT.location}</span>
          <span className="text-brand-pink">Ride hard</span>
        </div>
      </div>
    </div>
  );
}

// A sponsorship as a ticket: business, level, amount.
function SponsorTicket({ reg, paid }) {
  return (
    <div className="relative" data-testid="pay-ticket">
      <div className="relative bg-black border-2 border-brand-cyan poster-shadow-pink">
        <div className="checker-band text-brand-cyan/90 h-3" aria-hidden />
        <div className="p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-mono uppercase text-[10px] tracking-[0.3em] text-zinc-500">Official sponsor</p>
              <p className="font-display uppercase text-4xl sm:text-5xl leading-[0.9] mt-2 break-words">{reg.business_name}</p>
              <p className="font-mono text-xs text-zinc-400 mt-3">{reg.contact_name}</p>
            </div>
            {paid ? (
              <span className="shrink-0 -rotate-6 border-4 border-brand-cyan text-brand-cyan font-display uppercase text-2xl px-3 py-1 tracking-wider" data-testid="paid-stamp">
                Paid
              </span>
            ) : (
              <Bolt className="w-12 h-12 shrink-0" />
            )}
          </div>
          <div className="grid grid-cols-2 gap-4 mt-6 font-mono text-xs text-zinc-400">
            <p className="flex items-center gap-2"><CalendarDays size={14} className="text-brand-pink" /> {EVENT.date}</p>
            <p className="flex items-center gap-2"><MapPin size={14} className="text-brand-pink" /> {EVENT.city}</p>
          </div>
          <div className="mt-6 border-t-2 border-dashed border-ink-800 py-4 flex items-center justify-between gap-4">
            <span className="font-anton uppercase text-2xl leading-none">
              {reg.tier === "Custom amount" ? "Custom sponsorship" : reg.tier}
            </span>
            <span className="font-mono text-brand-yellow">${Number(reg.total).toLocaleString("en-US")}</span>
          </div>
          <p className="font-mono text-[11px] text-zinc-500">
            Backs the riders, the arena crew and the champion buckle.
          </p>
          <div className="flex items-end justify-between mt-6 pt-5 border-t-2 border-ink-800">
            <span className="font-mono uppercase text-xs tracking-widest text-zinc-400">Total</span>
            <span className="font-mono font-extrabold text-5xl text-brand-yellow tabular-nums" data-testid="pay-total">
              ${Number(reg.total).toLocaleString("en-US")}
            </span>
          </div>
        </div>
        <div className="relative border-t-2 border-dashed border-brand-cyan/60 px-6 sm:px-8 py-3 flex items-center justify-between font-mono uppercase text-[10px] tracking-[0.25em] text-zinc-500">
          <span className="absolute -left-3 -top-3 w-6 h-6 rounded-full bg-ink-900 border-2 border-brand-cyan" aria-hidden />
          <span className="absolute -right-3 -top-3 w-6 h-6 rounded-full bg-ink-900 border-2 border-brand-cyan" aria-hidden />
          <span>{EVENT.location}</span>
          <span className="text-brand-pink">Back the mayhem</span>
        </div>
      </div>
    </div>
  );
}

const TicketFor = ({ reg, paid }) =>
  reg.kind === "sponsor" ? <SponsorTicket reg={reg} paid={paid} /> : <Ticket reg={reg} paid={paid} />;

function PaymentPanel({ token, reg, clientId, onPaid }) {
  const holder = useRef(null);
  const [state, setState] = useState(clientId ? "loading" : "off");
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    if (!clientId) return undefined;
    let buttons;
    let cancelled = false;
    loadPayPal(clientId)
      .then((paypal) => {
        if (cancelled || !holder.current) return;
        buttons = paypal.Buttons({
          style: { layout: "vertical", shape: "sharp", color: "gold", label: "pay", height: 50, tagline: false },
          createOrder: async () => {
            const { data } = await api.post("/payments/paypal/orders", { token });
            return data.id;
          },
          onApprove: async (data, actions) => {
            setProcessing(true);
            try {
              // PayPal can take a while to answer: wait for it rather than invite a second payment.
              const { data: result } = await api.post(`/payments/paypal/orders/${data.orderID}/capture`, { token }, { timeout: 75_000 });
              onPaid(result);
            } catch (err) {
              setProcessing(false);
              if (err.response?.status === 402) {
                toast.error("That payment was declined. Pick another way to pay.");
                return actions.restart();
              }
              if (!err.response) {
                // The answer was lost on the way back: the payment may still have gone through.
                toast.error("We couldn't hear back about your payment. Please don't pay again: refresh this page in a minute.", { duration: 15000 });
                return undefined;
              }
              toast.error(formatApiErrorDetail(err.response?.data?.detail));
            }
            return undefined;
          },
          onCancel: () => toast("Payment cancelled. Nothing was charged — pay whenever you're ready."),
          onError: () => toast.error("PayPal ran into a problem. Please try again."),
        });
        return buttons.render(holder.current).then(() => !cancelled && setState("ready"));
      })
      .catch(() => !cancelled && setState("failed"));
    return () => {
      cancelled = true;
      if (buttons && buttons.close) buttons.close().catch(() => {});
    };
  }, [clientId, token, onPaid]);

  return (
    <div className="relative border-2 border-ink-800 bg-black p-6 sm:p-8" data-testid="pay-panel">
      <p className="font-mono uppercase text-[10px] tracking-[0.3em] text-brand-cyan">Secure checkout</p>
      <h2 className="font-display uppercase text-4xl sm:text-5xl leading-none mt-2">
        Pay <span className="text-brand-yellow">${Number(reg.total).toLocaleString("en-US")}</span>
      </h2>
      <div className="flex flex-wrap gap-2 mt-5" aria-label="Ways to pay">
        {["Venmo", "PayPal"].map((m) => (
          <span key={m} className="font-mono uppercase text-[10px] tracking-widest border border-ink-800 px-2.5 py-1 text-zinc-300">
            {m}
          </span>
        ))}
      </div>

      <div className="mt-6 min-h-[150px]">
        {state === "off" ? (
          <div className="border-2 border-dashed border-brand-pink/70 p-5" data-testid="pay-not-ready">
            <p className="font-anton uppercase text-xl leading-none">Online payment opens soon</p>
            <p className="text-sm text-zinc-400 mt-3">
              {reg.kind === "sponsor" ? "Your sponsorship is" : "Your spot is"} saved. Keep this page's link to pay once online payment
              opens. Questions? Email{" "}
              <a className="text-brand-cyan underline" href={`mailto:${EVENT.email}`}>{EVENT.email}</a>.
            </p>
          </div>
        ) : state === "failed" ? (
          <div className="border-2 border-dashed border-brand-pink/70 p-5">
            <p className="font-anton uppercase text-xl leading-none">PayPal didn't load</p>
            <p className="text-sm text-zinc-400 mt-3">Check your connection, or turn off a blocker for this page, then reload.</p>
            <button onClick={() => window.location.reload()} className="mt-4 inline-flex items-center gap-2 font-mono uppercase text-xs tracking-widest text-brand-yellow">
              <RotateCcw size={14} /> Reload
            </button>
          </div>
        ) : (
          <>
            {state === "loading" && (
              <div className="space-y-3" aria-hidden>
                <div className="h-[50px] bg-ink-800 animate-pulse" />
                <div className="h-[50px] bg-ink-800 animate-pulse" />
                <div className="h-[50px] bg-ink-800 animate-pulse" />
              </div>
            )}
            {/* PayPal renders its own buttons on white so its logos stay legible. */}
            <div ref={holder} className={state === "ready" ? "bg-white p-3" : "hidden"} data-testid="paypal-buttons" />
          </>
        )}
      </div>

      <p className="flex items-start gap-2 mt-6 text-xs text-zinc-500">
        <Lock size={14} className="text-brand-cyan shrink-0 mt-0.5" />
        PayPal handles the payment. We never see your PayPal, Venmo or bank details.
      </p>
      <p className="flex items-start gap-2 mt-2 text-xs text-zinc-500">
        <Clock size={14} className="text-brand-pink shrink-0 mt-0.5" />
        {reg.kind === "sponsor"
          ? "Your sponsorship is held for 24 hours and is confirmed the moment the payment goes through."
          : "Your spot is held for 24 hours. You're registered the moment the payment goes through."}
      </p>

      {processing && (
        <div className="absolute inset-0 bg-black/90 flex flex-col items-center justify-center gap-4 z-10" role="status">
          <motion.div animate={{ rotate: [0, -8, 8, 0], scale: [1, 1.1, 1] }} transition={{ repeat: Infinity, duration: 0.9 }}>
            <Bolt className="w-16 h-16" />
          </motion.div>
          <p className="font-anton uppercase text-2xl tracking-wide">Locking it in…</p>
          <p className="font-mono text-xs text-zinc-500">Don't close this page.</p>
        </div>
      )}
    </div>
  );
}

function Confirmation({ reg, result }) {
  const sponsor = reg.kind === "sponsor";
  const first = sponsor ? reg.business_name || "" : (reg.rider_name || "").split(" ")[0];
  return (
    <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} className="max-w-3xl mx-auto text-center" data-testid="pay-confirmed">
      <motion.div
        initial={{ scale: 0.3, rotate: -20 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: "spring", stiffness: 260, damping: 14 }}
        className="mx-auto w-24 h-24 bg-brand-yellow text-black flex items-center justify-center shadow-[7px_7px_0_#d81f63]"
      >
        <Check size={56} strokeWidth={3.5} />
      </motion.div>
      <h1 className="font-display uppercase text-6xl sm:text-8xl leading-[0.85] mt-10 hero-title">
        {sponsor ? "Welcome aboard" : "You're in"}{first ? "," : "!"} <span className="text-brand-yellow">{first}{first ? "!" : ""}</span>
      </h1>
      <p className="text-zinc-300 text-lg mt-6">
        {result?.payment_status === "pending"
          ? "PayPal is still clearing your payment. Your spot is registered and we'll mark it paid when it clears."
          : `Paid with ${paymentLabel(result?.payment_method || reg.payment_method)}. ${
              sponsor ? "Thank you for backing the riders — we'll be in touch about your logo." : "Your spot is locked in."
            }`}
      </p>
      <p className="inline-flex items-center gap-2 font-mono text-xs text-zinc-500 mt-3">
        <Mail size={14} className="text-brand-cyan" /> Your confirmation is on its way to your email.
      </p>
      <div className="text-left mt-12">
        <TicketFor reg={reg} paid />
      </div>
      <div className="flex flex-col sm:flex-row gap-4 justify-center mt-12">
        <Link to={sponsor ? "/sponsors" : "/event"} className="inline-flex items-center justify-center gap-2 font-anton uppercase tracking-widest px-6 py-4 bg-brand-yellow text-black hover:bg-brand-cyan transition-colors shadow-[5px_5px_0px_#ec4899]">
          {sponsor ? "See our sponsors" : "Event details"}
        </Link>
        <Link to={sponsor ? "/" : "/register"} className="inline-flex items-center justify-center gap-2 font-anton uppercase tracking-widest px-6 py-4 border-2 border-ink-800 hover:border-brand-cyan transition-colors">
          {sponsor ? "Back to the site" : "Register another rider"}
        </Link>
      </div>
    </motion.div>
  );
}

export default function RegisterPay() {
  const { token } = useParams();
  const [reg, setReg] = useState(null);
  const [clientId, setClientId] = useState(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  useEffect(() => {
    let live = true;
    Promise.all([api.get(`/registrations/checkout/${encodeURIComponent(token)}`), api.get("/payments/config")])
      .then(([r, c]) => {
        if (!live) return;
        setReg(r.data);
        setClientId(c.data.paypal_client_id || null);
        if (r.data.status !== "awaiting_payment") {
          setResult({ payment_status: r.data.payment_status, payment_method: r.data.payment_method });
        }
      })
      .catch((err) => live && setError(formatApiErrorDetail(err.response?.data?.detail)));
    return () => {
      live = false;
    };
  }, [token]);

  const onPaid = useCallback((r) => {
    setResult(r);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const paid = Boolean(result);
  const sponsor = reg?.kind === "sponsor";
  const startOver = sponsor ? "/become-a-sponsor" : "/register";

  return (
    <div data-testid="register-pay-page" className="bg-ink-900 min-h-screen">
      <section className="relative pt-32 sm:pt-40 pb-10 bg-black border-b-2 border-ink-800 overflow-hidden">
        <div className="absolute inset-0 diag-lines opacity-40" aria-hidden />
        <div className="relative max-w-[1200px] mx-auto px-5 sm:px-8 text-center">
          <BrandLockup />
          <p className="font-mono uppercase text-xs tracking-[0.3em] text-zinc-400 mt-6">
            {EVENT.date} · {EVENT.location} · {EVENT.city}
          </p>
          <div className="mt-8">
            <Steps done={paid} sponsor={sponsor} />
          </div>
        </div>
        <div className="race-stripes absolute bottom-0 left-0 w-full h-2" aria-hidden />
      </section>

      <section className="py-14 sm:py-20">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8">
          {error ? (
            <div className="max-w-xl mx-auto border-2 border-brand-pink bg-black p-8 text-center" data-testid="pay-missing">
              <p className="font-display uppercase text-4xl">Checkout not found</p>
              <p className="text-zinc-400 mt-4">{error}</p>
              <div className="flex flex-col sm:flex-row gap-3 justify-center mt-8">
                <Link to="/register" className="inline-flex items-center justify-center gap-2 font-anton uppercase tracking-widest px-6 py-3 bg-brand-yellow text-black">
                  <ArrowLeft size={18} /> Register a rider
                </Link>
                <Link to="/become-a-sponsor" className="inline-flex items-center justify-center gap-2 font-anton uppercase tracking-widest px-6 py-3 border-2 border-ink-800">
                  Become a sponsor
                </Link>
              </div>
            </div>
          ) : !reg ? (
            <p className="text-center font-mono uppercase tracking-widest text-brand-yellow animate-pulse">Loading your entry…</p>
          ) : paid ? (
            <Confirmation reg={reg} result={result} />
          ) : (
            <>
              <div className="grid lg:grid-cols-5 gap-10 lg:gap-12 items-start">
                <div className="lg:col-span-3">
                  <h1 className="font-display uppercase text-5xl sm:text-6xl leading-none mb-8">
                    {sponsor ? <>Back the <span className="text-brand-pink">mayhem</span></> : <>One step <span className="text-brand-pink">left</span></>}
                  </h1>
                  <TicketFor reg={reg} />
                </div>
                <div className="lg:col-span-2 lg:sticky lg:top-28">
                  <PaymentPanel token={token} reg={reg} clientId={clientId} onPaid={onPaid} />
                </div>
              </div>
              <Link to={startOver} className="inline-flex items-center gap-2 mt-10 font-mono uppercase text-xs tracking-widest text-zinc-500 hover:text-brand-cyan">
                <ArrowLeft size={14} /> Something wrong? Start over
              </Link>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
