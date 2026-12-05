import { useRef } from "react";
import { Check, Copy, ShieldCheck } from "lucide-react";
import SignaturePad, { isSigned } from "@/components/SignaturePad";
import AGREEMENTS from "@/data/agreements.json";

export const RULES = AGREEMENTS.rules.items;

export const emptyAgreements = { initials: "", initialed: [], waiver: null, rules: null, teammate: null };

// What is still missing before the form can be sent, in the order it appears.
export function agreementsStatus(value, signerName, team, teammateName) {
  const initialed = value.initialed.length;
  return {
    waiver: isSigned(value.waiver, signerName),
    initialed,
    allInitialed: Boolean(value.initials) && initialed === RULES.length,
    rules: isSigned(value.rules, signerName),
    teammate: team ? isSigned(value.teammate, teammateName) : null,
  };
}

// The part of the registration the server stores as signed.
export function agreementsPayload(value, team, teammateName) {
  const out = {
    version: AGREEMENTS.version,
    initials: value.initials,
    rules_initialed: [...value.initialed].sort((a, b) => a - b),
    waiver_signature: value.waiver,
    rules_signature: value.rules,
  };
  if (team && isSigned(value.teammate, teammateName)) out.teammate_signature = value.teammate;
  return out;
}

function Doc({ n, title, done, children }) {
  return (
    <section className="border-2 border-ink-800 bg-black">
      <header className="flex items-center justify-between gap-4 px-5 sm:px-6 py-4 border-b-2 border-ink-800">
        <h3 className="font-anton uppercase text-xl sm:text-2xl leading-none">
          <span className="text-brand-pink mr-2">{n}</span>
          {title}
        </h3>
        <span
          className={`shrink-0 inline-flex items-center gap-1.5 font-mono uppercase text-[10px] tracking-widest px-2.5 py-1 border-2 ${
            done ? "border-brand-cyan text-brand-cyan" : "border-ink-800 text-zinc-500"
          }`}
        >
          {done ? <><Check size={12} strokeWidth={3} /> Signed</> : "To sign"}
        </span>
      </header>
      <div className="p-5 sm:p-6 space-y-6">{children}</div>
    </section>
  );
}

export default function Agreements({ value, onChange, signerName, minor, riderName, team, teammateName }) {
  const initialsInput = useRef(null);
  const status = agreementsStatus(value, signerName, team, teammateName);
  // Built on the latest value, so two quick taps can't overwrite each other.
  const patch = (next) => onChange((now) => ({ ...now, ...next }));
  const rider = (riderName || "").trim() || "the rider";

  const toggleInitial = (i) => {
    if (!value.initials) {
      initialsInput.current?.focus();
      return;
    }
    onChange((now) => ({
      ...now,
      initialed: now.initialed.includes(i) ? now.initialed.filter((x) => x !== i) : [...now.initialed, i],
    }));
  };

  return (
    <div className="space-y-6" data-testid="agreements">
      <div className="flex items-start gap-4 border-2 border-brand-cyan bg-brand-cyan/5 p-5">
        <ShieldCheck className="text-brand-cyan shrink-0" size={26} />
        <p className="font-mono text-sm text-zinc-300 leading-relaxed">
          {minor ? (
            <>A parent or legal guardian signs for {rider}. Read the waiver and the rules, initial each rule, and sign both.</>
          ) : (
            <>Read the waiver and the rules, initial each rule, and sign both. It takes about two minutes and replaces the paper forms at check-in.</>
          )}
        </p>
      </div>

      <Doc n="A" title="Liability waiver" done={status.waiver}>
        <div
          tabIndex={0}
          role="document"
          aria-label={AGREEMENTS.waiver.title}
          data-testid="waiver-text"
          className="max-h-80 overflow-y-auto border-2 border-ink-800 bg-ink-900 p-5 space-y-4 text-sm text-zinc-300 leading-relaxed focus:outline-none focus:border-brand-cyan"
        >
          <p className="font-anton uppercase text-lg text-white leading-tight">{AGREEMENTS.waiver.title}</p>
          {AGREEMENTS.waiver.paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
        <SignaturePad
          id="waiver-signature"
          label={minor ? "Parent / guardian signature" : "Rider signature"}
          printedName={signerName}
          value={value.waiver}
          onChange={(waiver) => patch({ waiver })}
          hint="By signing, I agree to the waiver above."
        />
      </Doc>

      <Doc n="B" title="Rules & regulations" done={status.allInitialed && status.rules}>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <label htmlFor="signer-initials" className="font-mono uppercase text-xs tracking-widest text-zinc-400 block mb-2">
              Your initials
            </label>
            <input
              id="signer-initials"
              ref={initialsInput}
              data-testid="signer-initials"
              value={value.initials}
              onChange={(e) => patch({ initials: e.target.value.replace(/[^A-Za-z]/g, "").slice(0, 4).toUpperCase() })}
              autoComplete="off"
              autoCapitalize="characters"
              placeholder="AB"
              className="w-28 bg-black border-2 border-ink-800 px-4 py-3 text-white font-brush text-2xl tracking-widest text-center focus:border-brand-cyan focus:outline-none focus:ring-2 focus:ring-brand-pink placeholder:text-zinc-700"
            />
          </div>
          <p className="font-mono text-sm text-zinc-400" data-testid="initialed-count" aria-live="polite">
            <span className={status.allInitialed ? "text-brand-cyan font-bold" : "text-brand-yellow font-bold"}>
              {status.initialed} of {RULES.length}
            </span>{" "}
            rules initialed
          </p>
        </div>
        <p className="font-mono text-xs text-zinc-500 -mt-2">Type your initials once, then tap the box beside each rule to initial it.</p>

        <ol className="border-2 border-ink-800 divide-y-2 divide-ink-800" data-testid="rules-list">
          {RULES.map((rule, i) => {
            const on = value.initialed.includes(i) && Boolean(value.initials);
            return (
              <li key={i} className={`flex items-stretch gap-0 ${on ? "bg-brand-cyan/[0.06]" : "bg-ink-900"}`}>
                <button
                  type="button"
                  onClick={() => toggleInitial(i)}
                  aria-pressed={on}
                  aria-label={on ? `Rule ${i + 1} initialed. Tap to remove.` : `Initial rule ${i + 1}`}
                  data-testid={`initial-rule-${i}`}
                  className={`shrink-0 w-20 sm:w-24 flex flex-col items-center justify-center gap-0.5 border-r-2 transition-colors ${
                    on
                      ? "border-brand-cyan bg-brand-cream text-black"
                      : "border-ink-800 text-zinc-500 hover:bg-brand-yellow hover:text-black"
                  }`}
                >
                  {on ? (
                    <span className="font-brush text-2xl leading-none">{value.initials}</span>
                  ) : (
                    <>
                      <span className="font-mono uppercase text-[10px] tracking-widest">Initial</span>
                      <span className="block w-10 border-b-2 border-current mt-3" aria-hidden />
                    </>
                  )}
                </button>
                <p className="flex-1 px-4 py-4 text-sm text-zinc-300 leading-relaxed">
                  <span className="font-mono text-brand-pink mr-2">{String(i + 1).padStart(2, "0")}</span>
                  {rule}
                </p>
              </li>
            );
          })}
        </ol>

        <SignaturePad
          id="rules-signature"
          label={minor ? "Parent / guardian signature" : "Rider signature"}
          printedName={signerName}
          value={value.rules}
          onChange={(rules) => patch({ rules })}
          hint="By signing, I agree to follow the rules above."
        />
        {status.waiver && !status.rules && (
          <button
            type="button"
            data-testid="reuse-signature"
            onClick={() => onChange((now) => ({ ...now, rules: { ...now.waiver } }))}
            className="inline-flex items-center gap-2 font-mono uppercase text-xs tracking-widest text-brand-cyan hover:text-brand-yellow -mt-2"
          >
            <Copy size={14} /> Use my signature from the waiver
          </button>
        )}
      </Doc>

      {team && (
        <Doc n="C" title="Teammate signature" done={Boolean(status.teammate)}>
          <p className="text-sm text-zinc-300 leading-relaxed">
            Ranch Wrangler Racing is a team of two, and both of you sign.{" "}
            {(teammateName || "").trim() || "Your teammate"} signs here to agree to the waiver and the rules above.
          </p>
          <SignaturePad
            id="teammate-signature"
            label="Teammate signature"
            printedName={teammateName}
            value={value.teammate}
            onChange={(teammate) => patch({ teammate })}
            hint="Not together right now? Leave this blank and your teammate signs at check-in."
          />
        </Doc>
      )}
    </div>
  );
}
