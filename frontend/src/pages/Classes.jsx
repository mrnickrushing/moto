import { Link } from "react-router-dom";
import { ArrowRight, BadgeCheck, Ticket, Users } from "lucide-react";
import { Reveal } from "@/components/motion";
import Kicker from "@/components/Kicker";
import SectionMarquee from "@/components/SectionMarquee";
import { EBIKE_CLASSES, EVENT, MOTO_CLASSES, WRANGLER, accentClass } from "@/data/rodeo";

function ClassGrid({ testid, kicker, title, sub, classes, tone }) {
  return (
    <section className={`py-20 ${tone}`} data-testid={testid}>
      <div className="max-w-[1400px] mx-auto px-5 sm:px-8">
        <Reveal className="mb-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <Kicker color="cyan">{kicker}</Kicker>
            <h2 className="font-display uppercase text-5xl sm:text-7xl leading-none">{title}</h2>
          </div>
          <p className="font-mono text-sm uppercase tracking-widest text-zinc-400">{sub}</p>
        </Reveal>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-px">
          {classes.map((c, i) => (
            <Reveal key={c.id} delay={(i % 3) * 0.06}>
              <div className="group bg-black border-2 border-ink-800 p-8 h-full hover:bg-brand-yellow transition-colors duration-200 relative overflow-hidden">
                <div className="flex items-start justify-between">
                  <span className={`font-mono font-extrabold text-5xl ${accentClass[c.accent]} group-hover:text-black transition-colors`}>
                    {c.cc}
                  </span>
                  <span className="font-mono text-xs uppercase tracking-widest text-zinc-500 group-hover:text-black/70 transition-colors">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                </div>
                <h3 className="font-display uppercase text-3xl mt-6 leading-none group-hover:text-black transition-colors">
                  {c.label}
                </h3>
                <p className="font-mono text-sm text-zinc-400 mt-2 group-hover:text-black/80 transition-colors">
                  Ages {c.age}
                </p>
                {c.note && (
                  <p className="text-xs text-brand-pink mt-4 group-hover:text-black/70 transition-colors uppercase tracking-wide">
                    {c.note}
                  </p>
                )}
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

const TEAM_FACTS = [
  { icon: Users, label: "Team", value: `${WRANGLER.teamSize} participants per entry` },
  { icon: Ticket, label: "Entry", value: `$${WRANGLER.price} per entry` },
  { icon: BadgeCheck, label: "Who", value: "18 & older only" },
];

export default function Classes() {
  return (
    <div data-testid="classes-page">
      <section className="pt-36 sm:pt-44 pb-14 bg-black border-b-2 border-ink-800">
        <div className="max-w-[1400px] mx-auto px-5 sm:px-8">
          <Reveal>
            <Kicker color="yellow">Moto · eBike · Team</Kicker>
            <h1 className="font-display uppercase text-6xl sm:text-8xl leading-[0.85]">
              Pick Your <span className="text-brand-pink">Class</span>
            </h1>
            <p className="text-zinc-400 text-lg mt-6 max-w-2xl">
              One entry allowed per class · ${EVENT.price} per class · includes 3 events. Ages are as of{" "}
              {EVENT.ageCutoff}. {WRANGLER.name} is ${WRANGLER.price} per team of two.
            </p>
          </Reveal>
        </div>
      </section>

      <ClassGrid
        testid="moto-classes"
        kicker="Moto Classes"
        title={<>Dirt <span className="text-brand-yellow">Bikes</span></>}
        sub={`By engine size and age · $${EVENT.price} per class`}
        classes={MOTO_CLASSES}
        tone="bg-ink-900"
      />

      <ClassGrid
        testid="ebike-classes"
        kicker="eBike Classes"
        title={<>Electric <span className="text-brand-cyan">Bikes</span></>}
        sub={`By wheel size and age · $${EVENT.price} per class`}
        classes={EBIKE_CLASSES}
        tone="bg-black border-y-2 border-ink-800"
      />

      {/* TEAM EVENT */}
      <section className="py-20 bg-ink-900" data-testid="ranch-wrangler">
        <div className="max-w-[1400px] mx-auto px-5 sm:px-8">
          <Reveal>
            <div className="relative border-2 border-brand-pink bg-black p-8 sm:p-14 overflow-hidden">
              <div className="absolute inset-0 diag-lines opacity-20" aria-hidden />
              <div className="relative grid lg:grid-cols-[1.2fr_0.8fr] gap-10 items-center">
                <div>
                  <Kicker color="pink">Team Event</Kicker>
                  <h2 className="font-display uppercase text-6xl sm:text-8xl leading-[0.85]">
                    Ranch Wrangler <span className="text-brand-pink">Racing</span>
                  </h2>
                  <p className="font-brush text-brand-yellow text-3xl sm:text-4xl -rotate-2 mt-6">{WRANGLER.note}</p>
                </div>
                <ul className="grid gap-px bg-ink-800 border-2 border-ink-800">
                  {TEAM_FACTS.map((f) => (
                    <li key={f.label} className="bg-black px-6 py-5 flex items-center gap-5">
                      <f.icon className="text-brand-pink shrink-0" size={28} />
                      <div>
                        <p className="font-mono uppercase text-xs tracking-[0.2em] text-zinc-500">{f.label}</p>
                        <p className="font-display uppercase text-2xl sm:text-3xl leading-none mt-1">{f.value}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <SectionMarquee items={["50cc", "65cc", "85cc", "110cc", "Open CC", "eBike", "Ranch Wrangler"]} direction="right" outline={false} />

      <section className="py-24 bg-black">
        <div className="max-w-[1400px] mx-auto px-5 sm:px-8 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-8">
          <h2 className="font-display uppercase text-4xl sm:text-6xl leading-none max-w-xl">
            Found your class? Lock your spot.
          </h2>
          <Link
            to="/register"
            data-testid="classes-register-btn"
            className="inline-flex items-center gap-3 font-anton uppercase tracking-widest text-lg px-10 py-5 bg-brand-yellow text-black hover:bg-brand-cyan transition-colors shadow-[6px_6px_0px_#ec4899]"
          >
            Register Now <ArrowRight size={22} />
          </Link>
        </div>
      </section>
    </div>
  );
}
