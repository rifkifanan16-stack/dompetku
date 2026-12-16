import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";

/* ───────── Types ───────── */
type TxType = "expense" | "income";
type Tab = "overview" | "transactions" | "analytics";
interface Tx {
  id: string;
  type: TxType;
  amount: number;
  category: string;
  note: string;
  date: string; // YYYY-MM-DD (local)
}
interface Cat {
  id: string;
  label: string;
  icon: string;
  types: TxType[];
}

/* ───────── Constants ───────── */
const STORAGE_KEY = "finance-tracker:v1";
const THEME_KEY = "finance-tracker:theme";
const BACKUP_VERSION = 1;

const CATEGORIES: Cat[] = [
  { id: "food", label: "Food", icon: "🍜", types: ["expense"] },
  { id: "transport", label: "Transport", icon: "🛵", types: ["expense"] },
  { id: "bills", label: "Bills", icon: "💡", types: ["expense"] },
  { id: "shopping", label: "Shopping", icon: "🛍️", types: ["expense"] },
  { id: "entertainment", label: "Entertainment", icon: "🎬", types: ["expense"] },
  { id: "salary", label: "Salary", icon: "💼", types: ["income"] },
  { id: "freelance", label: "Freelance", icon: "💻", types: ["income"] },
  { id: "other", label: "Other", icon: "✨", types: ["expense", "income"] },
];
const catOf = (id: string) => CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1];

/* ───────── Helpers ───────── */
const idr = new Intl.NumberFormat("id-ID");
const formatIDR = (n: number) => `${n < 0 ? "-" : ""}Rp ${idr.format(Math.abs(n))}`;
const pad = (n: number) => String(n).padStart(2, "0");
const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const formatDate = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short" });
const formatMonth = (d: Date) => d.toLocaleDateString("id-ID", { month: "long", year: "numeric" });
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function seed(): Tx[] {
  const now = new Date();
  const day = (back: number) => toISO(new Date(now.getFullYear(), now.getMonth(), Math.max(1, now.getDate() - back)));
  const mk = (type: TxType, amount: number, category: string, note: string, back: number): Tx => ({
    id: uid(), type, amount, category, note, date: day(back),
  });
  return [
    mk("income", 8500000, "salary", "Gaji bulanan", 12),
    mk("income", 1750000, "freelance", "Proyek desain logo", 8),
    mk("expense", 45000, "food", "Makan siang nasi padang", 5),
    mk("expense", 120000, "transport", "Isi bensin", 3),
    mk("expense", 650000, "bills", "Listrik & internet", 2),
    mk("expense", 289000, "shopping", "Kaos & celana", 0),
  ];
}

function loadTxs(): Tx[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return seed();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return seed();
    return parsed.filter(
      (t): t is Tx =>
        t && typeof t.id === "string" && (t.type === "income" || t.type === "expense") &&
        typeof t.amount === "number" && typeof t.date === "string"
    );
  } catch {
    return seed();
  }
}

function loadDark(): boolean {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v) return v === "dark";
  } catch { /* ignore */ }
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;
}

/* ───────── Icons ───────── */
const Icon = ({ d, className = "w-5 h-5" }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <path d={d} />
  </svg>
);
const ICONS = {
  home: "M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  plus: "M12 5v14M5 12h14",
  sun: "M12 3v2M12 19v2M5 12H3M21 12h-2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  moon: "M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z",
  left: "M15 18l-6-6 6-6",
  right: "M9 18l6-6-6-6",
  close: "M6 6l12 12M18 6L6 18",
  sliders: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3",
};

/* ───────── App ───────── */
export default function App() {
  const [txs, setTxs] = useState<Tx[]>(loadTxs);
  const [dark, setDark] = useState<boolean>(loadDark);
  const [tab, setTab] = useState<Tab>("overview");
  const [month, setMonth] = useState<Date>(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [sheet, setSheet] = useState<{ open: boolean; editing: Tx | null }>({ open: false, editing: null });
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(txs)); } catch { /* storage unavailable */ }
  }, [txs]);
  useEffect(() => {
    try { localStorage.setItem(THEME_KEY, dark ? "dark" : "light"); } catch { /* ignore */ }
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0a0a0a" : "#f5f5f4");
  }, [dark]);

  const stats = useMemo(() => {
    const key = monthKey(month);
    let income = 0, expense = 0, balance = 0;
    for (const t of txs) {
      const v = t.type === "income" ? t.amount : -t.amount;
      balance += v;
      if (t.date.startsWith(key)) t.type === "income" ? (income += t.amount) : (expense += t.amount);
    }
    return { income, expense, balance };
  }, [txs, month]);

  const recent = useMemo(
    () => [...txs].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)).slice(0, 5),
    [txs]
  );

  const shiftMonth = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));
  const replaceTxs = (next: Tx[], theme?: "light" | "dark") => {
    setTxs(next);
    if (theme) setDark(theme === "dark");
  };
  const openAdd = () => setSheet({ open: true, editing: null });
  const openEdit = (t: Tx) => setSheet({ open: true, editing: t });
  const closeSheet = () => setSheet((s) => ({ ...s, open: false }));
  const saveTx = (t: Omit<Tx, "id">) => {
    const editId = sheet.editing?.id;
    setTxs((p) => (editId ? p.map((x) => (x.id === editId ? { ...x, ...t } : x)) : [{ ...t, id: uid() }, ...p]));
  };
  const deleteTx = () => {
    const editId = sheet.editing?.id;
    if (editId) setTxs((p) => p.filter((x) => x.id !== editId));
    closeSheet();
  };

  /* theme tokens */
  const th = dark
    ? { page: "bg-neutral-950 text-neutral-100", glass: "bg-white/[0.06] border-white/10", sub: "text-neutral-400", chip: "bg-white/10", hover: "active:bg-white/10" }
    : { page: "bg-stone-100 text-neutral-900", glass: "bg-white/70 border-black/[0.06]", sub: "text-neutral-500", chip: "bg-black/[0.05]", hover: "active:bg-black/5" };

  const navItems: { id: Tab; label: string; icon: string }[] = [
    { id: "overview", label: "Overview", icon: ICONS.home },
    { id: "transactions", label: "Transactions", icon: ICONS.list },
    { id: "analytics", label: "Analytics", icon: ICONS.chart },
  ];

  const NavBtn = ({ n }: { n: (typeof navItems)[number] }) => (
    <button
      onClick={() => setTab(n.id)}
      aria-current={tab === n.id ? "page" : undefined}
      className={`flex-1 flex flex-col items-center gap-1 py-2 text-[11px] font-medium transition active:scale-95 ${
        tab === n.id ? (dark ? "text-teal-300" : "text-teal-700") : th.sub
      }`}
    >
      <Icon d={n.icon} />
      {n.label}
    </button>
  );

  return (
    <div className={`min-h-[100dvh] w-full flex justify-center ${dark ? "bg-black" : "bg-stone-200"}`}>
      <div className={`relative w-full max-w-[480px] h-[100dvh] overflow-hidden flex flex-col ${th.page} sm:border-x ${dark ? "border-white/10" : "border-black/5"}`}>
        {/* Header */}
        <header className="flex items-center justify-between gap-1.5 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
          <h1 className="shrink-0 text-lg font-semibold tracking-tight">Dompetku</h1>
          <div className={`flex items-center rounded-full border backdrop-blur-xl ${th.glass}`}>
            <button aria-label="Previous month" onClick={() => shiftMonth(-1)} className="p-1.5 active:scale-90 transition"><Icon d={ICONS.left} className="w-4 h-4" /></button>
            <span className="min-w-[104px] text-center text-[13px] font-medium capitalize">{formatMonth(month)}</span>
            <button aria-label="Next month" onClick={() => shiftMonth(1)} className="p-1.5 active:scale-90 transition"><Icon d={ICONS.right} className="w-4 h-4" /></button>
          </div>
          <div className="flex shrink-0 gap-1.5">
            <button
              aria-label="Toggle theme"
              onClick={() => setDark((d) => !d)}
              className={`p-2 rounded-full border backdrop-blur-xl active:scale-90 transition ${th.glass}`}
            >
              <Icon d={dark ? ICONS.sun : ICONS.moon} className="w-4 h-4" />
            </button>
            <button
              aria-label="Settings"
              onClick={() => setSettingsOpen(true)}
              className={`p-2 rounded-full border backdrop-blur-xl active:scale-90 transition ${th.glass}`}
            >
              <Icon d={ICONS.sliders} className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+7rem)]">
          {tab === "overview" && (
            <div className="space-y-5">
              <section className={`rounded-3xl p-5 ${dark ? "bg-teal-900/60 border border-teal-400/20" : "bg-teal-800 text-white"} backdrop-blur-xl`}>
                <p className="text-sm text-teal-100/80">Total Balance</p>
                <p className="mt-1 text-[32px] leading-tight font-semibold tabular-nums tracking-tight text-white">{formatIDR(stats.balance)}</p>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-white/10 p-3">
                    <p className="text-xs text-teal-100/80">Monthly Income</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums text-white">{formatIDR(stats.income)}</p>
                  </div>
                  <div className="rounded-2xl bg-white/10 p-3">
                    <p className="text-xs text-teal-100/80">Monthly Expense</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums text-white">{formatIDR(stats.expense)}</p>
                  </div>
                </div>
              </section>

              <section>
                <div className="flex items-baseline justify-between px-1 pb-2">
                  <h2 className="text-base font-semibold">Recent transactions</h2>
                  <button onClick={() => setTab("transactions")} className={`text-sm ${th.sub} active:scale-95 transition`}>See all</button>
                </div>
                {recent.length === 0 ? (
                  <div className={`rounded-2xl border p-6 text-center text-sm ${th.glass} ${th.sub}`}>No transactions yet. Tap + to add your first one.</div>
                ) : (
                  <ul className={`rounded-2xl border backdrop-blur-xl divide-y ${th.glass} ${dark ? "divide-white/10" : "divide-black/[0.06]"}`}>
                    {recent.map((t) => <TxRow key={t.id} t={t} dark={dark} sub={th.sub} chip={th.chip} onClick={() => openEdit(t)} />)}
                  </ul>
                )}
              </section>
            </div>
          )}

          {tab === "transactions" && (
            <TransactionsView txs={txs} month={month} dark={dark} th={th} onEdit={openEdit} />
          )}
          {tab === "analytics" && (
            <AnalyticsView txs={txs} month={month} dark={dark} th={th} />
          )}
        </main>

        {/* Bottom nav */}
        <nav className={`absolute inset-x-0 bottom-0 border-t backdrop-blur-xl pb-[env(safe-area-inset-bottom)] ${dark ? "bg-neutral-950/70 border-white/10" : "bg-white/70 border-black/[0.06]"}`}>
          <div className="flex items-end px-2">
            <NavBtn n={navItems[0]} />
            <NavBtn n={navItems[1]} />
            <div className="flex-1 flex justify-center">
              <button
                aria-label="Add transaction"
                onClick={openAdd}
                className={`-mt-7 mb-2 h-14 w-14 rounded-full flex items-center justify-center bg-teal-600 text-white shadow-lg shadow-teal-900/30 border-4 active:scale-95 transition ${dark ? "border-neutral-950" : "border-stone-100"}`}
              >
                <Icon d={ICONS.plus} className="w-6 h-6" />
              </button>
            </div>
            <NavBtn n={navItems[2]} />
          </div>
        </nav>

        <SettingsSheet open={settingsOpen} txs={txs} month={month} dark={dark} th={th} onClose={() => setSettingsOpen(false)} onReplace={replaceTxs} />
        <AddSheet open={sheet.open} editing={sheet.editing} dark={dark} th={th} onClose={closeSheet} onSave={saveTx} onDelete={deleteTx} />
      </div>
    </div>
  );
}

/* ───────── Components ───────── */
function TxRow({ t, dark, sub, chip, onClick }: { t: Tx; dark: boolean; sub: string; chip: string; onClick: () => void }) {
  const c = catOf(t.category);
  const income = t.type === "income";
  return (
    <li>
    <button onClick={onClick} className="w-full flex items-center gap-3 px-3.5 py-3 text-left transition active:scale-[0.99]">
      <span className={`h-10 w-10 shrink-0 rounded-full flex items-center justify-center text-lg ${chip}`}>{c.icon}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{t.note || c.label}</p>
        <p className={`text-xs ${sub}`}>{c.label} · {formatDate(t.date)}</p>
      </div>
      <p className={`text-sm font-semibold tabular-nums ${income ? (dark ? "text-emerald-400" : "text-emerald-600") : ""}`}>
        {income ? "+" : "-"}{formatIDR(t.amount)}
      </p>
    </button>
    </li>
  );
}

/* ───────── Settings: export / backup / restore / reset ───────── */
function download(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Quote cells; neutralise leading = + - @ so spreadsheets never run a note as a formula.
const csvCell = (v: string) => {
  const safe = /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
function toCSV(list: Tx[]) {
  const rows = list.map((t) =>
    [t.date, t.type === "income" ? "Income" : "Expense", csvCell(catOf(t.category).label), csvCell(t.note), String(t.amount)].join(",")
  );
  return "\uFEFF" + ["Date,Type,Category,Note,Amount", ...rows].join("\r\n") + "\r\n"; // BOM keeps UTF-8 intact in Excel
}

function parseBackup(text: string): { txs: Tx[]; theme?: "light" | "dark" } | string {
  let data: any;
  try { data = JSON.parse(text); } catch { return "This file isn't valid JSON."; }
  if (!data || typeof data !== "object" || data.app !== "dompetku") return "This doesn't look like a Dompetku backup.";
  if (typeof data.version !== "number" || data.version > BACKUP_VERSION) return "This backup was made by a newer version of the app.";
  if (!Array.isArray(data.transactions)) return "The backup has no transactions list.";
  const seen = new Set<string>();
  const txs: Tx[] = [];
  for (let i = 0; i < data.transactions.length; i++) {
    const t = data.transactions[i];
    const ok =
      t && typeof t.id === "string" && t.id !== "" &&
      (t.type === "income" || t.type === "expense") &&
      typeof t.amount === "number" && Number.isFinite(t.amount) && t.amount >= 0 &&
      typeof t.category === "string" && typeof t.note === "string" &&
      typeof t.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t.date) && !Number.isNaN(Date.parse(t.date));
    if (!ok) return `Transaction #${i + 1} is missing fields or has invalid values.`;
    const id = seen.has(t.id) ? uid() : t.id;
    seen.add(id);
    txs.push({
      id, type: t.type, amount: Math.round(t.amount), date: t.date, note: t.note.slice(0, 60),
      category: CATEGORIES.some((c) => c.id === t.category) ? t.category : "other",
    });
  }
  const theme = data.settings?.theme;
  return { txs, theme: theme === "dark" || theme === "light" ? theme : undefined };
}

type Pending =
  | { kind: "restore"; txs: Tx[]; theme?: "light" | "dark" }
  | { kind: "sample" }
  | { kind: "clear" };

function SettingsSheet({ open, txs, month, dark, th, onClose, onReplace }: {
  open: boolean; txs: Tx[]; month: Date; dark: boolean; th: Theme; onClose: () => void;
  onReplace: (next: Tx[], theme?: "light" | "dark") => void;
}) {
  const [scope, setScope] = useState<"all" | "month">("all");
  const [pending, setPending] = useState<Pending | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (open) { setPending(null); setMsg(null); } }, [open]);
  useEffect(() => { if (pending) panelRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [pending]);

  const key = monthKey(month);
  const scoped = scope === "all" ? txs : txs.filter((t) => t.date.startsWith(key));

  const exportCSV = () => {
    if (scoped.length === 0) return setMsg({ ok: false, text: "Nothing to export for this period." });
    const sorted = [...scoped].sort((a, b) => a.date.localeCompare(b.date));
    download(`dompetku-${scope === "all" ? "all" : key}.csv`, toCSV(sorted), "text/csv;charset=utf-8");
    setMsg({ ok: true, text: `Exported ${sorted.length} transactions to CSV.` });
  };
  const backup = () => {
    const payload = {
      app: "dompetku", version: BACKUP_VERSION, exportedAt: new Date().toISOString(),
      settings: { theme: dark ? "dark" : "light" }, transactions: txs,
    };
    download(`dompetku-backup-${toISO(new Date())}.json`, JSON.stringify(payload, null, 2), "application/json");
    setMsg({ ok: true, text: `Backed up ${txs.length} transactions.` });
  };
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow picking the same file again
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return setMsg({ ok: false, text: "That file is too large for a backup (max 5 MB)." });
    try {
      const result = parseBackup(await file.text());
      if (typeof result === "string") setMsg({ ok: false, text: result });
      else { setMsg(null); setPending({ kind: "restore", ...result }); }
    } catch {
      setMsg({ ok: false, text: "Couldn't read that file." });
    }
  };
  const confirm = () => {
    if (!pending) return;
    if (pending.kind === "restore") {
      onReplace(pending.txs, pending.theme);
      setMsg({ ok: true, text: `Restored ${pending.txs.length} transactions.` });
    } else if (pending.kind === "sample") {
      onReplace(seed());
      setMsg({ ok: true, text: "Sample data restored." });
    } else {
      onReplace([]);
      setMsg({ ok: true, text: "All transactions cleared." });
    }
    setPending(null);
  };

  const confirmText =
    pending?.kind === "restore" ? `Replace your ${txs.length} current transactions with ${pending.txs.length} from this backup? This overwrites the data on this device.`
    : pending?.kind === "sample" ? "Replace all transactions with the 6 sample transactions?"
    : `Delete all ${txs.length} transactions? This can't be undone, so back up first if you might need them.`;

  const Row = ({ icon, title, sub, onClick, danger }: { icon: string; title: string; sub: string; onClick: () => void; danger?: boolean }) => (
    <button onClick={onClick} className={`flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition active:scale-[0.98] ${dark ? "border-white/10 bg-white/5" : "border-black/[0.06] bg-black/[0.02]"}`}>
      <span className="text-lg">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className={`block text-sm font-medium ${danger ? (dark ? "text-red-400" : "text-red-600") : ""}`}>{title}</span>
        <span className={`block text-xs ${th.sub}`}>{sub}</span>
      </span>
    </button>
  );
  const heading = `px-1 pb-2 pt-5 text-xs font-medium ${th.sub}`;

  return (
    <div className={`absolute inset-0 z-40 ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
      <div onClick={onClose} className={`absolute inset-0 bg-black/40 backdrop-blur-sm transition-opacity duration-300 ${open ? "opacity-100" : "opacity-0"}`} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className={`absolute inset-x-0 bottom-0 max-h-[92%] overflow-y-auto rounded-t-3xl border-t backdrop-blur-2xl px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] transition-transform duration-300 ease-out ${open ? "translate-y-0" : "translate-y-full"} ${dark ? "bg-neutral-900/90 border-white/10" : "bg-white/90 border-black/[0.06]"}`}
      >
        <div className={`mx-auto mb-3 h-1 w-10 rounded-full ${dark ? "bg-white/20" : "bg-black/15"}`} />
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Settings</h2>
          <button aria-label="Close" onClick={onClose} className={`rounded-full p-2 transition active:scale-90 ${th.chip}`}><Icon d={ICONS.close} className="h-4 w-4" /></button>
        </div>

        {pending && (
          <div ref={panelRef} className={`mt-4 rounded-2xl border p-3 ${dark ? "border-red-400/30 bg-red-500/10" : "border-red-200 bg-red-50"}`}>
            <p className="text-sm font-medium">{pending.kind === "restore" ? "Restore this backup?" : pending.kind === "sample" ? "Restore sample data?" : "Clear all data?"}</p>
            <p className={`mt-0.5 text-xs ${th.sub}`}>{confirmText}</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button onClick={() => setPending(null)} className={`rounded-xl py-2.5 text-sm font-medium transition active:scale-95 ${th.chip}`}>Cancel</button>
              <button onClick={confirm} className="rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white transition active:scale-95">
                {pending.kind === "restore" ? "Replace data" : pending.kind === "sample" ? "Restore" : "Clear all"}
              </button>
            </div>
          </div>
        )}
        {msg && (
          <p role="status" className={`mt-4 rounded-2xl px-3 py-2 text-sm ${msg.ok ? (dark ? "bg-emerald-500/10 text-emerald-300" : "bg-emerald-50 text-emerald-700") : (dark ? "bg-red-500/10 text-red-300" : "bg-red-50 text-red-700")}`}>
            {msg.text}
          </p>
        )}

        <h3 className={heading}>Export</h3>
        <div className={`mb-2 grid grid-cols-2 rounded-2xl p-1 ${th.chip}`}>
          {([["all", "All time"], ["month", formatMonth(month)]] as const).map(([id, label]) => (
            <button key={id} onClick={() => setScope(id)} className={`truncate rounded-xl px-2 py-1.5 text-sm font-medium capitalize transition active:scale-95 ${scope === id ? (dark ? "bg-white/15" : "bg-white shadow-sm") : th.sub}`}>{label}</button>
          ))}
        </div>
        <Row icon="📄" title="Export CSV" sub={`${scoped.length} transactions · Date, Type, Category, Note, Amount`} onClick={exportCSV} />

        <h3 className={heading}>Backup</h3>
        <div className="space-y-2">
          <Row icon="💾" title="Backup JSON" sub="Download all transactions and settings" onClick={backup} />
          <Row icon="📥" title="Restore from JSON" sub="Choose a backup file; you'll confirm before it overwrites" onClick={() => fileRef.current?.click()} />
          <input ref={fileRef} type="file" accept="application/json,.json" onChange={onFile} className="hidden" />
        </div>

        <h3 className={heading}>Data</h3>
        <div className="space-y-2">
          <Row icon="🧪" title="Restore sample data" sub="Replace everything with 6 sample transactions" onClick={() => setPending({ kind: "sample" })} />
          <Row icon="🗑️" title="Clear all transactions" sub="Start from an empty tracker" onClick={() => setPending({ kind: "clear" })} danger />
        </div>

        <p className={`mt-5 px-1 text-xs leading-relaxed ${th.sub}`}>
          Data is stored on this device only and works offline. To install: on iPhone tap Share, then Add to Home Screen; on Android open the browser menu, then Install app.
        </p>
      </div>
    </div>
  );
}

const dayLabel = (iso: string) => {
  const now = new Date();
  if (iso === toISO(now)) return "Today";
  if (iso === toISO(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return "Yesterday";
  return new Date(iso + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};

function TransactionsView({ txs, month, dark, th, onEdit }: {
  txs: Tx[]; month: Date; dark: boolean; th: Theme; onEdit: (t: Tx) => void;
}) {
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("all");
  const [type, setType] = useState<"all" | TxType>("all");
  const key = monthKey(month);
  const filtersActive = query.trim() !== "" || cat !== "all" || type !== "all";
  const clear = () => { setQuery(""); setCat("all"); setType("all"); };

  const inMonthCount = useMemo(() => txs.filter((t) => t.date.startsWith(key)).length, [txs, key]);
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = txs
      .filter((t) => t.date.startsWith(key))
      .filter((t) => type === "all" || t.type === type)
      .filter((t) => cat === "all" || t.category === cat)
      .filter((t) => !q || t.note.toLowerCase().includes(q) || catOf(t.category).label.toLowerCase().includes(q))
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    const map = new Map<string, Tx[]>();
    for (const t of list) {
      const g = map.get(t.date);
      if (g) g.push(t); else map.set(t.date, [t]);
    }
    return [...map.entries()];
  }, [txs, key, query, cat, type]);

  const pill = (active: boolean) =>
    `shrink-0 rounded-full border px-3.5 py-1.5 text-sm transition active:scale-95 ${
      active ? "bg-teal-600 border-teal-600 text-white" : dark ? "border-white/10 bg-white/5" : "border-black/[0.08] bg-white/60"
    }`;

  return (
    <div className="space-y-3">
      <div className={`flex items-center gap-2 rounded-2xl border backdrop-blur-xl px-3.5 ${th.glass}`}>
        <Icon d={ICONS.search} className={`w-4 h-4 shrink-0 ${th.sub}`} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search notes"
          aria-label="Search transactions"
          className="w-full bg-transparent py-3 text-sm outline-none"
        />
        {query && (
          <button aria-label="Clear search" onClick={() => setQuery("")} className="p-1 active:scale-90 transition"><Icon d={ICONS.close} className="w-4 h-4" /></button>
        )}
      </div>

      <div className={`grid grid-cols-3 rounded-2xl p-1 ${th.chip}`}>
        {(["all", "expense", "income"] as const).map((t) => (
          <button key={t} onClick={() => setType(t)} className={`rounded-xl py-1.5 text-sm font-medium capitalize transition active:scale-95 ${type === t ? (dark ? "bg-white/15" : "bg-white shadow-sm") : th.sub}`}>
            {t}
          </button>
        ))}
      </div>

      <div className="-mx-4 px-4 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
        <button onClick={() => setCat("all")} className={pill(cat === "all")}>All</button>
        {CATEGORIES.map((c) => (
          <button key={c.id} onClick={() => setCat(c.id)} className={pill(cat === c.id)}>{c.icon} {c.label}</button>
        ))}
      </div>

      {groups.length === 0 ? (
        <div className={`mt-4 rounded-3xl border backdrop-blur-xl px-6 py-12 text-center ${th.glass}`}>
          <div className="text-4xl">{filtersActive ? "🔍" : "🗒️"}</div>
          <h2 className="mt-3 text-base font-semibold">{filtersActive ? "No matching transactions" : "Nothing this month"}</h2>
          <p className={`mt-1 text-sm ${th.sub}`}>
            {filtersActive ? "Try a different search or filter." : inMonthCount === 0 ? "Tap + to add a transaction for this month." : ""}
          </p>
          {filtersActive && (
            <button onClick={clear} className="mt-4 rounded-full bg-teal-600 px-5 py-2 text-sm font-medium text-white active:scale-95 transition">Clear filters</button>
          )}
        </div>
      ) : (
        groups.map(([date, items]) => {
          const net = items.reduce((n, t) => n + (t.type === "income" ? t.amount : -t.amount), 0);
          return (
            <section key={date}>
              <div className={`sticky top-0 z-10 -mx-4 px-5 py-2 flex items-center justify-between text-xs font-medium backdrop-blur-xl ${dark ? "bg-neutral-950/80" : "bg-stone-100/80"} ${th.sub}`}>
                <span>{dayLabel(date)}</span>
                <span className={`tabular-nums ${net > 0 ? (dark ? "text-emerald-400" : "text-emerald-600") : ""}`}>{net > 0 ? "+" : ""}{formatIDR(net)}</span>
              </div>
              <ul className={`rounded-2xl border backdrop-blur-xl divide-y ${th.glass} ${dark ? "divide-white/10" : "divide-black/[0.06]"}`}>
                {items.map((t) => <TxRow key={t.id} t={t} dark={dark} sub={th.sub} chip={th.chip} onClick={() => onEdit(t)} />)}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}

const CAT_COLORS: Record<string, string> = {
  food: "#f59e0b",
  transport: "#0ea5e9",
  bills: "#8b5cf6",
  shopping: "#ec4899",
  entertainment: "#f43f5e",
  other: "#64748b",
};
const colorOf = (id: string) => CAT_COLORS[id] ?? CAT_COLORS.other;
const pctFmt = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });

function AnalyticsView({ txs, month, dark, th }: { txs: Tx[]; month: Date; dark: boolean; th: Theme }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const key = monthKey(month);

  const { income, expense, rows } = useMemo(() => {
    let inc = 0, exp = 0;
    const byCat = new Map<string, number>();
    for (const t of txs) {
      if (!t.date.startsWith(key)) continue;
      if (t.type === "income") inc += t.amount;
      else { exp += t.amount; byCat.set(t.category, (byCat.get(t.category) ?? 0) + t.amount); }
    }
    const list = [...byCat.entries()]
      .map(([id, value]) => ({ id, value, pct: exp ? (value / exp) * 100 : 0, cat: catOf(id), color: colorOf(id) }))
      .sort((a, b) => b.value - a.value);
    return { income: inc, expense: exp, rows: list };
  }, [txs, key]);

  const net = income - expense;
  const max = Math.max(income, expense, 1);
  const cand = hover ?? selected;
  const active = rows.find((r) => r.id === cand) ?? null;

  const R = 70;
  const C = 2 * Math.PI * R;
  let acc = 0;

  const interact = (id: string) => ({
    onClick: () => setSelected((s) => (s === id ? null : id)),
    onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === "mouse") setHover(id); },
    onPointerLeave: () => setHover(null),
  });

  const card = `rounded-3xl border backdrop-blur-xl p-5 ${th.glass}`;
  const track = dark ? "bg-white/10" : "bg-black/[0.06]";

  return (
    <div className="space-y-4">
      {/* Income vs expense */}
      <section className={card}>
        <h2 className="text-base font-semibold">Income vs. expense</h2>
        <p className={`mt-3 text-xs ${th.sub}`}>Net cashflow</p>
        <p className={`text-2xl font-semibold tabular-nums tracking-tight ${net > 0 ? (dark ? "text-emerald-400" : "text-emerald-600") : net < 0 ? (dark ? "text-red-400" : "text-red-600") : ""}`}>
          {net > 0 ? "+" : ""}{formatIDR(net)}
        </p>
        <div className="mt-4 space-y-3">
          {[
            { label: "Income", value: income, bar: "bg-emerald-500" },
            { label: "Expense", value: expense, bar: "bg-red-500" },
          ].map((b) => (
            <div key={b.label}>
              <div className="flex items-baseline justify-between text-sm">
                <span className={th.sub}>{b.label}</span>
                <span className="font-medium tabular-nums">{formatIDR(b.value)}</span>
              </div>
              <div className={`mt-1.5 h-2.5 rounded-full overflow-hidden ${track}`}>
                <div className={`h-full rounded-full transition-all duration-500 ${b.bar}`} style={{ width: `${(b.value / max) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Donut */}
      <section className={card}>
        <h2 className="text-base font-semibold">Expenses by category</h2>
        {rows.length === 0 ? (
          <div className="py-10 text-center">
            <div className="text-4xl">🥧</div>
            <p className="mt-3 text-sm font-medium">No expenses this month</p>
            <p className={`mt-1 text-sm ${th.sub}`}>Add an expense with + or pick another month.</p>
          </div>
        ) : (
          <>
            <div className="relative mx-auto mt-3 h-[220px] w-[220px]">
              <svg viewBox="0 0 200 200" className="h-full w-full" role="img" aria-label="Expenses by category donut chart">
                <circle cx="100" cy="100" r={R} fill="none" strokeWidth="24" stroke={dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)"} />
                {rows.map((r) => {
                  const len = (r.value / expense) * C;
                  const gap = rows.length > 1 ? Math.min(2.5, len * 0.5) : 0;
                  const el = (
                    <circle
                      key={r.id}
                      cx="100" cy="100" r={R} fill="none"
                      stroke={r.color}
                      strokeWidth={active?.id === r.id ? 30 : 24}
                      strokeDasharray={`${Math.max(len - gap, 0)} ${C}`}
                      strokeDashoffset={-acc}
                      transform="rotate(-90 100 100)"
                      opacity={active && active.id !== r.id ? 0.3 : 1}
                      className="cursor-pointer transition-all duration-200"
                      {...interact(r.id)}
                    />
                  );
                  acc += len;
                  return el;
                })}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-12 text-center">
                {active ? (
                  <>
                    <span className={`text-xs ${th.sub}`}>{active.cat.icon} {active.cat.label}</span>
                    <span className="mt-0.5 text-sm font-semibold tabular-nums">{formatIDR(active.value)}</span>
                    <span className={`text-xs tabular-nums ${th.sub}`}>{pctFmt.format(active.pct)}%</span>
                  </>
                ) : (
                  <>
                    <span className={`text-xs ${th.sub}`}>Total expense</span>
                    <span className="mt-0.5 text-sm font-semibold tabular-nums">{formatIDR(expense)}</span>
                  </>
                )}
              </div>
            </div>

            {/* Breakdown list */}
            <ul className="mt-4 space-y-1">
              {rows.map((r) => (
                <li key={r.id}>
                  <button
                    {...interact(r.id)}
                    aria-pressed={selected === r.id}
                    className={`w-full rounded-2xl px-3 py-2.5 text-left transition active:scale-[0.99] ${active?.id === r.id ? th.chip : ""}`}
                  >
                    <div className="flex items-center gap-2 text-sm">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: r.color }} />
                      <span className="flex-1 truncate font-medium">{r.cat.label}</span>
                      <span className={`text-xs tabular-nums ${th.sub}`}>{pctFmt.format(r.pct)}%</span>
                      <span className="min-w-[96px] text-right font-medium tabular-nums">{formatIDR(r.value)}</span>
                    </div>
                    <div className={`mt-2 h-1.5 overflow-hidden rounded-full ${track}`}>
                      <div className="h-full rounded-full transition-all duration-500" style={{ width: `${r.pct}%`, backgroundColor: r.color }} />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

interface Theme { glass: string; sub: string; chip: string; hover: string }

function AddSheet({ open, editing, dark, th, onClose, onSave, onDelete }: {
  open: boolean; editing: Tx | null; dark: boolean; th: Theme; onClose: () => void;
  onSave: (t: Omit<Tx, "id">) => void; onDelete: () => void;
}) {
  const [type, setType] = useState<TxType>("expense");
  const [digits, setDigits] = useState("");
  const [category, setCategory] = useState("food");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(() => toISO(new Date()));
  const [confirmDel, setConfirmDel] = useState(false);

  useEffect(() => {
    if (!open) return;
    setConfirmDel(false);
    if (editing) {
      setType(editing.type); setDigits(String(editing.amount)); setCategory(editing.category);
      setNote(editing.note); setDate(editing.date);
    } else {
      setType("expense"); setDigits(""); setCategory("food"); setNote(""); setDate(toISO(new Date()));
    }
  }, [open, editing]);

  const amount = Number(digits || 0);
  const cats = CATEGORIES.filter((c) => c.types.includes(type));
  const switchType = (next: TxType) => {
    setType(next);
    setCategory(next === "expense" ? "food" : "salary");
  };
  const canSave = amount > 0 && !!date;
  const save = () => {
    if (!canSave) return;
    onSave({ type, amount, category, note: note.trim(), date });
    onClose();
  };

  const field = `w-full rounded-2xl px-4 py-3 text-sm outline-none border focus:ring-2 focus:ring-teal-500/50 ${dark ? "bg-white/5 border-white/10" : "bg-black/[0.03] border-black/[0.06]"}`;

  return (
    <div className={`absolute inset-0 z-30 ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
      <div onClick={onClose} className={`absolute inset-0 bg-black/40 backdrop-blur-sm transition-opacity duration-300 ${open ? "opacity-100" : "opacity-0"}`} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add transaction"
        className={`absolute inset-x-0 bottom-0 max-h-[92%] overflow-y-auto rounded-t-3xl border-t backdrop-blur-2xl px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] transition-transform duration-300 ease-out ${open ? "translate-y-0" : "translate-y-full"} ${dark ? "bg-neutral-900/90 border-white/10" : "bg-white/90 border-black/[0.06]"}`}
      >
        <div className={`mx-auto mb-3 h-1 w-10 rounded-full ${dark ? "bg-white/20" : "bg-black/15"}`} />
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">{editing ? "Edit transaction" : "New transaction"}</h2>
          <button aria-label="Close" onClick={onClose} className={`p-2 rounded-full active:scale-90 transition ${th.chip}`}><Icon d={ICONS.close} className="w-4 h-4" /></button>
        </div>

        {/* Type toggle */}
        <div className={`mt-4 grid grid-cols-2 rounded-2xl p-1 ${th.chip}`}>
          {(["expense", "income"] as TxType[]).map((t) => (
            <button
              key={t}
              onClick={() => switchType(t)}
              className={`rounded-xl py-2 text-sm font-medium capitalize transition active:scale-95 ${
                type === t ? (dark ? "bg-white/15" : "bg-white shadow-sm") : th.sub
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {/* Amount */}
        <label className="mt-5 block">
          <span className={`text-xs ${th.sub}`}>Amount</span>
          <div className="mt-1 flex items-baseline gap-2">
            <span className={`text-2xl font-semibold ${th.sub}`}>Rp</span>
            <input
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              value={digits ? idr.format(Number(digits)) : ""}
              onChange={(e) => setDigits(e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 13))}
              className="w-full bg-transparent text-4xl font-semibold tabular-nums tracking-tight outline-none placeholder:opacity-30"
            />
          </div>
        </label>

        {/* Categories */}
        <div className="mt-5 -mx-5 px-5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
          {cats.map((c) => (
            <button
              key={c.id}
              onClick={() => setCategory(c.id)}
              className={`shrink-0 flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm transition active:scale-95 ${
                category === c.id
                  ? "bg-teal-600 border-teal-600 text-white"
                  : dark ? "border-white/10 bg-white/5" : "border-black/[0.08] bg-black/[0.02]"
              }`}
            >
              <span>{c.icon}</span>{c.label}
            </button>
          ))}
        </div>

        {/* Note + date */}
        <div className="mt-4 space-y-3">
          <input value={note} maxLength={60} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className={field} />
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${field} tabular-nums ${dark ? "[color-scheme:dark]" : ""}`} />
        </div>

        <button
          onClick={save}
          disabled={!canSave}
          className="mt-5 w-full rounded-2xl bg-teal-600 py-3.5 text-sm font-semibold text-white transition active:scale-95 disabled:opacity-40 disabled:active:scale-100"
        >
          {editing ? "Save changes" : `Save ${type}`}
        </button>

        {editing &&
          (confirmDel ? (
            <div className={`mt-3 rounded-2xl border p-3 ${dark ? "border-red-400/30 bg-red-500/10" : "border-red-200 bg-red-50"}`}>
              <p className="text-sm font-medium">Delete this transaction?</p>
              <p className={`text-xs ${th.sub}`}>This can't be undone.</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button onClick={() => setConfirmDel(false)} className={`rounded-xl py-2.5 text-sm font-medium transition active:scale-95 ${th.chip}`}>Cancel</button>
                <button onClick={onDelete} className="rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white transition active:scale-95">Delete</button>
              </div>
            </div>
          ) : (
            <button onClick={() => setConfirmDel(true)} className={`mt-2 w-full rounded-2xl py-3 text-sm font-medium transition active:scale-95 ${dark ? "text-red-400" : "text-red-600"}`}>
              Delete transaction
            </button>
          ))}
      </div>
    </div>
  );
}
