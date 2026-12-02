// The MOTO Mayhem mark: the app icon's lightning bolt (yellow with its pink
// offset shadow) beside the wordmark the site header uses. Drawn as SVG so it
// stays sharp at any size and on any screen.
export function Bolt({ className = "", title = "MOTO Mayhem" }) {
  return (
    <svg viewBox="0 0 512 512" className={className} role="img" aria-label={title}>
      <polygon points="322,45 147,300 247,300 200,515 425,238 312,238" fill="#d81f63" />
      <polygon points="297,20 122,275 222,275 175,490 400,213 287,213" fill="#e4d64b" />
    </svg>
  );
}

export default function BrandLockup({ size = "lg", className = "" }) {
  const big = size === "lg";
  return (
    <div className={`inline-flex items-center gap-3 sm:gap-4 ${className}`}>
      <Bolt className={big ? "w-14 h-14 sm:w-20 sm:h-20 drop-shadow-[0_0_24px_rgba(228,214,75,0.35)]" : "w-9 h-9"} />
      <span
        className={`font-display italic uppercase leading-[0.85] hero-title -rotate-1 ${
          big ? "text-4xl sm:text-6xl" : "text-2xl"
        }`}
      >
        <span className="text-brand-yellow">MOTO</span> <span className="text-white">MAYHEM</span>
        <span className={`block text-brand-cyan ${big ? "text-2xl sm:text-3xl tracking-[0.35em] mt-1" : "text-sm tracking-[0.3em]"}`}>
          RODEO
        </span>
      </span>
    </div>
  );
}
