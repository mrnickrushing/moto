import { useState, useEffect, useCallback, lazy, Suspense } from "react";
import { useNavigate, Link } from "react-router-dom";
import { toast } from "sonner";
import {
  LogOut,
  Users,
  DollarSign,
  Ticket,
  Clock,
  Trash2,
  Check,
  ExternalLink,
  Printer,
  FileSpreadsheet,
  Settings,
  ListOrdered,
  FileSignature,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import api, { API } from "@/lib/api";
import InstallAdminApp from "@/components/InstallAdminApp";
import { paymentLabel } from "@/lib/roster";

// Lazy-loaded so recharts (and everything AdminAnalyticsTab pulls in) ships
// as its own chunk, fetched only when an admin opens this tab — public site
// visitors never download it.
const AdminAnalyticsTab = lazy(() => import("./AdminAnalyticsTab"));

function Stat({ icon: Icon, label, value, accent }) {
  return (
    <div className="border-2 border-ink-800 bg-black p-6" data-testid={`stat-${label.toLowerCase().replace(/\s/g, "-")}`}>
      <Icon className={accent} size={26} />
      <p className="font-mono font-extrabold text-4xl mt-4 tabular-nums">{value}</p>
      <p className="font-mono uppercase text-[10px] tracking-[0.2em] text-zinc-500 mt-1">{label}</p>
    </div>
  );
}

export default function AdminDashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [regs, setRegs] = useState([]);
  const [sponsors, setSponsors] = useState([]);
  const [messages, setMessages] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("registrations");

  const load = useCallback(async () => {
    try {
      const [r, s, sp, m] = await Promise.all([
        api.get("/admin/registrations"),
        api.get("/admin/stats"),
        api.get("/admin/sponsor-inquiries"),
        api.get("/admin/contacts"),
      ]);
      setRegs(r.data);
      setStats(s.data);
      setSponsors(sp.data);
      setMessages(m.data);
    } catch (e) {
      toast.error("Failed to load data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const doLogout = async () => {
    await logout();
    navigate("/admin/login");
  };

  const togglePaid = async (reg) => {
    const next = reg.payment_status === "paid" ? "pending" : "paid";
    try {
      await api.patch(`/admin/registrations/${reg.id}`, { payment_status: next });
      toast.success(`Marked ${next}`);
      load();
    } catch (e) {
      toast.error("Update failed");
    }
  };

  const remove = async (id) => {
    if (!window.confirm("Delete this registration?")) return;
    try {
      await api.delete(`/admin/registrations/${id}`);
      toast.success("Deleted");
      load();
    } catch (e) {
      toast.error("Delete failed");
    }
  };

  const tabBtn = (active) =>
    `px-4 py-2 font-mono uppercase text-xs tracking-widest transition-colors ${
      active ? "bg-brand-yellow text-black" : "text-zinc-400 hover:text-white"
    }`;

  return (
    <div data-testid="admin-dashboard" className="min-h-screen bg-ink-950">
      <div className="noise-overlay" />
      <header className="border-b-2 border-ink-800 bg-black sticky top-0 z-40">
        <div className="max-w-[1600px] mx-auto px-5 sm:px-8 h-20 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link to="/" className="font-display uppercase text-2xl">
              <span className="text-brand-yellow">MOTO</span>
              <span className="text-brand-pink">MAYHEM</span>
            </Link>
            <span className="font-mono uppercase text-xs tracking-[0.2em] text-zinc-500 hidden sm:inline">/ Admin</span>
          </div>
          <div className="flex items-center gap-5">
            <span className="font-mono text-xs text-zinc-500 hidden sm:inline">{user?.email}</span>
            <Link data-testid="admin-settings-link" to="/admin/settings" className="flex items-center gap-2 font-mono uppercase text-xs tracking-widest text-zinc-300 hover:text-brand-cyan transition-colors">
              <Settings size={16} /> <span className="hidden sm:inline">Settings</span>
            </Link>
            <button data-testid="admin-logout" onClick={doLogout} className="flex items-center gap-2 font-mono uppercase text-xs tracking-widest text-zinc-300 hover:text-brand-pink transition-colors">
              <LogOut size={16} /> <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1600px] mx-auto px-5 sm:px-8 py-10">
        <InstallAdminApp />
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-5 mb-8">
          <h1 className="font-display uppercase text-5xl sm:text-6xl leading-none">
            {tab === "registrations" ? "Registrations" : tab === "sponsors" ? "Sponsors" : tab === "messages" ? "Messages" : "Analytics"}
          </h1>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex border-2 border-ink-800 overflow-x-auto">
              <button data-testid="tab-registrations" onClick={() => setTab("registrations")} className={tabBtn(tab === "registrations")}>
                Registrations ({regs.length})
              </button>
              <button data-testid="tab-sponsors" onClick={() => setTab("sponsors")} className={tabBtn(tab === "sponsors")}>
                Sponsors ({sponsors.length})
              </button>
              <button data-testid="tab-messages" onClick={() => setTab("messages")} className={tabBtn(tab === "messages")}>
                Messages ({messages.length})
              </button>
              <button data-testid="tab-analytics" onClick={() => setTab("analytics")} className={tabBtn(tab === "analytics")}>
                Analytics
              </button>
            </div>
            {tab === "registrations" && (
              <Link
                to="/admin/roster"
                data-testid="roster-link"
                className="inline-flex items-center gap-2 font-mono uppercase text-xs tracking-widest px-4 py-2 bg-brand-cyan text-black hover:bg-brand-yellow transition-colors shadow-[3px_3px_0px_#ec4899]"
              >
                <ListOrdered size={16} /> Roster PDF
              </Link>
            )}
            {(tab === "registrations" || tab === "sponsors") && (
              <a
                href={`${API}/admin/roster.xlsx`}
                download
                data-testid="excel-link"
                className="inline-flex items-center gap-2 font-mono uppercase text-xs tracking-widest px-4 py-2 bg-emerald-400 text-black hover:bg-brand-yellow transition-colors shadow-[3px_3px_0px_#ec4899]"
              >
                <FileSpreadsheet size={16} /> Excel
              </a>
            )}
            {(tab === "registrations" || tab === "sponsors") && (
              <Link
                to={`/admin/print/${tab}`}
                data-testid="print-link"
                className="inline-flex items-center gap-2 font-mono uppercase text-xs tracking-widest px-4 py-2 bg-brand-yellow text-black hover:bg-brand-cyan transition-colors shadow-[3px_3px_0px_#ec4899]"
              >
                <Printer size={16} /> {tab === "registrations" ? "Rider Forms" : "Print Sponsors"}
              </Link>
            )}
          </div>
        </div>

        {stats && tab === "registrations" && (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-px mb-10">
            <Stat icon={Users} label="Total Riders" value={stats.total_riders} accent="text-brand-cyan" />
            <Stat icon={Ticket} label="Total Entries" value={stats.total_entries} accent="text-brand-yellow" />
            <Stat icon={Check} label="Paid" value={stats.paid_count} accent="text-brand-yellow" />
            <Stat icon={Clock} label="Pending" value={stats.pending_count} accent="text-brand-pink" />
            <Stat icon={DollarSign} label="Revenue" value={`$${stats.revenue}`} accent="text-brand-cyan" />
          </div>
        )}

        {tab === "analytics" ? (
          <Suspense fallback={<p className="font-mono uppercase tracking-widest text-brand-yellow animate-pulse">Loading…</p>}>
            <AdminAnalyticsTab />
          </Suspense>
        ) : loading ? (
          <p className="font-mono uppercase tracking-widest text-brand-yellow animate-pulse">Loading…</p>
        ) : tab === "registrations" ? (
          regs.length === 0 ? (
            <div className="border-2 border-ink-800 p-16 text-center">
              <p className="font-mono uppercase tracking-widest text-zinc-500">No registrations yet.</p>
            </div>
          ) : (
            <>
            <ul className="sm:hidden space-y-3" data-testid="registrations-cards">
              {regs.map((r) => (
                <li key={r.id} className="border-2 border-ink-800 bg-black p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-bold text-white">{r.rider_name}</p>
                      <p className="font-mono text-xs text-zinc-500">Age {r.age}</p>
                      {r.waiver_signed ? (
                      <Link to={`/admin/waiver/${r.id}`} data-testid={`waiver-link-${r.id}`} className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-widest text-brand-cyan hover:text-brand-yellow">
                        <FileSignature size={12} /> Signed waiver
                      </Link>
                    ) : (
                      <span className="font-mono text-[10px] uppercase tracking-widest text-brand-pink">No waiver on file</span>
                    )}
                    {r.teammate_name ? (
                      <span className="block font-mono text-[11px] text-zinc-400">
                        Teammate: {r.teammate_name}
                        {r.teammate_signed ? "" : " (signs at check-in)"}
                      </span>
                    ) : null}
                    </div>
                    <span className={`font-mono text-[10px] uppercase tracking-widest px-2 py-1 border shrink-0 ${r.payment_status === "paid" ? "border-brand-yellow text-brand-yellow" : "border-brand-pink text-brand-pink"}`}>
                      {r.payment_status}
                    </span>
                  </div>
                  <div className="mt-3 space-y-0.5">
                    {(r.classes || []).map((c, i) => (
                      <span key={i} className="block font-mono text-xs text-zinc-300">{c}</span>
                    ))}
                  </div>
                  <div className="mt-3 text-sm text-zinc-400">
                    <a href={`tel:${r.phone}`} className="font-mono text-xs text-brand-cyan">{r.phone}</a>
                    <p className="break-all text-xs">{r.email}</p>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <p className="font-mono font-bold text-brand-yellow">
                      ${r.total} <span className="text-[10px] uppercase text-zinc-500">{paymentLabel(r.payment_method)}</span>
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => togglePaid(r)}
                        className="h-10 px-3 border-2 border-ink-800 flex items-center gap-2 font-mono uppercase text-[10px] tracking-widest hover:border-brand-yellow hover:text-brand-yellow transition-colors"
                      >
                        <Check size={16} /> {r.payment_status === "paid" ? "Unpay" : "Paid"}
                      </button>
                      <button
                        onClick={() => remove(r.id)}
                        title="Delete"
                        className="w-10 h-10 border-2 border-ink-800 flex items-center justify-center hover:border-brand-pink hover:text-brand-pink transition-colors"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="hidden sm:block border-2 border-ink-800 overflow-x-auto" data-testid="registrations-table">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-black font-mono uppercase text-[10px] tracking-[0.2em] text-zinc-500">
                    <th className="p-4">Rider</th>
                    <th className="p-4">Contact</th>
                    <th className="p-4">Classes</th>
                    <th className="p-4">Method</th>
                    <th className="p-4 text-right">Total</th>
                    <th className="p-4">Status</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {regs.map((r) => (
                    <tr key={r.id} data-testid={`reg-row-${r.id}`} className="border-t border-ink-800 hover:bg-black/50 transition-colors align-top">
                      <td className="p-4">
                        <p className="font-bold text-white">{r.rider_name}</p>
                        <p className="font-mono text-xs text-zinc-500">Age {r.age}</p>
                        {r.waiver_signed ? (
                      <Link to={`/admin/waiver/${r.id}`} data-testid={`waiver-link-${r.id}`} className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-widest text-brand-cyan hover:text-brand-yellow">
                        <FileSignature size={12} /> Signed waiver
                      </Link>
                    ) : (
                      <span className="font-mono text-[10px] uppercase tracking-widest text-brand-pink">No waiver on file</span>
                    )}
                    {r.teammate_name ? (
                      <span className="block font-mono text-[11px] text-zinc-400">
                        Teammate: {r.teammate_name}
                        {r.teammate_signed ? "" : " (signs at check-in)"}
                      </span>
                    ) : null}
                      </td>
                      <td className="p-4 text-sm text-zinc-400">
                        <p className="break-all">{r.email}</p>
                        <p className="font-mono text-xs">{r.phone}</p>
                      </td>
                      <td className="p-4 text-sm text-zinc-300 max-w-[220px]">
                        {(r.classes || []).map((c, i) => (
                          <span key={i} className="block font-mono text-xs">{c}</span>
                        ))}
                      </td>
                      <td className="p-4 font-mono text-xs uppercase text-zinc-400">
                        {paymentLabel(r.payment_method)}
                      </td>
                      <td className="p-4 text-right font-mono font-bold text-brand-yellow">${r.total}</td>
                      <td className="p-4">
                        <span className={`font-mono text-[10px] uppercase tracking-widest px-2 py-1 border ${r.payment_status === "paid" ? "border-brand-yellow text-brand-yellow" : "border-brand-pink text-brand-pink"}`}>
                          {r.payment_status}
                        </span>
                      </td>
                      <td className="p-4">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            data-testid={`toggle-paid-${r.id}`}
                            onClick={() => togglePaid(r)}
                            title="Toggle paid"
                            className="w-9 h-9 border-2 border-ink-800 flex items-center justify-center hover:border-brand-yellow hover:text-brand-yellow transition-colors"
                          >
                            <Check size={16} />
                          </button>
                          <button
                            data-testid={`delete-${r.id}`}
                            onClick={() => remove(r.id)}
                            title="Delete"
                            className="w-9 h-9 border-2 border-ink-800 flex items-center justify-center hover:border-brand-pink hover:text-brand-pink transition-colors"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )
        ) : tab === "messages" ? (
          messages.length === 0 ? (
            <div className="border-2 border-ink-800 p-16 text-center">
              <p className="font-mono uppercase tracking-widest text-zinc-500">No messages yet.</p>
            </div>
          ) : (
            <ul className="space-y-3" data-testid="messages-list">
              {messages.map((m) => (
                <li key={m.id} className="border-2 border-ink-800 bg-black p-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <p className="font-bold text-white">
                      {m.name}{" "}
                      <a href={`mailto:${m.email}`} className="font-mono text-sm text-brand-cyan break-all hover:text-brand-yellow">{m.email}</a>
                    </p>
                    <p className="font-mono text-xs text-zinc-500">{m.created_at ? new Date(m.created_at).toLocaleString() : ""}</p>
                  </div>
                  <p className="mt-3 text-sm text-zinc-300 whitespace-pre-wrap break-words">{m.message}</p>
                </li>
              ))}
            </ul>
          )
        ) : sponsors.length === 0 ? (
          <div className="border-2 border-ink-800 p-16 text-center">
            <p className="font-mono uppercase tracking-widest text-zinc-500">No sponsor inquiries yet.</p>
          </div>
        ) : (
          <div className="border-2 border-ink-800 overflow-x-auto" data-testid="sponsors-table">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-black font-mono uppercase text-[10px] tracking-[0.2em] text-zinc-500">
                  <th className="p-4">Business</th>
                  <th className="p-4">Contact</th>
                  <th className="p-4">Tier</th>
                  <th className="p-4 text-right">Paid</th>
                  <th className="p-4">Message</th>
                </tr>
              </thead>
              <tbody>
                {sponsors.map((s) => (
                  <tr key={s.id} data-testid={`sponsor-row-${s.id}`} className="border-t border-ink-800 hover:bg-black/50 transition-colors align-top">
                    <td className="p-4 font-bold text-white">{s.business_name}</td>
                    <td className="p-4 text-sm text-zinc-400">
                      <p>{s.contact_name}</p>
                      <p className="break-all">{s.email}</p>
                      <p className="font-mono text-xs">{s.phone}</p>
                    </td>
                    <td className="p-4 font-mono text-xs uppercase text-brand-pink">{s.tier}</td>
                    <td className="p-4 text-right font-mono">
                      {s.total ? (
                        <>
                          <span className="font-bold text-brand-yellow">${s.total}</span>
                          <span className="block text-[10px] uppercase text-zinc-500">
                            {s.payment_status === "paid" ? paymentLabel(s.payment_method) : s.payment_status}
                          </span>
                        </>
                      ) : (
                        <span className="text-zinc-600">—</span>
                      )}
                    </td>
                    <td className="p-4 text-sm text-zinc-300 max-w-[360px] whitespace-pre-wrap">{s.message || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Link to="/" className="inline-flex items-center gap-2 mt-8 font-mono uppercase text-xs tracking-widest text-brand-cyan hover:text-brand-yellow transition-colors">
          View public site <ExternalLink size={14} />
        </Link>
      </main>
    </div>
  );
}
