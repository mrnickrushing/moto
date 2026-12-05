import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, FileDown, FileSpreadsheet } from "lucide-react";
import api, { API } from "@/lib/api";
import { EVENT } from "@/data/rodeo";
import { groupByClass, rosterTotals, isPaid, money, paymentLabel } from "@/lib/roster";

// The roster prints in landscape so every column fits on a letter page. The
// rule is only in the document while this page is open, so the one-page-per-
// rider forms keep printing in portrait.
const PAGE_STYLE = `
@page { size: letter landscape; margin: 0.4in; }
@media print {
  .roster-table thead { display: table-header-group; }
  .roster-table tr { break-inside: avoid; }
}
`;

const today = () =>
  new Date().toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });

function Summary({ t }) {
  const cell = "border-2 border-black px-4 py-2";
  return (
    <div className="grid grid-cols-5 gap-0 mb-6 text-black" data-testid="roster-summary">
      <div className={cell}>
        <p className="text-[10px] uppercase tracking-widest text-neutral-600">Riders</p>
        <p className="text-xl font-extrabold">{t.riders}</p>
      </div>
      <div className={`${cell} border-l-0`}>
        <p className="text-[10px] uppercase tracking-widest text-neutral-600">Entries</p>
        <p className="text-xl font-extrabold">{t.entries}</p>
      </div>
      <div className={`${cell} border-l-0`}>
        <p className="text-[10px] uppercase tracking-widest text-neutral-600">Paid</p>
        <p className="text-xl font-extrabold">
          {t.paidRiders} <span className="text-sm font-semibold">· {money(t.paid)}</span>
        </p>
      </div>
      <div className={`${cell} border-l-0`}>
        <p className="text-[10px] uppercase tracking-widest text-neutral-600">Unpaid</p>
        <p className="text-xl font-extrabold">
          {t.unpaidRiders} <span className="text-sm font-semibold">· {money(t.owed)} owed</span>
        </p>
      </div>
      <div className={`${cell} border-l-0`}>
        <p className="text-[10px] uppercase tracking-widest text-neutral-600">Printed</p>
        <p className="text-sm font-bold mt-1">{today()}</p>
      </div>
    </div>
  );
}

function ClassTable({ group }) {
  const { cls, riders } = group;
  const paidHere = riders.filter(isPaid).length;
  const title = cls ? `${cls.cc} ${cls.label}` : "Other";
  return (
    <section className="mb-6" data-testid={`roster-class-${cls ? cls.id : "other"}`}>
      <div className="flex items-baseline justify-between border-b-4 border-black pb-1 mb-1 break-after-avoid">
        <h2 className="text-lg font-extrabold uppercase text-black">
          {title} {cls && <span className="font-semibold normal-case text-neutral-700">({cls.age})</span>}
        </h2>
        <p className="text-xs font-bold uppercase text-black">
          {riders.length} {riders.length === 1 ? "rider" : "riders"}
          {riders.length > 0 && ` · ${paidHere} paid · ${riders.length - paidHere} unpaid`}
        </p>
      </div>
      {riders.length === 0 ? (
        <p className="text-sm text-neutral-500 italic py-1">No riders entered.</p>
      ) : (
        <table className="roster-table w-full table-fixed border-collapse text-[12px] text-black">
          <colgroup>
            <col style={{ width: "3%" }} />
            <col style={{ width: "17%" }} />
            <col style={{ width: "4%" }} />
            <col style={{ width: "16%" }} />
            <col style={{ width: "11%" }} />
            <col style={{ width: "22%" }} />
            <col style={{ width: "9%" }} />
            <col style={{ width: "12%" }} />
            <col style={{ width: "4%" }} />
          </colgroup>
          <thead>
            <tr className="text-left text-[9px] uppercase tracking-widest text-neutral-600">
              <th className="py-1 pr-2">#</th>
              <th className="py-1 pr-2">Rider</th>
              <th className="py-1 pr-2">Age</th>
              <th className="py-1 pr-2">Parent / Guardian</th>
              <th className="py-1 pr-2">Phone</th>
              <th className="py-1 pr-2">Emergency contact</th>
              <th className="py-1 pr-2">Payment</th>
              <th className="py-1 pr-2 text-right">Status</th>
              <th className="py-1 text-center">In</th>
            </tr>
          </thead>
          <tbody>
            {riders.map((r, i) => (
              <tr key={r.id} className="border-t border-neutral-400 align-top">
                <td className="py-1 pr-2 text-neutral-500">{i + 1}</td>
                <td className="py-1 pr-2 font-bold">
                  {r.rider_name}
                  {cls?.group === "team" && r.teammate_name ? (
                    <span className="block font-semibold">
                      &amp; {r.teammate_name}
                      {r.teammate_signed ? "" : <span className="font-normal italic"> (signs waiver at check-in)</span>}
                    </span>
                  ) : null}
                  {r.waiver_signed ? null : <span className="block font-normal italic text-[10px]">No waiver on file</span>}
                </td>
                <td className="py-1 pr-2">{r.age}</td>
                <td className="py-1 pr-2">{r.parent_guardian || "—"}</td>
                <td className="py-1 pr-2 whitespace-nowrap">{r.phone}</td>
                <td className="py-1 pr-2">
                  {r.emergency_name}
                  {r.emergency_relationship ? ` (${r.emergency_relationship})` : ""}
                  <span className="block whitespace-nowrap">{r.emergency_phone}</span>
                </td>
                <td className="py-1 pr-2">{paymentLabel(r.payment_method)}</td>
                <td className="py-1 pr-2 text-right font-extrabold whitespace-nowrap">
                  {isPaid(r) ? `PAID ${money(r.total)}` : `UNPAID ${money(r.total)}`}
                </td>
                <td className="py-1 text-center">☐</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default function AdminRoster() {
  const [regs, setRegs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const { data } = await api.get("/admin/registrations");
      setRegs(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // "Save as PDF" names the file after the document title.
  useEffect(() => {
    const previous = document.title;
    const stamp = new Date().toISOString().slice(0, 10);
    document.title = `MOTO Mayhem Rider Roster ${stamp}`;
    return () => {
      document.title = previous;
    };
  }, []);

  const groups = groupByClass(regs);
  const totals = rosterTotals(regs);

  return (
    <div className="min-h-screen bg-white text-black" data-testid="roster-page">
      <style>{PAGE_STYLE}</style>
      <div className="print:hidden sticky top-0 z-10 bg-neutral-100 border-b border-neutral-300 px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
        <Link to="/admin" className="inline-flex items-center gap-2 text-sm font-semibold text-neutral-700 hover:text-black">
          <ArrowLeft size={16} /> Back to Admin
        </Link>
        <div className="flex items-center gap-3">
          <p className="hidden md:block text-xs text-neutral-600">
            In the print window, choose <b>Save as PDF</b> to download it.
          </p>
          <a
            href={`${API}/admin/roster.xlsx`}
            download
            data-testid="roster-excel"
            className="inline-flex items-center gap-2 border-2 border-black text-black text-sm font-bold uppercase tracking-wide px-4 py-1.5"
          >
            <FileSpreadsheet size={16} /> Excel
          </a>
          <button
            onClick={() => window.print()}
            disabled={loading || error}
            data-testid="roster-pdf"
            className="inline-flex items-center gap-2 bg-black text-white text-sm font-bold uppercase tracking-wide px-5 py-2 disabled:opacity-40"
          >
            <FileDown size={16} /> PDF / Print
          </button>
        </div>
      </div>

      <div className="max-w-[1100px] mx-auto p-4 sm:p-8 print:p-0 print:max-w-none">
        <header className="flex items-end justify-between gap-6 border-b-4 border-black pb-2 mb-4">
          <div>
            <p className="font-display uppercase leading-none tracking-tight text-3xl">
              <span>MOTO </span>
              <span style={{ color: "#d81f63" }}>MAYHEM </span>
              <span style={{ color: "#10aeb4" }}>RODEO</span>
            </p>
            <h1 className="text-xl font-extrabold uppercase tracking-wide mt-2">Rider roster by class</h1>
          </div>
          <div className="text-right text-[11px] leading-snug text-neutral-700">
            <p className="font-bold text-black">{EVENT.date}</p>
            <p>{EVENT.location}</p>
            <p>{EVENT.city}</p>
          </div>
        </header>

        {loading ? (
          <p className="text-neutral-500">Loading…</p>
        ) : error ? (
          <p className="text-red-600">Failed to load. Make sure you're logged in as admin.</p>
        ) : (
          <>
            <Summary t={totals} />
            {regs.length === 0 && <p className="text-neutral-500 mb-4">No riders registered yet.</p>}
            {groups.map((g) => (
              <ClassTable key={g.key} group={g} />
            ))}
            <p className="text-[10px] text-neutral-500 mt-4">
              A rider entered in more than one class is listed under each class. Their payment covers all of
              their classes, so the riders and money in the summary count each rider once.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
