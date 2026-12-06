import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { Reveal } from "@/components/motion";
import Kicker from "@/components/Kicker";
import { EVENT } from "@/data/rodeo";

// Phones get the 540p file (about 5 MB); bigger screens get 1080p (about 12 MB).
const pickSource = () =>
  typeof window !== "undefined" && window.matchMedia?.("(min-width: 768px)").matches
    ? "/videos/recap-1080.mp4"
    : "/videos/recap-540.mp4";

// Plays by itself (muted, as browsers require) once it scrolls into view, and pauses
// when it leaves so it isn't burning data off-screen. People who ask their device for
// reduced motion or data saving get the poster and a play button instead.
function shouldAutoplay() {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  if (navigator.connection?.saveData) return false;
  return true;
}

export default function RecapFilm() {
  const videoRef = useRef(null);
  const frameRef = useRef(null);
  const barRef = useRef(null);
  const userPaused = useRef(false);
  const wantPlay = useRef(false);
  const [autoOk] = useState(shouldAutoplay);
  const [src, setSrc] = useState(null);
  const [heldByUser, setHeldByUser] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);

  // Load and play only when the film is near the screen.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return undefined;
    const auto = autoOk;
    if (!("IntersectionObserver" in window)) {
      setSrc(pickSource());
      return undefined;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        const video = videoRef.current;
        if (entry.isIntersecting) {
          setSrc((s) => s || pickSource());
          if (auto && video && !userPaused.current) video.play().catch(() => {});
        } else if (video && !video.paused) {
          video.pause();
        }
      },
      { rootMargin: "200px 0px", threshold: 0.25 },
    );
    io.observe(frame);
    return () => io.disconnect();
  }, [autoOk]);

  // Start as soon as the source is attached, if it's on screen.
  useEffect(() => {
    const video = videoRef.current;
    if (!src || !video) return;
    if (wantPlay.current) {
      wantPlay.current = false;
      video.play().catch(() => {});
      return;
    }
    if (!autoOk || userPaused.current) return;
    const rect = frameRef.current.getBoundingClientRect();
    if (rect.top < window.innerHeight && rect.bottom > 0) video.play().catch(() => {});
  }, [src, autoOk]);

  const onTime = useCallback(() => {
    const video = videoRef.current;
    if (video?.duration && barRef.current) {
      barRef.current.style.transform = `scaleX(${video.currentTime / video.duration})`;
    }
  }, []);

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      userPaused.current = false;
      setHeldByUser(false);
      if (!src) {
        wantPlay.current = true;
        setSrc(pickSource());
      } else {
        video.play().catch(() => {});
      }
    } else {
      userPaused.current = true;
      setHeldByUser(true);
      video.pause();
    }
  };

  const toggleSound = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
    if (!video.muted && video.paused) togglePlay();
  };

  return (
    <section
      data-testid="recap-film"
      aria-labelledby="recap-film-title"
      className="relative py-20 sm:py-28 bg-black border-b-4 border-brand-yellow overflow-hidden"
    >
      <div className="absolute inset-0 diag-lines opacity-25" />
      <span
        aria-hidden="true"
        className="pointer-events-none select-none absolute -right-6 top-6 font-display uppercase text-[26vw] lg:text-[19rem] leading-none text-outline opacity-40"
      >
        Replay
      </span>

      <div className="relative max-w-[1500px] mx-auto px-5 sm:px-8">
        <Reveal className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6 mb-12 sm:mb-14">
          <div>
            <Kicker color="pink">Last time at Ed Hughes Arena</Kicker>
            <h2 id="recap-film-title" className="font-display uppercase text-6xl sm:text-8xl lg:text-9xl leading-[0.84]">
              Relive the <span className="text-brand-yellow">Mayhem</span>
            </h2>
          </div>
          <p className="max-w-md text-zinc-300 text-lg leading-relaxed border-l-4 border-brand-cyan pl-5">
            Buckles, number plates, dust in the air and a whole arena cheering. Here's what race day looks like.
            <span className="block font-brush text-brand-cyan text-2xl mt-3 -rotate-2">Turn the sound on!</span>
          </p>
        </Reveal>

        <Reveal delay={0.08}>
          <div className="relative max-w-6xl mx-auto">
            {/* offset ink layers behind the frame */}
            <div aria-hidden="true" className="absolute inset-0 translate-x-3 translate-y-3 sm:translate-x-5 sm:translate-y-5 bg-brand-pink clip-corner" />
            <div aria-hidden="true" className="absolute inset-0 -translate-x-2 -translate-y-2 sm:-translate-x-3 sm:-translate-y-3 border-2 border-brand-cyan clip-corner" />

            <div ref={frameRef} className="relative bg-black border-4 border-brand-yellow clip-corner overflow-hidden">
              <video
                ref={videoRef}
                className="block w-full aspect-[4/3] sm:aspect-video object-cover bg-black"
                src={src || undefined}
                poster="/videos/recap-poster.jpg"
                muted
                loop
                playsInline
                preload="none"
                disablePictureInPicture
                aria-label="Highlight reel from the last MOTO Mayhem Rodeo"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onTimeUpdate={onTime}
                onClick={togglePlay}
              />

              {/* print texture + edge shading so the controls stay readable */}
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 halftone-overlay opacity-40" />
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/80 to-transparent" />
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/60 to-transparent" />

              <div className="pointer-events-none absolute top-3 left-3 sm:top-5 sm:left-5 flex items-center gap-2 bg-black/70 border-l-4 border-brand-pink px-2.5 py-1 sm:px-3 sm:py-1.5 torn-label">
                <span className={`w-2.5 h-2.5 rounded-full bg-brand-pink ${playing ? "animate-pulse" : ""}`} />
                <span className="font-condensed font-extrabold uppercase tracking-[0.16em] text-[11px] sm:text-sm text-white">
                  Highlight Reel
                </span>
              </div>
              <span className="pointer-events-none hidden sm:block absolute top-5 right-6 font-condensed font-extrabold uppercase tracking-[0.18em] text-sm text-white/80">
                {EVENT.location} <span className="text-brand-yellow">◆</span> {EVENT.city}
              </span>

              {!playing && (heldByUser || !autoOk) && (
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label="Play highlight reel"
                  className="absolute inset-0 m-auto w-20 h-20 sm:w-24 sm:h-24 flex items-center justify-center bg-brand-yellow text-black poster-shadow-pink hover:bg-white transition-colors clip-corner"
                >
                  <Play size={40} fill="currentColor" className="ml-1" />
                </button>
              )}

              <div className="absolute bottom-4 left-3 right-3 sm:bottom-5 sm:left-5 sm:right-5 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={playing ? "Pause highlight reel" : "Play highlight reel"}
                  data-testid="recap-play-toggle"
                  className="w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center bg-black/70 border-2 border-white text-white hover:border-brand-cyan hover:text-brand-cyan transition-colors"
                >
                  {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
                </button>
                <button
                  type="button"
                  onClick={toggleSound}
                  aria-label={muted ? "Turn sound on" : "Turn sound off"}
                  aria-pressed={!muted}
                  data-testid="recap-sound-toggle"
                  className={`min-h-10 sm:min-h-11 inline-flex items-center gap-2 px-3 sm:px-4 border-2 font-condensed font-extrabold uppercase tracking-[0.14em] text-xs sm:text-sm transition-colors ${
                    muted
                      ? "bg-brand-yellow border-brand-yellow text-black hover:bg-black hover:text-brand-yellow"
                      : "bg-black/70 border-brand-yellow text-brand-yellow hover:bg-brand-yellow hover:text-black"
                  }`}
                >
                  {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
                  {muted ? "Sound on" : "Sound off"}
                </button>
              </div>

              <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1.5 bg-white/15">
                <div ref={barRef} className="h-full bg-brand-pink origin-left" style={{ transform: "scaleX(0)" }} />
              </div>
            </div>
          </div>
        </Reveal>

        <Reveal delay={0.12} className="mt-12 sm:mt-16 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-6">
          <p className="font-display uppercase text-3xl sm:text-5xl leading-none">
            Next gates open <span className="text-brand-cyan">{EVENT.date}</span>
          </p>
          <Link
            to="/register"
            data-testid="recap-register-btn"
            className="group min-h-14 inline-flex items-center justify-center gap-3 font-anton uppercase tracking-widest text-xl px-9 py-4 bg-brand-yellow text-black border-2 border-brand-yellow hover:bg-black hover:text-brand-yellow transition-colors poster-shadow-pink clip-corner"
          >
            Be in the next one
            <ArrowRight size={24} className="group-hover:translate-x-1 transition-transform" />
          </Link>
        </Reveal>
      </div>
    </section>
  );
}
