import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ArrowRight } from "lucide-react";
import { Reveal } from "@/components/motion";
import Kicker from "@/components/Kicker";
import { EBIKE_CLASSES, EVENT, MOTO_CLASSES, REGISTRATION_FEES, SPONSOR_TIERS, WRANGLER } from "@/data/rodeo";

const FAQS = [
  {
    q: "What is Moto Mayhem Rodeo?",
    a: "The first-ever dirt bike rodeo at Ed Hughes Memorial Arena — three rodeo-style events (Barrel Racing, Pole Whipping, and Single Stake) that combine the excitement of motocross with the tradition of rodeo.",
  },
  {
    q: "When and where is it?",
    a: `${EVENT.date} at ${EVENT.location}, ${EVENT.city}. Check-in opens at 9:00 AM, the mandatory safety meeting is at 10:00 AM, and riding starts at 12:00 PM.`,
  },
  {
    q: "How much does it cost to enter?",
    a: `$${EVENT.price} per class, moto or eBike, covers all three events (Barrels, Pole Whipping, Single Stake). ${WRANGLER.name} is $${WRANGLER.price} per team of two. Every registration also pays ${REGISTRATION_FEES.map((f) => `a $${f.price} ${f.label.toLowerCase()}`).join(" and ")} at checkout.`,
  },
  {
    q: "What classes can my rider enter?",
    a: `Moto classes run by bike size and age: ${MOTO_CLASSES.map((c) => `${c.cc} ${c.label} (${c.age})`).join(", ")}. eBike classes run by wheel size and age: ${EBIKE_CLASSES.map((c) => `${c.cc} (${c.age})`).join(", ")}. Ages are as of ${EVENT.ageCutoff}. Riders can enter multiple classes if their age and bike qualify.`,
  },
  {
    q: `What is ${WRANGLER.name}?`,
    a: `The grand finale! ${WRANGLER.name} is an adult-only (18+) team competition featuring two riders on dirt bikes working together to gather and herd three calves through an arena course. Teams must maneuver the calves around a designated barrel and race them back into the catch pen in the fastest time. Fastest team wins! Entry is $${WRANGLER.price} per team of ${WRANGLER.teamSize}: add it on the Register page and enter your teammate's name there.`,
  },
  {
    q: "What bikes and gear are required?",
    a: "Moto classes run 50cc, 65cc, 85cc and 110cc dirt bikes, and the 13–17 and 18 & Over classes are open cc. eBike classes run 12\", 16\" and 18\"–20\" wheels. No paddle tires, and engines must be stock (exhaust modifications are OK). Every rider needs a helmet, boots, pants, and a long sleeve shirt. Bikes and gear are checked at check-in.",
  },
  {
    q: "Do I need to sign a waiver?",
    a: "Yes. The liability waiver and the rules are signed online as part of registration: you initial each rule and sign both, with a finger on your phone or by typing your name. A parent or guardian signs for riders under 18. It takes about two minutes and means no paper forms at check-in.",
  },
  {
    q: "How is the event scored?",
    a: "Each of the three events is timed, and a rider's times are combined into one cumulative score. The top 3 in each youth class place 1st through 3rd, and the 1st place rider in each class wins a custom championship buckle. Knocking over a barrel or cone adds 5 seconds; going off course adds 10 seconds.",
  },
  {
    q: "How do I register?",
    a: `Head to the Register page, fill out the rider registration form and pay online with Venmo, PayPal or card — your spot counts once it's paid.${
      EVENT.regDeadline ? ` Pre-registration closes ${EVENT.regDeadline}.` : ""
    } Questions? Email us at ${EVENT.email}.`,
  },
  {
    q: "How do I pay?",
    a: "Online when you register, with Venmo, PayPal or a debit/credit card. Payments are handled securely by PayPal, and your spot is registered once the payment goes through.",
  },
  {
    q: "My rider is 3–5 years old (50cc Pee-Wee) — can I be in the arena?",
    a: "Yes — parents are allowed in the arena for the 50cc Pee-Wee (3–5) class only, and will be walked through where to stand at the safety meeting so nobody trips the timers.",
  },
  {
    q: "Can my business sponsor the event?",
    a: `Absolutely — sponsors make this event possible. There are three levels: ${SPONSOR_TIERS.map((t) => `${t.id} ($${t.price}: ${t.perks.join(", ").toLowerCase()})`).join("; ")}. Every level also gets a social media shoutout, a website advertisement and an announcement during the event, and you can give a custom amount instead. Check out the Become a Sponsor page to get started.`,
  },
];

function FaqItem({ q, a, open, onToggle }) {
  return (
    <div className="border-2 border-ink-800 bg-black">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-4 text-left px-6 py-5 hover:bg-ink-900 transition-colors"
      >
        <span className="font-display uppercase text-xl sm:text-2xl leading-tight">{q}</span>
        <ChevronDown
          size={22}
          className={`text-brand-yellow shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="px-6 pb-6 text-zinc-300 text-base leading-relaxed">{a}</div>
      )}
    </div>
  );
}

export default function Faq() {
  const [openIndex, setOpenIndex] = useState(0);

  return (
    <div data-testid="faq-page">
      <section className="pt-36 sm:pt-44 pb-14 bg-black border-b-2 border-ink-800">
        <div className="max-w-[1400px] mx-auto px-5 sm:px-8">
          <Reveal>
            <Kicker color="pink">Questions</Kicker>
            <h1 className="font-display uppercase text-6xl sm:text-8xl leading-[0.85]">
              Frequently <span className="text-brand-pink">Asked</span>
            </h1>
          </Reveal>
        </div>
      </section>

      <section className="py-20 bg-ink-900">
        <div className="max-w-[900px] mx-auto px-5 sm:px-8">
          <Reveal className="space-y-px">
            {FAQS.map((item, i) => (
              <FaqItem
                key={item.q}
                q={item.q}
                a={item.a}
                open={openIndex === i}
                onToggle={() => setOpenIndex(openIndex === i ? -1 : i)}
              />
            ))}
          </Reveal>

          <Reveal delay={0.1} className="mt-14 text-center">
            <p className="text-zinc-400 text-lg mb-6">Still have a question?</p>
            <Link
              to="/contact"
              className="inline-flex items-center gap-3 font-anton uppercase tracking-widest text-lg px-9 py-4 bg-brand-yellow text-black hover:bg-brand-cyan transition-colors shadow-[5px_5px_0px_#ec4899]"
            >
              Get In Touch <ArrowRight size={20} />
            </Link>
          </Reveal>
        </div>
      </section>
    </div>
  );
}
