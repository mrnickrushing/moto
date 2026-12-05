import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Printer } from "lucide-react";
import api from "@/lib/api";
import { SignatureMark } from "@/components/SignaturePad";
import { EVENT } from "@/data/rodeo";

const when = (iso) => {
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" });
};

function Fact({ label, value }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-widest text-neutral-500">{label}</p>
      <p className="text-[15px] font-semibold text-black">{value || "—"}</p>
    </div>
  );
}

// A signature over its line, with who signed and when.
function SignedLine({ signature, name, role, date, testid }) {
  return (
    <div className="grid grid-cols-[1fr_auto] gap-8 items-end mt-6 break-inside-avoid" data-testid={testid}>
      <div>
        <div className="h-20 flex items-end text-black">
          <SignatureMark signature={signature} name={name} className={signature?.method === "typed" ? "text-4xl" : "h-20 w-auto"} />
        </div>
        <div className="border-t-2 border-black pt-1">
          <p className="text-sm font-bold text-black">{name}</p>
          <p className="text-[10px] uppercase tracking-widest text-neutral-500">
            {role} · {signature?.method === "typed" ? "typed signature" : "drawn signature"}
          </p>
        </div>
      </div>
      <div className="border-t-2 border-black pt-1 min-w-[150px]">
        <p className="text-sm font-bold text-black">{date}</p>
        <p className="text-[10px] uppercase tracking-widest text-neutral-500">Date signed</p>
      </div>
    </div>
  );
}

export default function AdminWaiver() {
  const { id } = useParams();
  const [reg, setReg] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    api
      .get(`/admin/registrations/${id}/agreements`)
      .then(({ data }) => live && setReg(data))
      .catch(() => live && setError("That registration could not be loaded."));
    return () => {
      live = false;
    };
  }, [id]);

  const signed = reg?.agreements;
  const doc = signed?.document;
  const role = signed?.signer_role === "parent_guardian" ? `Parent / guardian of ${reg?.rider_name}` : "Rider";
  const date = signed ? when(signed.signed_at) : "";

  return (
    <div className="min-h-screen bg-neutral-200 print:bg-white text-black" data-testid="admin-waiver-page">
      <div className="max-w-[850px] mx-auto px-5 py-6 print:hidden flex items-center justify-between">
        <Link to="/admin" className="inline-flex items-center gap-2 text-sm font-semibold text-neutral-700 hover:text-black">
          <ArrowLeft size={16} /> Back to admin
        </Link>
        {signed && (
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 bg-black text-white px-4 py-2 text-sm font-bold uppercase tracking-widest"
          >
            <Printer size={16} /> Print / Save PDF
          </button>
        )}
      </div>

      <div className="max-w-[850px] mx-auto bg-white p-10 print:p-0 shadow-xl print:shadow-none mb-10">
        {error ? (
          <p className="font-semibold">{error}</p>
        ) : !reg ? (
          <p className="text-neutral-500">Loading…</p>
        ) : (
          <>
            <header className="border-b-4 border-black pb-3 mb-6 flex items-end justify-between gap-6">
              <div>
                <p className="font-display uppercase text-4xl leading-none tracking-tight">
                  MOTO <span style={{ color: "#d81f63" }}>MAYHEM</span> <span style={{ color: "#10aeb4" }}>RODEO</span>
                </p>
                <p className="font-condensed font-extrabold uppercase tracking-[0.2em] text-[11px] text-neutral-600 mt-2">
                  Signed waiver &amp; rules
                </p>
              </div>
              <div className="text-right text-[11px] leading-snug text-neutral-700">
                <p className="font-bold text-black">{EVENT.date}</p>
                <p>{EVENT.location}</p>
                <p>{EVENT.city}</p>
              </div>
            </header>

            <div className="grid grid-cols-3 gap-4 mb-8">
              <Fact label="Rider" value={reg.rider_name} />
              <Fact label="Date of birth" value={reg.date_of_birth} />
              <Fact label={`Age on ${EVENT.ageCutoffShort}`} value={reg.age} />
              <Fact label="Parent / guardian" value={reg.parent_guardian} />
              <Fact label="Entered" value={(reg.classes || []).join(", ")} />
              {reg.teammate_name ? <Fact label="Teammate" value={`${reg.teammate_name} (born ${reg.teammate_date_of_birth})`} /> : null}
            </div>

            {!signed ? (
              <div className="border-2 border-black p-6" data-testid="no-waiver">
                <p className="text-lg font-extrabold uppercase">No signed waiver on file</p>
                <p className="text-sm text-neutral-700 mt-2">
                  This rider registered before the waiver was signed online. Have them sign a paper waiver and the rules at check-in.
                </p>
              </div>
            ) : (
              <>
                <section className="mb-10">
                  <h1 className="text-xl font-extrabold uppercase tracking-wide mb-3">{doc.waiver.title}</h1>
                  <div className="space-y-3 text-[13px] leading-relaxed">
                    {doc.waiver.paragraphs.map((p, i) => (
                      <p key={i}>{p}</p>
                    ))}
                  </div>
                  <SignedLine signature={signed.waiver_signature} name={signed.signer_name} role={role} date={date} testid="waiver-signed-line" />
                </section>

                <section className="mb-10">
                  <h1 className="text-xl font-extrabold uppercase tracking-wide mb-3">{doc.rules.title}</h1>
                  <ol className="border-2 border-black divide-y divide-neutral-400">
                    {doc.rules.items.map((rule, i) => (
                      <li key={i} className="flex items-stretch break-inside-avoid">
                        <span className="shrink-0 w-16 flex items-center justify-center border-r-2 border-black font-brush text-xl" data-testid={`initialed-${i}`}>
                          {signed.initials}
                        </span>
                        <p className="flex-1 px-3 py-2 text-[13px] leading-relaxed">
                          <span className="font-bold mr-2">{i + 1}.</span>
                          {rule}
                        </p>
                      </li>
                    ))}
                  </ol>
                  <SignedLine signature={signed.rules_signature} name={signed.signer_name} role={role} date={date} testid="rules-signed-line" />
                </section>

                {reg.teammate_name ? (
                  <section className="mb-10 break-inside-avoid">
                    <h1 className="text-xl font-extrabold uppercase tracking-wide mb-1">Ranch Wrangler teammate</h1>
                    {signed.teammate_signature ? (
                      <>
                        <p className="text-[13px]">{reg.teammate_name} agrees to the waiver and the rules above.</p>
                        <SignedLine signature={signed.teammate_signature} name={reg.teammate_name} role="Teammate" date={date} testid="teammate-signed-line" />
                      </>
                    ) : (
                      <div className="border-2 border-dashed border-black p-5 mt-3" data-testid="teammate-unsigned">
                        <p className="font-extrabold uppercase">Teammate has not signed yet</p>
                        <p className="text-[13px] mt-1">{reg.teammate_name} signs at check-in:</p>
                        <p className="mt-10 border-t-2 border-black pt-1 text-[10px] uppercase tracking-widest text-neutral-500">
                          Signature · Date
                        </p>
                      </div>
                    )}
                  </section>
                ) : null}

                <footer className="border-t-2 border-black pt-3 text-[10px] leading-relaxed text-neutral-600 break-inside-avoid" data-testid="signing-record">
                  <p className="font-bold uppercase tracking-widest text-black mb-1">Signing record</p>
                  <p>Signed online at registration on {date} by {signed.signer_name}.</p>
                  <p>From IP address {signed.ip || "unknown"} · {signed.user_agent || "browser not recorded"}</p>
                  <p>Wording version {signed.version} · fingerprint {signed.text_sha256}</p>
                </footer>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
