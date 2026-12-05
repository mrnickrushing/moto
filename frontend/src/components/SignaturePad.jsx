import { useRef, useState } from "react";
import { Eraser, Keyboard, PenLine } from "lucide-react";

// A signature is drawn on a 600 x 240 grid and kept as a pen path
// ("M12 40L15 44..."): small, sharp at any size, and safe to store. The server
// accepts exactly this shape (SIGNATURE_PATH_RE in backend/agreements.py).
const W = 600;
const H = 240;
const MAX_CHARS = 11500;
const MIN_POINTS = 6;

export const signaturePoints = (path) => (path ? (path.match(/\d+ \d+/g) || []).length : 0);

// True once there is something that counts as a signature.
export function isSigned(sig, printedName) {
  if (!sig) return false;
  if (sig.method === "typed") return Boolean((printedName || "").trim());
  return signaturePoints(sig.path) >= MIN_POINTS;
}

// A stored signature, drawn in the current text colour.
export function SignatureMark({ signature, name, className = "" }) {
  if (!signature) return null;
  if (signature.method === "typed") {
    return (
      <span className={`font-brush normal-case leading-none ${className}`} data-testid="signature-typed">
        {name}
      </span>
    );
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={className} role="img" aria-label={`Signature of ${name || "signer"}`}>
      <path d={signature.path} fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function SignaturePad({ id, label, printedName, value, onChange, hint }) {
  const svg = useRef(null);
  const drawing = useRef(false);
  const last = useRef(null);
  // The stroke in progress; the form only hears about it when the pen lifts.
  const ink = useRef("");
  const [draft, setDraft] = useState(null);
  const typed = value?.method === "typed";
  const path = draft ?? (value?.method === "drawn" ? value.path : "");
  const name = (printedName || "").trim();

  const point = (e) => {
    const box = svg.current.getBoundingClientRect();
    const x = Math.round(((e.clientX - box.left) / box.width) * W);
    const y = Math.round(((e.clientY - box.top) / box.height) * H);
    return [Math.min(W, Math.max(0, x)), Math.min(H, Math.max(0, y))];
  };

  const down = (e) => {
    if (typed || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    svg.current.setPointerCapture(e.pointerId);
    drawing.current = true;
    const [x, y] = point(e);
    last.current = [x, y];
    // A second "L" to the same spot makes a tap show up as a dot.
    ink.current = (path || "") + `M${x} ${y}L${x} ${y}`;
    setDraft(ink.current);
  };

  const move = (e) => {
    if (!drawing.current) return;
    const [x, y] = point(e);
    const [lx, ly] = last.current;
    if (Math.abs(x - lx) + Math.abs(y - ly) < 3) return;
    last.current = [x, y];
    if (ink.current.length > MAX_CHARS) return;
    ink.current += `L${x} ${y}`;
    setDraft(ink.current);
  };

  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    onChange({ method: "drawn", path: ink.current });
    setDraft(null);
  };

  const clear = () => {
    setDraft(null);
    onChange(null);
  };

  const tab = (active) =>
    `inline-flex items-center gap-1.5 px-3 py-1.5 font-mono uppercase text-[11px] tracking-widest border-2 transition-colors ${
      active ? "border-brand-yellow bg-brand-yellow text-black" : "border-ink-800 text-zinc-400 hover:border-brand-cyan hover:text-white"
    }`;

  return (
    <div data-testid={id}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <p className="font-mono uppercase text-xs tracking-widest text-zinc-400" id={`${id}-label`}>{label}</p>
        <div className="flex items-center gap-2" role="group" aria-label="How to sign">
          <button type="button" className={tab(!typed)} aria-pressed={!typed} data-testid={`${id}-draw`} onClick={() => typed && onChange(null)}>
            <PenLine size={13} /> Draw
          </button>
          <button type="button" className={tab(typed)} aria-pressed={typed} data-testid={`${id}-type`} onClick={() => { setDraft(null); onChange({ method: "typed" }); }}>
            <Keyboard size={13} /> Type
          </button>
        </div>
      </div>

      <div className="relative max-w-xl bg-brand-cream text-black border-2 border-brand-yellow select-none">
        {typed ? (
          <div className="flex items-center justify-center px-4" style={{ aspectRatio: `${W} / ${H}` }}>
            {name ? (
              <span className="font-brush normal-case text-4xl sm:text-6xl leading-none text-center break-words" data-testid={`${id}-typed-name`}>
                {name}
              </span>
            ) : (
              <span className="font-mono text-sm text-black/60 text-center">Fill in the name above and it appears here.</span>
            )}
          </div>
        ) : (
          <svg
            ref={svg}
            viewBox={`0 0 ${W} ${H}`}
            className="block w-full cursor-crosshair touch-none"
            style={{ aspectRatio: `${W} / ${H}` }}
            role="img"
            aria-labelledby={`${id}-label`}
            data-testid={`${id}-canvas`}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          >
            <path d={path} fill="none" stroke="#0b0b0b" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
        {/* the signing line */}
        <div className="pointer-events-none absolute left-4 right-4 bottom-[22%] border-b-2 border-black/50" aria-hidden />
        <span className="pointer-events-none absolute left-4 bottom-[24%] font-display text-2xl leading-none text-brand-pink" aria-hidden>✕</span>
        {!typed && !path && (
          <span className="pointer-events-none absolute inset-x-0 top-[28%] text-center font-mono uppercase text-xs tracking-[0.25em] text-black/45" aria-hidden>
            Sign here<span className="hidden sm:inline"> with your finger or mouse</span>
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mt-2">
        <p className="font-mono text-xs text-zinc-500">
          {name ? <>Signed by <span className="text-zinc-200">{name}</span></> : "Fill in the name above first."}
          {hint ? <span className="block text-zinc-600 mt-0.5">{hint}</span> : null}
        </p>
        {!typed && path ? (
          <button type="button" onClick={clear} data-testid={`${id}-clear`} className="inline-flex items-center gap-1.5 font-mono uppercase text-[11px] tracking-widest text-zinc-400 hover:text-brand-pink">
            <Eraser size={13} /> Clear
          </button>
        ) : null}
      </div>
    </div>
  );
}
