import { useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent } from "react";

/* ───────── Types ───────── */
type TxType = "expense" | "income";
type Tab = "overview" | "transactions" | "analytics";

interface Tx {
  id: string;
  type: TxType;
  amount: number;
  category: string;
  walletId: string;
  note: string;
  date: string; // YYYY-MM-DD (local)
  recurringId?: string;
}

interface RecurringRule {
  id: string;
  type: TxType;
  amount: number;
  category: string;
  walletId: string;
  note: string;
  dayOfMonth: number; // 1..28
  autoLog: boolean;
  active: boolean;
  lastAppliedMonth?: string; // YYYY-MM
}

interface Cat {
  id: string;
  label: string;
  icon: string;
  types: TxType[];
  custom?: boolean;
}

interface Wallet {
  id: string;
  name: string;
  icon: string;
  custom?: boolean;
}

interface Theme {
  glass: string;
  sub: string;
  chip: string;
  hover: string;
}

/* ───────── Constants ───────── */
const STORAGE_KEY = "finance-tracker:v1";
const THEME_KEY = "finance-tracker:theme";
const WALLETS_KEY = "finance-tracker:wallets:v1";
const CUSTOM_CATS_KEY = "finance-tracker:custom-categories:v1";
const RECURRING_KEY = "finance-tracker:recurring:v1";
const MARKET_KEY = "finance-tracker:market-rates:v2";
const BACKUP_VERSION = 3;

const DEFAULT_WALLETS: Wallet[] = [
  { id: "cash", name: "Cash", icon: "💵" },
  { id: "bank", name: "Bank", icon: "🏦" },
  { id: "ewallet", name: "E-Wallet", icon: "📲" },
];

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

const EMOJI_CHOICES = [
  "🍜", "🛵", "💡", "🛍️", "🎬", "💼", "💻", "✨",
  "💵", "🏦", "📲", "💳", "☕", "🩺", "🎓", "🎁",
  "🏠", "🏋️", "🐾", "✈️",
];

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
const slugify = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "item";

const getAllCategories = (customCats: Cat[]): Cat[] => [...CATEGORIES, ...customCats];
const findCategory = (id: string, customCats: Cat[]): Cat => {
  const all = getAllCategories(customCats);
  return all.find((c) => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1];
};
const findWallet = (id: string, wallets: Wallet[]): Wallet =>
  wallets.find((w) => w.id === id) ?? wallets[0] ?? DEFAULT_WALLETS[0];

function seed(): Tx[] {
  const now = new Date();
  const day = (back: number) =>
    toISO(new Date(now.getFullYear(), now.getMonth(), Math.max(1, now.getDate() - back)));
  const mk = (
    type: TxType,
    amount: number,
    category: string,
    walletId: string,
    note: string,
    back: number
  ): Tx => ({
    id: uid(),
    type,
    amount,
    category,
    walletId,
    note,
    date: day(back),
  });
  return [
    mk("income", 8500000, "salary", "bank", "Gaji bulanan", 12),
    mk("income", 1750000, "freelance", "ewallet", "Proyek desain logo", 8),
    mk("expense", 45000, "food", "cash", "Makan siang nasi padang", 5),
    mk("expense", 120000, "transport", "ewallet", "Isi bensin", 3),
    mk("expense", 650000, "bills", "bank", "Listrik & internet", 2),
    mk("expense", 289000, "shopping", "ewallet", "Kaos & celana", 0),
  ];
}

function loadWallets(): Wallet[] {
  try {
    const raw = localStorage.getItem(WALLETS_KEY);
    if (!raw) return DEFAULT_WALLETS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_WALLETS;
    const valid = parsed.filter(
      (w): w is Wallet =>
        w &&
        typeof w.id === "string" &&
        w.id.trim() !== "" &&
        typeof w.name === "string" &&
        w.name.trim() !== "" &&
        typeof w.icon === "string"
    );
    return valid.length > 0 ? valid : DEFAULT_WALLETS;
  } catch {
    return DEFAULT_WALLETS;
  }
}

function loadCustomCats(): Cat[] {
  try {
    const raw = localStorage.getItem(CUSTOM_CATS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (c): c is Cat =>
          c &&
          typeof c.id === "string" &&
          c.id.trim() !== "" &&
          typeof c.label === "string" &&
          c.label.trim() !== "" &&
          typeof c.icon === "string" &&
          Array.isArray(c.types) &&
          c.types.length > 0
      )
      .map((c) => ({
        id: c.id,
        label: c.label.slice(0, 24),
        icon: c.icon,
        types: c.types.filter((t): t is TxType => t === "income" || t === "expense"),
        custom: true,
      }))
      .filter((c) => c.types.length > 0);
  } catch {
    return [];
  }
}

function loadRecurring(wallets: Wallet[]): RecurringRule[] {
  const fallbackWallet = wallets[0]?.id ?? "cash";
  try {
    const raw = localStorage.getItem(RECURRING_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (r): r is RecurringRule =>
          r &&
          typeof r.id === "string" &&
          (r.type === "income" || r.type === "expense") &&
          typeof r.amount === "number" &&
          r.amount > 0
      )
      .map((r) => ({
        id: r.id,
        type: r.type,
        amount: Math.round(r.amount),
        category: typeof r.category === "string" && r.category ? r.category : "other",
        walletId: wallets.some((w) => w.id === r.walletId) ? r.walletId : fallbackWallet,
        note: typeof r.note === "string" ? r.note.slice(0, 60) : "",
        dayOfMonth: Math.min(28, Math.max(1, Number(r.dayOfMonth) || 1)),
        autoLog: Boolean(r.autoLog),
        active: r.active !== false,
        lastAppliedMonth: typeof r.lastAppliedMonth === "string" ? r.lastAppliedMonth : undefined,
      }));
  } catch {
    return [];
  }
}

function loadTxs(wallets: Wallet[]): Tx[] {
  const fallbackWallet = wallets[0]?.id ?? "cash";
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return seed();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return seed();
    return parsed
      .filter(
        (t): t is Omit<Tx, "walletId"> & { walletId?: unknown } =>
          t &&
          typeof t.id === "string" &&
          (t.type === "income" || t.type === "expense") &&
          typeof t.amount === "number" &&
          typeof t.date === "string"
      )
      .map((t) => {
        const wId =
          typeof t.walletId === "string" && wallets.some((w) => w.id === t.walletId)
            ? t.walletId
            : fallbackWallet;
        return {
          id: t.id,
          type: t.type,
          amount: t.amount,
          category: typeof t.category === "string" && t.category ? t.category : "other",
          walletId: wId,
          note: typeof t.note === "string" ? t.note : "",
          date: t.date,
          recurringId: typeof t.recurringId === "string" ? t.recurringId : undefined,
        };
      });
  } catch {
    return seed();
  }
}

function loadDark(): boolean {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v) return v === "dark";
  } catch {
    /* ignore */
  }
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;
}

/* ───────── Icons ───────── */
const Icon = ({ d, className = "w-5 h-5" }: { d: string; className?: string }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden
  >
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
  repeat: "M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3",
  sparkles: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3zM5 19l.7 1.8L7.5 21.5l-1.8.7L5 24l-.7-1.8-1.8-.7 1.8-.7L5 19z",
  refresh: "M21 12a9 9 0 0 1-15.3 6.4L3 16M3 12a9 9 0 0 1 15.3-6.4L21 8M3 21v-5h5M21 3v5h-5",
};

/* ───────── App ───────── */
export default function App() {
  const [wallets, setWallets] = useState<Wallet[]>(loadWallets);
  const [customCats, setCustomCats] = useState<Cat[]>(loadCustomCats);
  const [recurring, setRecurring] = useState<RecurringRule[]>(() => loadRecurring(wallets));
  const [txs, setTxs] = useState<Tx[]>(() => loadTxs(wallets));
  const [dark, setDark] = useState<boolean>(loadDark);
  const [tab, setTab] = useState<Tab>("overview");
  const [month, setMonth] = useState<Date>(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [sheet, setSheet] = useState<{ open: boolean; editing: Tx | null }>({ open: false, editing: null });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [txWalletFilter, setTxWalletFilter] = useState<string>("all");

  const allCategories = useMemo(() => getAllCategories(customCats), [customCats]);

  /* Auto-apply due recurring rules for the current calendar month */
  useEffect(() => {
    const now = new Date();
    const curMonth = monthKey(now);
    const todayDay = now.getDate();

    const dueRules = recurring.filter(
      (r) => r.active && r.autoLog && r.lastAppliedMonth !== curMonth && todayDay >= r.dayOfMonth
    );
    if (dueRules.length === 0) return;

    const generated: Tx[] = dueRules.map((r) => ({
      id: uid(),
      type: r.type,
      amount: r.amount,
      category: r.category,
      walletId: wallets.some((w) => w.id === r.walletId) ? r.walletId : wallets[0]?.id ?? "cash",
      note: r.note || findCategory(r.category, customCats).label,
      date: `${curMonth}-${pad(r.dayOfMonth)}`,
      recurringId: r.id,
    }));

    setTxs((prev) => [...generated, ...prev]);
    setRecurring((prev) =>
      prev.map((r) => (dueRules.some((d) => d.id === r.id) ? { ...r, lastAppliedMonth: curMonth } : r))
    );
  }, [recurring, wallets, customCats]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(txs));
    } catch {
      /* storage unavailable */
    }
  }, [txs]);

  useEffect(() => {
    try {
      localStorage.setItem(WALLETS_KEY, JSON.stringify(wallets));
    } catch {
      /* ignore */
    }
  }, [wallets]);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_CATS_KEY, JSON.stringify(customCats));
    } catch {
      /* ignore */
    }
  }, [customCats]);

  useEffect(() => {
    try {
      localStorage.setItem(RECURRING_KEY, JSON.stringify(recurring));
    } catch {
      /* ignore */
    }
  }, [recurring]);

  useEffect(() => {
    try {
      localStorage.setItem(THEME_KEY, dark ? "dark" : "light");
    } catch {
      /* ignore */
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0a0a0a" : "#f5f5f4");
  }, [dark]);

  const stats = useMemo(() => {
    const key = monthKey(month);
    let income = 0,
      expense = 0,
      balance = 0;
    const walletBalances = new Map<string, number>();
    for (const w of wallets) walletBalances.set(w.id, 0);

    for (const t of txs) {
      const v = t.type === "income" ? t.amount : -t.amount;
      balance += v;
      const targetWalletId = walletBalances.has(t.walletId) ? t.walletId : wallets[0]?.id ?? "cash";
      walletBalances.set(targetWalletId, (walletBalances.get(targetWalletId) ?? 0) + v);
      if (t.date.startsWith(key)) {
        if (t.type === "income") income += t.amount;
        else expense += t.amount;
      }
    }
    return { income, expense, balance, walletBalances };
  }, [txs, month, wallets]);

  const recent = useMemo(
    () => [...txs].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)).slice(0, 5),
    [txs]
  );

  const shiftMonth = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));

  const replaceAllData = (
    nextTxs: Tx[],
    opts?: { theme?: "light" | "dark"; wallets?: Wallet[]; customCats?: Cat[]; recurring?: RecurringRule[] }
  ) => {
    const nextWallets = opts?.wallets && opts.wallets.length > 0 ? opts.wallets : wallets;
    const fallbackW = nextWallets[0]?.id ?? "cash";
    const normalizedTxs = nextTxs.map((t) => ({
      ...t,
      walletId: nextWallets.some((w) => w.id === t.walletId) ? t.walletId : fallbackW,
    }));
    setWallets(nextWallets);
    if (opts?.customCats) setCustomCats(opts.customCats);
    if (opts?.recurring) setRecurring(opts.recurring);
    setTxs(normalizedTxs);
    if (opts?.theme) setDark(opts.theme === "dark");
  };

  const addWallet = (name: string, icon: string) => {
    const clean = name.trim().slice(0, 24);
    if (!clean) return;
    const base = slugify(clean);
    let id = base;
    let i = 2;
    while (wallets.some((w) => w.id === id)) {
      id = `${base}-${i++}`;
    }
    setWallets((prev) => [...prev, { id, name: clean, icon, custom: true }]);
  };

  const addCustomCategory = (label: string, icon: string, types: TxType[]): Cat | null => {
    const clean = label.trim().slice(0, 24);
    if (!clean || types.length === 0) return null;
    const base = `custom-${slugify(clean)}`;
    let id = base;
    let i = 2;
    while (allCategories.some((c) => c.id === id)) {
      id = `${base}-${i++}`;
    }
    const created: Cat = { id, label: clean, icon, types, custom: true };
    setCustomCats((prev) => [...prev, created]);
    return created;
  };

  const deleteCustomCategory = (id: string) => {
    setCustomCats((prev) => prev.filter((c) => c.id !== id));
    setTxs((prev) => prev.map((t) => (t.category === id ? { ...t, category: "other" } : t)));
  };

  const addRecurringRule = (rule: Omit<RecurringRule, "id">) => {
    setRecurring((prev) => [{ ...rule, id: uid() }, ...prev]);
  };

  const triggerRecurringNow = (rule: RecurringRule) => {
    const today = toISO(new Date());
    const curMonth = monthKey(new Date());
    const newTx: Tx = {
      id: uid(),
      type: rule.type,
      amount: rule.amount,
      category: rule.category,
      walletId: wallets.some((w) => w.id === rule.walletId) ? rule.walletId : wallets[0]?.id ?? "cash",
      note: rule.note || findCategory(rule.category, customCats).label,
      date: today,
      recurringId: rule.id,
    };
    setTxs((prev) => [newTx, ...prev]);
    setRecurring((prev) =>
      prev.map((r) => (r.id === rule.id ? { ...r, lastAppliedMonth: curMonth } : r))
    );
  };

  const toggleRecurringActive = (id: string) => {
    setRecurring((prev) => prev.map((r) => (r.id === id ? { ...r, active: !r.active } : r)));
  };

  const deleteRecurringRule = (id: string) => {
    setRecurring((prev) => prev.filter((r) => r.id !== id));
  };

  const openAdd = () => setSheet({ open: true, editing: null });
  const openEdit = (t: Tx) => setSheet({ open: true, editing: t });
  const closeSheet = () => setSheet((s) => ({ ...s, open: false }));

  const saveTx = (
    t: Omit<Tx, "id">,
    recurringOpt?: { enabled: boolean; dayOfMonth: number; autoLog: boolean }
  ) => {
    const editId = sheet.editing?.id;
    let recId = sheet.editing?.recurringId;

    if (!editId && recurringOpt?.enabled) {
      recId = uid();
      const newRule: RecurringRule = {
        id: recId,
        type: t.type,
        amount: t.amount,
        category: t.category,
        walletId: t.walletId,
        note: t.note,
        dayOfMonth: recurringOpt.dayOfMonth,
        autoLog: recurringOpt.autoLog,
        active: true,
        lastAppliedMonth: t.date.slice(0, 7),
      };
      setRecurring((prev) => [newRule, ...prev]);
    }

    const payload: Omit<Tx, "id"> = { ...t, recurringId: recId };
    setTxs((p) => (editId ? p.map((x) => (x.id === editId ? { ...x, ...payload } : x)) : [{ ...payload, id: uid() }, ...p]));
  };

  const deleteTx = () => {
    const editId = sheet.editing?.id;
    if (editId) setTxs((p) => p.filter((x) => x.id !== editId));
    closeSheet();
  };

  const openWalletTransactions = (walletId: string) => {
    setTxWalletFilter(walletId);
    setTab("transactions");
  };

  const th: Theme = dark
    ? {
        glass: "bg-white/[0.06] border-white/10",
        sub: "text-neutral-400",
        chip: "bg-white/10",
        hover: "active:bg-white/10",
      }
    : {
        glass: "bg-white/70 border-black/[0.06]",
        sub: "text-neutral-500",
        chip: "bg-black/[0.05]",
        hover: "active:bg-black/5",
      };

  const pageClass = dark ? "bg-neutral-950 text-neutral-100" : "bg-stone-100 text-neutral-900";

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

  const curMonthStr = monthKey(new Date());

  return (
    <div className={`min-h-[100dvh] w-full flex justify-center ${dark ? "bg-black" : "bg-stone-200"}`}>
      <div
        className={`relative w-full max-w-[480px] h-[100dvh] overflow-hidden flex flex-col ${pageClass} sm:border-x ${
          dark ? "border-white/10" : "border-black/5"
        }`}
      >
        {/* Header */}
        <header className="flex items-center justify-between gap-1.5 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
          <h1 className="shrink-0 text-lg font-semibold tracking-tight">Dompetku</h1>
          <div className={`flex items-center rounded-full border backdrop-blur-xl ${th.glass}`}>
            <button aria-label="Previous month" onClick={() => shiftMonth(-1)} className="p-1.5 active:scale-90 transition">
              <Icon d={ICONS.left} className="w-4 h-4" />
            </button>
            <span className="min-w-[104px] text-center text-[13px] font-medium capitalize">{formatMonth(month)}</span>
            <button aria-label="Next month" onClick={() => shiftMonth(1)} className="p-1.5 active:scale-90 transition">
              <Icon d={ICONS.right} className="w-4 h-4" />
            </button>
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
              <section
                className={`rounded-3xl p-5 ${
                  dark ? "bg-teal-900/60 border border-teal-400/20" : "bg-teal-800 text-white"
                } backdrop-blur-xl`}
              >
                <p className="text-sm text-teal-100/80">Total Balance</p>
                <p className="mt-1 text-[32px] leading-tight font-semibold tabular-nums tracking-tight text-white">
                  {formatIDR(stats.balance)}
                </p>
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

              {/* Wallets summary */}
              <section>
                <div className="flex items-baseline justify-between px-1 pb-2">
                  <h2 className="text-base font-semibold">Wallets</h2>
                  <button
                    onClick={() => setSettingsOpen(true)}
                    className={`text-sm ${th.sub} active:scale-95 transition`}
                  >
                    Manage
                  </button>
                </div>
                <div className="-mx-4 px-4 flex gap-2.5 overflow-x-auto pb-1 [scrollbar-width:none]">
                  {wallets.map((w) => {
                    const bal = stats.walletBalances.get(w.id) ?? 0;
                    return (
                      <button
                        key={w.id}
                        onClick={() => openWalletTransactions(w.id)}
                        className={`shrink-0 min-w-[144px] rounded-2xl border backdrop-blur-xl px-3.5 py-3 text-left transition active:scale-[0.98] ${th.glass}`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-medium">
                          <span>{w.icon}</span>
                          <span className="truncate">{w.name}</span>
                        </div>
                        <p
                          className={`mt-1.5 text-sm font-semibold tabular-nums ${
                            bal < 0 ? (dark ? "text-red-400" : "text-red-600") : ""
                          }`}
                        >
                          {formatIDR(bal)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Recurring quick 1-click */}
              <section>
                <div className="flex items-baseline justify-between px-1 pb-2">
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-base font-semibold">Transaksi Rutin</h2>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${th.chip}`}>
                      {recurring.filter((r) => r.active).length}
                    </span>
                  </div>
                  <button
                    onClick={() => setSettingsOpen(true)}
                    className={`text-sm ${th.sub} active:scale-95 transition`}
                  >
                    Atur jadwal
                  </button>
                </div>

                {recurring.filter((r) => r.active).length === 0 ? (
                  <div className={`rounded-2xl border p-4 text-xs leading-relaxed ${th.glass} ${th.sub}`}>
                    Belum ada jadwal rutin (kos, internet, gaji). Centang{" "}
                    <span className="font-medium">Jadikan transaksi rutin</span> saat menambah transaksi, atau atur di Settings.
                  </div>
                ) : (
                  <div className="-mx-4 px-4 flex gap-2.5 overflow-x-auto pb-1 [scrollbar-width:none]">
                    {recurring
                      .filter((r) => r.active)
                      .map((r) => {
                        const cat = findCategory(r.category, customCats);
                        const wal = findWallet(r.walletId, wallets);
                        const loggedThisMonth = r.lastAppliedMonth === curMonthStr;
                        return (
                          <div
                            key={r.id}
                            className={`shrink-0 w-[210px] rounded-2xl border backdrop-blur-xl p-3.5 flex flex-col justify-between gap-2.5 ${th.glass}`}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-base">{cat.icon}</span>
                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${th.chip}`}>
                                  Tgl {r.dayOfMonth} {r.autoLog ? "· Auto" : ""}
                                </span>
                              </div>
                              <p className="mt-1.5 truncate text-sm font-medium">{r.note || cat.label}</p>
                              <p className={`text-xs ${th.sub}`}>
                                {wal.icon} {wal.name}
                              </p>
                              <p
                                className={`mt-1 text-sm font-semibold tabular-nums ${
                                  r.type === "income" ? (dark ? "text-emerald-400" : "text-emerald-600") : ""
                                }`}
                              >
                                {r.type === "income" ? "+" : "-"}
                                {formatIDR(r.amount)}
                              </p>
                            </div>
                            <button
                              onClick={() => triggerRecurringNow(r)}
                              className={`w-full rounded-xl py-1.5 text-xs font-semibold transition active:scale-95 ${
                                loggedThisMonth
                                  ? dark
                                    ? "bg-white/10 text-teal-300"
                                    : "bg-teal-50 text-teal-700"
                                  : "bg-teal-600 text-white"
                              }`}
                            >
                              {loggedThisMonth ? "✓ Tercatat · Catat lagi" : "+ Catat 1 klik"}
                            </button>
                          </div>
                        );
                      })}
                  </div>
                )}
              </section>

              {/* Recent transactions */}
              <section>
                <div className="flex items-baseline justify-between px-1 pb-2">
                  <h2 className="text-base font-semibold">Recent transactions</h2>
                  <button
                    onClick={() => {
                      setTxWalletFilter("all");
                      setTab("transactions");
                    }}
                    className={`text-sm ${th.sub} active:scale-95 transition`}
                  >
                    See all
                  </button>
                </div>
                {recent.length === 0 ? (
                  <div className={`rounded-2xl border p-6 text-center text-sm ${th.glass} ${th.sub}`}>
                    No transactions yet. Tap + to add your first one.
                  </div>
                ) : (
                  <ul
                    className={`rounded-2xl border backdrop-blur-xl divide-y ${th.glass} ${
                      dark ? "divide-white/10" : "divide-black/[0.06]"
                    }`}
                  >
                    {recent.map((t) => (
                      <TxRow
                        key={t.id}
                        t={t}
                        cat={findCategory(t.category, customCats)}
                        wallet={findWallet(t.walletId, wallets)}
                        dark={dark}
                        sub={th.sub}
                        chip={th.chip}
                        onClick={() => openEdit(t)}
                      />
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}

          {tab === "transactions" && (
            <TransactionsView
              txs={txs}
              month={month}
              wallets={wallets}
              categories={allCategories}
              customCats={customCats}
              walletFilter={txWalletFilter}
              onWalletFilterChange={setTxWalletFilter}
              dark={dark}
              th={th}
              onEdit={openEdit}
            />
          )}

          {tab === "analytics" && (
            <AnalyticsView
              txs={txs}
              month={month}
              wallets={wallets}
              customCats={customCats}
              dark={dark}
              th={th}
            />
          )}
        </main>

        {/* Bottom nav */}
        <nav
          className={`absolute inset-x-0 bottom-0 border-t backdrop-blur-xl pb-[env(safe-area-inset-bottom)] ${
            dark ? "bg-neutral-950/70 border-white/10" : "bg-white/70 border-black/[0.06]"
          }`}
        >
          <div className="flex items-end px-2">
            <NavBtn n={navItems[0]} />
            <NavBtn n={navItems[1]} />
            <div className="flex-1 flex justify-center">
              <button
                aria-label="Add transaction"
                onClick={openAdd}
                className={`-mt-7 mb-2 h-14 w-14 rounded-full flex items-center justify-center bg-teal-600 text-white shadow-lg shadow-teal-900/30 border-4 active:scale-95 transition ${
                  dark ? "border-neutral-950" : "border-stone-100"
                }`}
              >
                <Icon d={ICONS.plus} className="w-6 h-6" />
              </button>
            </div>
            <NavBtn n={navItems[2]} />
          </div>
        </nav>

        <SettingsSheet
          open={settingsOpen}
          txs={txs}
          month={month}
          wallets={wallets}
          customCats={customCats}
          allCategories={allCategories}
          recurring={recurring}
          dark={dark}
          th={th}
          onClose={() => setSettingsOpen(false)}
          onReplace={replaceAllData}
          onAddWallet={addWallet}
          onAddCategory={addCustomCategory}
          onDeleteCategory={deleteCustomCategory}
          onAddRecurring={addRecurringRule}
          onToggleRecurring={toggleRecurringActive}
          onDeleteRecurring={deleteRecurringRule}
          onTriggerRecurring={triggerRecurringNow}
        />

        <AddSheet
          open={sheet.open}
          editing={sheet.editing}
          wallets={wallets}
          categories={allCategories}
          dark={dark}
          th={th}
          onClose={closeSheet}
          onSave={saveTx}
          onDelete={deleteTx}
          onCreateCategory={addCustomCategory}
        />
      </div>
    </div>
  );
}

/* ───────── Components ───────── */
function TxRow({
  t,
  cat,
  wallet,
  dark,
  sub,
  chip,
  onClick,
}: {
  t: Tx;
  cat: Cat;
  wallet: Wallet;
  dark: boolean;
  sub: string;
  chip: string;
  onClick: () => void;
}) {
  const income = t.type === "income";
  return (
    <li>
      <button onClick={onClick} className="w-full flex items-center gap-3 px-3.5 py-3 text-left transition active:scale-[0.99]">
        <span className={`h-10 w-10 shrink-0 rounded-full flex items-center justify-center text-lg ${chip}`}>
          {cat.icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-sm font-medium">{t.note || cat.label}</p>
            {t.recurringId && (
              <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${chip}`}>Rutin</span>
            )}
          </div>
          <p className={`truncate text-xs ${sub}`}>
            {cat.label} · {wallet.icon} {wallet.name} · {formatDate(t.date)}
          </p>
        </div>
        <p
          className={`text-sm font-semibold tabular-nums ${
            income ? (dark ? "text-emerald-400" : "text-emerald-600") : ""
          }`}
        >
          {income ? "+" : "-"}
          {formatIDR(t.amount)}
        </p>
      </button>
    </li>
  );
}

/* ───────── Settings ───────── */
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

const csvCell = (v: string) => {
  const safe = /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

function toCSV(list: Tx[], customCats: Cat[], wallets: Wallet[]) {
  const rows = list.map((t) => {
    const cat = findCategory(t.category, customCats);
    const wal = findWallet(t.walletId, wallets);
    return [
      t.date,
      t.type === "income" ? "Income" : "Expense",
      csvCell(cat.label),
      csvCell(wal.name),
      csvCell(t.note),
      String(t.amount),
    ].join(",");
  });
  return "\uFEFF" + ["Date,Type,Category,Wallet,Note,Amount", ...rows].join("\r\n") + "\r\n";
}

function parseBackup(
  text: string,
  currentWallets: Wallet[],
  currentCustomCats: Cat[],
  currentRecurring: RecurringRule[]
):
  | {
      txs: Tx[];
      theme?: "light" | "dark";
      wallets?: Wallet[];
      customCats?: Cat[];
      recurring?: RecurringRule[];
    }
  | string {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    return "This file isn't valid JSON.";
  }
  if (!data || typeof data !== "object" || data.app !== "dompetku") {
    return "This doesn't look like a Dompetku backup.";
  }
  if (typeof data.version !== "number" || data.version > BACKUP_VERSION) {
    return "This backup was made by a newer version of the app.";
  }
  if (!Array.isArray(data.transactions)) {
    return "The backup has no transactions list.";
  }

  const parsedWallets: Wallet[] =
    Array.isArray(data.wallets) && data.wallets.length > 0
      ? data.wallets
          .filter(
            (w: any) =>
              w &&
              typeof w.id === "string" &&
              w.id.trim() !== "" &&
              typeof w.name === "string" &&
              w.name.trim() !== "" &&
              typeof w.icon === "string"
          )
          .map((w: any) => ({
            id: w.id,
            name: w.name.slice(0, 24),
            icon: w.icon,
            custom: Boolean(w.custom),
          }))
      : currentWallets;

  const activeWallets = parsedWallets.length > 0 ? parsedWallets : DEFAULT_WALLETS;
  const fallbackWallet = activeWallets[0]?.id ?? "cash";

  const parsedCustomCats: Cat[] = Array.isArray(data.customCategories)
    ? data.customCategories
        .filter(
          (c: any) =>
            c &&
            typeof c.id === "string" &&
            c.id.trim() !== "" &&
            typeof c.label === "string" &&
            c.label.trim() !== "" &&
            typeof c.icon === "string" &&
            Array.isArray(c.types)
        )
        .map((c: any) => ({
          id: c.id,
          label: c.label.slice(0, 24),
          icon: c.icon,
          types: c.types.filter((t: any): t is TxType => t === "income" || t === "expense"),
          custom: true,
        }))
        .filter((c: Cat) => c.types.length > 0)
    : currentCustomCats;

  const validCatIds = new Set([...CATEGORIES.map((c) => c.id), ...parsedCustomCats.map((c) => c.id)]);

  const parsedRecurring: RecurringRule[] = Array.isArray(data.recurring)
    ? data.recurring
        .filter(
          (r: any) =>
            r &&
            typeof r.id === "string" &&
            (r.type === "income" || r.type === "expense") &&
            typeof r.amount === "number" &&
            r.amount > 0
        )
        .map((r: any) => ({
          id: r.id,
          type: r.type,
          amount: Math.round(r.amount),
          category: validCatIds.has(r.category) ? r.category : "other",
          walletId: activeWallets.some((w) => w.id === r.walletId) ? r.walletId : fallbackWallet,
          note: typeof r.note === "string" ? r.note.slice(0, 60) : "",
          dayOfMonth: Math.min(28, Math.max(1, Number(r.dayOfMonth) || 1)),
          autoLog: Boolean(r.autoLog),
          active: r.active !== false,
          lastAppliedMonth: typeof r.lastAppliedMonth === "string" ? r.lastAppliedMonth : undefined,
        }))
    : currentRecurring;

  const seen = new Set<string>();
  const txs: Tx[] = [];
  for (let i = 0; i < data.transactions.length; i++) {
    const t = data.transactions[i];
    const ok =
      t &&
      typeof t.id === "string" &&
      t.id !== "" &&
      (t.type === "income" || t.type === "expense") &&
      typeof t.amount === "number" &&
      Number.isFinite(t.amount) &&
      t.amount >= 0 &&
      typeof t.category === "string" &&
      typeof t.note === "string" &&
      typeof t.date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(t.date) &&
      !Number.isNaN(Date.parse(t.date));
    if (!ok) return `Transaction #${i + 1} is missing fields or has invalid values.`;
    const id = seen.has(t.id) ? uid() : t.id;
    seen.add(id);
    const walletId =
      typeof t.walletId === "string" && activeWallets.some((w) => w.id === t.walletId)
        ? t.walletId
        : fallbackWallet;
    txs.push({
      id,
      type: t.type,
      amount: Math.round(t.amount),
      date: t.date,
      note: t.note.slice(0, 60),
      category: validCatIds.has(t.category) ? t.category : "other",
      walletId,
      recurringId: typeof t.recurringId === "string" ? t.recurringId : undefined,
    });
  }
  const theme = data.settings?.theme;
  return {
    txs,
    wallets: activeWallets,
    customCats: parsedCustomCats,
    recurring: parsedRecurring,
    theme: theme === "dark" || theme === "light" ? theme : undefined,
  };
}

type Pending =
  | {
      kind: "restore";
      txs: Tx[];
      theme?: "light" | "dark";
      wallets?: Wallet[];
      customCats?: Cat[];
      recurring?: RecurringRule[];
    }
  | { kind: "sample" }
  | { kind: "clear" };

function SettingsSheet({
  open,
  txs,
  month,
  wallets,
  customCats,
  allCategories,
  recurring,
  dark,
  th,
  onClose,
  onReplace,
  onAddWallet,
  onAddCategory,
  onDeleteCategory,
  onAddRecurring,
  onToggleRecurring,
  onDeleteRecurring,
  onTriggerRecurring,
}: {
  open: boolean;
  txs: Tx[];
  month: Date;
  wallets: Wallet[];
  customCats: Cat[];
  allCategories: Cat[];
  recurring: RecurringRule[];
  dark: boolean;
  th: Theme;
  onClose: () => void;
  onReplace: (
    next: Tx[],
    opts?: { theme?: "light" | "dark"; wallets?: Wallet[]; customCats?: Cat[]; recurring?: RecurringRule[] }
  ) => void;
  onAddWallet: (name: string, icon: string) => void;
  onAddCategory: (label: string, icon: string, types: TxType[]) => Cat | null;
  onDeleteCategory: (id: string) => void;
  onAddRecurring: (rule: Omit<RecurringRule, "id">) => void;
  onToggleRecurring: (id: string) => void;
  onDeleteRecurring: (id: string) => void;
  onTriggerRecurring: (rule: RecurringRule) => void;
}) {
  const [scope, setScope] = useState<"all" | "month">("all");
  const [pending, setPending] = useState<Pending | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [newWalletName, setNewWalletName] = useState("");
  const [newWalletIcon, setNewWalletIcon] = useState("💳");

  const [newCatName, setNewCatName] = useState("");
  const [newCatIcon, setNewCatIcon] = useState("🎯");
  const [newCatType, setNewCatType] = useState<TxType>("expense");

  /* Recurring form inside settings */
  const [recType, setRecType] = useState<TxType>("expense");
  const [recNote, setRecNote] = useState("");
  const [recDigits, setRecDigits] = useState("");
  const [recCat, setRecCat] = useState("bills");
  const [recWallet, setRecWallet] = useState(wallets[0]?.id ?? "cash");
  const [recDay, setRecDay] = useState(1);
  const [recAuto, setRecAuto] = useState(true);

  const fileRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setPending(null);
      setMsg(null);
      if (!wallets.some((w) => w.id === recWallet)) {
        setRecWallet(wallets[0]?.id ?? "cash");
      }
    }
  }, [open, wallets, recWallet]);

  useEffect(() => {
    if (pending) panelRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [pending]);

  const key = monthKey(month);
  const scoped = scope === "all" ? txs : txs.filter((t) => t.date.startsWith(key));

  const exportCSV = () => {
    if (scoped.length === 0) return setMsg({ ok: false, text: "Nothing to export for this period." });
    const sorted = [...scoped].sort((a, b) => a.date.localeCompare(b.date));
    download(
      `dompetku-${scope === "all" ? "all" : key}.csv`,
      toCSV(sorted, customCats, wallets),
      "text/csv;charset=utf-8"
    );
    setMsg({ ok: true, text: `Exported ${sorted.length} transactions to CSV.` });
  };

  const backup = () => {
    const payload = {
      app: "dompetku",
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      settings: { theme: dark ? "dark" : "light" },
      wallets,
      customCategories: customCats,
      recurring,
      transactions: txs,
    };
    download(`dompetku-backup-${toISO(new Date())}.json`, JSON.stringify(payload, null, 2), "application/json");
    setMsg({ ok: true, text: `Backed up ${txs.length} transactions, wallets, categories & recurring rules.` });
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      return setMsg({ ok: false, text: "That file is too large for a backup (max 5 MB)." });
    }
    try {
      const result = parseBackup(await file.text(), wallets, customCats, recurring);
      if (typeof result === "string") setMsg({ ok: false, text: result });
      else {
        setMsg(null);
        setPending({ kind: "restore", ...result });
      }
    } catch {
      setMsg({ ok: false, text: "Couldn't read that file." });
    }
  };

  const confirm = () => {
    if (!pending) return;
    if (pending.kind === "restore") {
      onReplace(pending.txs, {
        theme: pending.theme,
        wallets: pending.wallets,
        customCats: pending.customCats,
        recurring: pending.recurring,
      });
      setMsg({ ok: true, text: `Restored ${pending.txs.length} transactions.` });
    } else if (pending.kind === "sample") {
      onReplace(seed(), { wallets: DEFAULT_WALLETS });
      setMsg({ ok: true, text: "Sample data restored." });
    } else {
      onReplace([]);
      setMsg({ ok: true, text: "All transactions cleared." });
    }
    setPending(null);
  };

  const handleCreateWallet = () => {
    if (!newWalletName.trim()) return;
    onAddWallet(newWalletName, newWalletIcon);
    setNewWalletName("");
    setMsg({ ok: true, text: "New wallet added." });
  };

  const handleCreateCategory = () => {
    if (!newCatName.trim()) return;
    const created = onAddCategory(newCatName, newCatIcon, [newCatType]);
    if (created) {
      setNewCatName("");
      setMsg({ ok: true, text: `Category "${created.label}" added.` });
    }
  };

  const handleCreateRecurring = () => {
    const amt = Number(recDigits || 0);
    if (amt <= 0) return;
    onAddRecurring({
      type: recType,
      amount: amt,
      category: recCat,
      walletId: recWallet,
      note: recNote.trim(),
      dayOfMonth: recDay,
      autoLog: recAuto,
      active: true,
    });
    setRecNote("");
    setRecDigits("");
    setMsg({ ok: true, text: "Jadwal transaksi rutin ditambahkan." });
  };

  const confirmText =
    pending?.kind === "restore"
      ? `Replace your ${txs.length} current transactions with ${pending.txs.length} from this backup? This overwrites the data on this device.`
      : pending?.kind === "sample"
      ? "Replace all transactions with the 6 sample transactions?"
      : `Delete all ${txs.length} transactions? This can't be undone, so back up first if you might need them.`;

  const Row = ({
    icon,
    title,
    sub,
    onClick,
    danger,
  }: {
    icon: string;
    title: string;
    sub: string;
    onClick: () => void;
    danger?: boolean;
  }) => (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition active:scale-[0.98] ${
        dark ? "border-white/10 bg-white/5" : "border-black/[0.06] bg-black/[0.02]"
      }`}
    >
      <span className="text-lg">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className={`block text-sm font-medium ${danger ? (dark ? "text-red-400" : "text-red-600") : ""}`}>
          {title}
        </span>
        <span className={`block text-xs ${th.sub}`}>{sub}</span>
      </span>
    </button>
  );

  const heading = `px-1 pb-2 pt-5 text-xs font-medium ${th.sub}`;
  const inputCls = `w-full rounded-xl border px-3 py-2 text-sm outline-none ${
    dark ? "border-white/10 bg-white/5" : "border-black/[0.08] bg-black/[0.02]"
  }`;
  const selectCls = `rounded-xl border px-2.5 py-2 text-xs font-medium outline-none ${
    dark ? "border-white/10 bg-neutral-900" : "border-black/[0.08] bg-white"
  }`;

  const recFilteredCats = allCategories.filter((c) => c.types.includes(recType));

  return (
    <div className={`absolute inset-0 z-40 ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
      <div
        onClick={onClose}
        className={`absolute inset-0 bg-black/40 backdrop-blur-sm transition-opacity duration-300 ${
          open ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className={`absolute inset-x-0 bottom-0 max-h-[92%] overflow-y-auto rounded-t-3xl border-t backdrop-blur-2xl px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] transition-transform duration-300 ease-out ${
          open ? "translate-y-0" : "translate-y-full"
        } ${dark ? "bg-neutral-900/90 border-white/10" : "bg-white/90 border-black/[0.06]"}`}
      >
        <div className={`mx-auto mb-3 h-1 w-10 rounded-full ${dark ? "bg-white/20" : "bg-black/15"}`} />
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Settings</h2>
          <button
            aria-label="Close"
            onClick={onClose}
            className={`rounded-full p-2 transition active:scale-90 ${th.chip}`}
          >
            <Icon d={ICONS.close} className="h-4 w-4" />
          </button>
        </div>

        {pending && (
          <div
            ref={panelRef}
            className={`mt-4 rounded-2xl border p-3 ${
              dark ? "border-red-400/30 bg-red-500/10" : "border-red-200 bg-red-50"
            }`}
          >
            <p className="text-sm font-medium">
              {pending.kind === "restore"
                ? "Restore this backup?"
                : pending.kind === "sample"
                ? "Restore sample data?"
                : "Clear all data?"}
            </p>
            <p className={`mt-0.5 text-xs ${th.sub}`}>{confirmText}</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                onClick={() => setPending(null)}
                className={`rounded-xl py-2.5 text-sm font-medium transition active:scale-95 ${th.chip}`}
              >
                Cancel
              </button>
              <button
                onClick={confirm}
                className="rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white transition active:scale-95"
              >
                {pending.kind === "restore" ? "Replace data" : pending.kind === "sample" ? "Restore" : "Clear all"}
              </button>
            </div>
          </div>
        )}

        {msg && (
          <p
            role="status"
            className={`mt-4 rounded-2xl px-3 py-2 text-sm ${
              msg.ok
                ? dark
                  ? "bg-emerald-500/10 text-emerald-300"
                  : "bg-emerald-50 text-emerald-700"
                : dark
                ? "bg-red-500/10 text-red-300"
                : "bg-red-50 text-red-700"
            }`}
          >
            {msg.text}
          </p>
        )}

        {/* Recurring Rules */}
        <h3 className={heading}>Transaksi Berulang / Rutin</h3>
        <div
          className={`rounded-2xl border p-3.5 space-y-3 ${
            dark ? "border-white/10 bg-white/5" : "border-black/[0.06] bg-black/[0.02]"
          }`}
        >
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Recurring type"
              value={recType}
              onChange={(e) => {
                const next = e.target.value as TxType;
                setRecType(next);
                setRecCat(next === "expense" ? "bills" : "salary");
              }}
              className={selectCls}
            >
              <option value="expense">Pengeluaran rutin</option>
              <option value="income">Pemasukan rutin</option>
            </select>
            <select
              aria-label="Recurring wallet"
              value={recWallet}
              onChange={(e) => setRecWallet(e.target.value)}
              className={selectCls}
            >
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.icon} {w.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Recurring category"
              value={recCat}
              onChange={(e) => setRecCat(e.target.value)}
              className={selectCls}
            >
              {recFilteredCats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.icon} {c.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Recurring day"
              value={recDay}
              onChange={(e) => setRecDay(Number(e.target.value))}
              className={selectCls}
            >
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  Setiap tanggal {d}
                </option>
              ))}
            </select>
          </div>

          <div className="flex gap-2">
            <input
              value={recNote}
              maxLength={40}
              onChange={(e) => setRecNote(e.target.value)}
              placeholder="Nama (mis. Internet, Kos, Gaji)"
              className={inputCls}
            />
            <input
              inputMode="numeric"
              value={recDigits ? idr.format(Number(recDigits)) : ""}
              onChange={(e) => setRecDigits(e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 12))}
              placeholder="Nominal"
              className={`${inputCls} tabular-nums`}
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={recAuto}
                onChange={(e) => setRecAuto(e.target.checked)}
                className="accent-teal-600 h-4 w-4 rounded"
              />
              <span>Catat otomatis saat jatuh tempo</span>
            </label>
            <button
              onClick={handleCreateRecurring}
              disabled={Number(recDigits || 0) <= 0}
              className="rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white transition active:scale-95 disabled:opacity-40"
            >
              Tambah
            </button>
          </div>

          {recurring.length > 0 && (
            <div className="space-y-2 pt-1">
              {recurring.map((r) => {
                const cat = findCategory(r.category, customCats);
                const wal = findWallet(r.walletId, wallets);
                return (
                  <div
                    key={r.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                      dark ? "border-white/10 bg-black/20" : "border-black/[0.06] bg-white/70"
                    } ${!r.active ? "opacity-55" : ""}`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {cat.icon} {r.note || cat.label}
                      </p>
                      <p className={th.sub}>
                        {formatIDR(r.amount)} · {wal.name} · Tgl {r.dayOfMonth} {r.autoLog ? "(Auto)" : "(Manual)"}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => {
                          onTriggerRecurring(r);
                          setMsg({ ok: true, text: `"${r.note || cat.label}" dicatat hari ini.` });
                        }}
                        className="rounded-lg bg-teal-600/20 text-teal-400 px-2 py-1 font-medium"
                      >
                        Catat
                      </button>
                      <button
                        onClick={() => onToggleRecurring(r.id)}
                        className={`rounded-lg px-2 py-1 ${th.chip}`}
                      >
                        {r.active ? "Aktif" : "Jeda"}
                      </button>
                      <button
                        onClick={() => onDeleteRecurring(r.id)}
                        aria-label="Hapus jadwal rutin"
                        className="rounded-lg px-2 py-1 text-red-400"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Wallets */}
        <h3 className={heading}>Wallets</h3>
        <div
          className={`rounded-2xl border p-3.5 space-y-3 ${
            dark ? "border-white/10 bg-white/5" : "border-black/[0.06] bg-black/[0.02]"
          }`}
        >
          <div className="flex flex-wrap gap-1.5">
            {wallets.map((w) => (
              <span key={w.id} className={`rounded-full px-3 py-1 text-xs font-medium ${th.chip}`}>
                {w.icon} {w.name}
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <select
              aria-label="Wallet icon"
              value={newWalletIcon}
              onChange={(e) => setNewWalletIcon(e.target.value)}
              className={selectCls}
            >
              {EMOJI_CHOICES.map((em) => (
                <option key={em} value={em}>
                  {em}
                </option>
              ))}
            </select>
            <input
              value={newWalletName}
              maxLength={24}
              onChange={(e) => setNewWalletName(e.target.value)}
              placeholder="New wallet (e.g. GoPay, BCA)"
              className={inputCls}
            />
            <button
              onClick={handleCreateWallet}
              disabled={!newWalletName.trim()}
              className="shrink-0 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white transition active:scale-95 disabled:opacity-40"
            >
              Add
            </button>
          </div>
        </div>

        {/* Custom Categories */}
        <h3 className={heading}>Custom categories ({allCategories.length} total)</h3>
        <div
          className={`rounded-2xl border p-3.5 space-y-3 ${
            dark ? "border-white/10 bg-white/5" : "border-black/[0.06] bg-black/[0.02]"
          }`}
        >
          <div className="flex gap-2">
            <select
              aria-label="Category icon"
              value={newCatIcon}
              onChange={(e) => setNewCatIcon(e.target.value)}
              className={selectCls}
            >
              {EMOJI_CHOICES.map((em) => (
                <option key={em} value={em}>
                  {em}
                </option>
              ))}
            </select>
            <select
              aria-label="Category type"
              value={newCatType}
              onChange={(e) => setNewCatType(e.target.value as TxType)}
              className={selectCls}
            >
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </select>
            <input
              value={newCatName}
              maxLength={24}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="Category name"
              className={inputCls}
            />
            <button
              onClick={handleCreateCategory}
              disabled={!newCatName.trim()}
              className="shrink-0 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white transition active:scale-95 disabled:opacity-40"
            >
              Add
            </button>
          </div>

          {customCats.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {customCats.map((c) => (
                <button
                  key={c.id}
                  onClick={() => onDeleteCategory(c.id)}
                  title="Remove custom category"
                  className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs transition active:scale-95 ${th.chip}`}
                >
                  <span>
                    {c.icon} {c.label}
                  </span>
                  <span className="opacity-60">×</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Export */}
        <h3 className={heading}>Export</h3>
        <div className={`mb-2 grid grid-cols-2 rounded-2xl p-1 ${th.chip}`}>
          {(
            [
              ["all", "All time"],
              ["month", formatMonth(month)],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setScope(id)}
              className={`truncate rounded-xl px-2 py-1.5 text-sm font-medium capitalize transition active:scale-95 ${
                scope === id ? (dark ? "bg-white/15" : "bg-white shadow-sm") : th.sub
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <Row
          icon="📄"
          title="Export CSV"
          sub={`${scoped.length} transactions · Date, Type, Category, Wallet, Note, Amount`}
          onClick={exportCSV}
        />

        {/* Backup */}
        <h3 className={heading}>Backup</h3>
        <div className="space-y-2">
          <Row
            icon="💾"
            title="Backup JSON"
            sub="Download transactions, wallets, custom categories & recurring rules"
            onClick={backup}
          />
          <Row
            icon="📥"
            title="Restore from JSON"
            sub="Choose a backup file; you'll confirm before it overwrites"
            onClick={() => fileRef.current?.click()}
          />
          <input ref={fileRef} type="file" accept="application/json,.json" onChange={onFile} className="hidden" />
        </div>

        {/* Data */}
        <h3 className={heading}>Data</h3>
        <div className="space-y-2">
          <Row
            icon="🧪"
            title="Restore sample data"
            sub="Replace everything with 6 sample transactions"
            onClick={() => setPending({ kind: "sample" })}
          />
          <Row
            icon="🗑️"
            title="Clear all transactions"
            sub="Start from an empty tracker"
            onClick={() => setPending({ kind: "clear" })}
            danger
          />
        </div>

        <p className={`mt-5 px-1 text-xs leading-relaxed ${th.sub}`}>
          Data tersimpan lokal di browser perangkat ini. Ekspor JSON secara berkala sebagai cadangan.
        </p>
      </div>
    </div>
  );
}

const dayLabel = (iso: string) => {
  const now = new Date();
  if (iso === toISO(now)) return "Today";
  if (iso === toISO(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return "Yesterday";
  return new Date(iso + "T00:00:00").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

function TransactionsView({
  txs,
  month,
  wallets,
  categories,
  customCats,
  walletFilter,
  onWalletFilterChange,
  dark,
  th,
  onEdit,
}: {
  txs: Tx[];
  month: Date;
  wallets: Wallet[];
  categories: Cat[];
  customCats: Cat[];
  walletFilter: string;
  onWalletFilterChange: (id: string) => void;
  dark: boolean;
  th: Theme;
  onEdit: (t: Tx) => void;
}) {
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("all");
  const [type, setType] = useState<"all" | TxType>("all");
  const key = monthKey(month);

  const filtersActive =
    query.trim() !== "" || cat !== "all" || type !== "all" || walletFilter !== "all";

  const clear = () => {
    setQuery("");
    setCat("all");
    setType("all");
    onWalletFilterChange("all");
  };

  const inMonthCount = useMemo(() => txs.filter((t) => t.date.startsWith(key)).length, [txs, key]);

  const { filteredList, groups, summary } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = txs
      .filter((t) => t.date.startsWith(key))
      .filter((t) => type === "all" || t.type === type)
      .filter((t) => cat === "all" || t.category === cat)
      .filter((t) => walletFilter === "all" || t.walletId === walletFilter)
      .filter((t) => {
        if (!q) return true;
        const cLabel = findCategory(t.category, customCats).label.toLowerCase();
        const wName = findWallet(t.walletId, wallets).name.toLowerCase();
        return t.note.toLowerCase().includes(q) || cLabel.includes(q) || wName.includes(q);
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

    let inc = 0;
    let exp = 0;
    const map = new Map<string, Tx[]>();
    for (const t of list) {
      if (t.type === "income") inc += t.amount;
      else exp += t.amount;
      const g = map.get(t.date);
      if (g) g.push(t);
      else map.set(t.date, [t]);
    }

    return {
      filteredList: list,
      groups: [...map.entries()],
      summary: { count: list.length, income: inc, expense: exp, net: inc - exp },
    };
  }, [txs, key, query, cat, type, walletFilter, customCats, wallets]);

  const pill = (active: boolean) => {
    const cls = active
      ? "bg-teal-600 border-teal-600 text-white"
      : dark
      ? "border-white/10 bg-white/5"
      : "border-black/[0.08] bg-white/60";
    return `shrink-0 rounded-full border px-3.5 py-1.5 text-sm transition active:scale-95 ${cls}`;
  };

  return (
    <div className="space-y-3">
      <div className={`flex items-center gap-2 rounded-2xl border backdrop-blur-xl px-3.5 ${th.glass}`}>
        <Icon d={ICONS.search} className={`w-4 h-4 shrink-0 ${th.sub}`} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search note, category, or wallet"
          aria-label="Search transactions"
          className="w-full bg-transparent py-3 text-sm outline-none"
        />
        {query && (
          <button aria-label="Clear search" onClick={() => setQuery("")} className="p-1 active:scale-90 transition">
            <Icon d={ICONS.close} className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className={`grid grid-cols-3 rounded-2xl p-1 ${th.chip}`}>
        {(["all", "expense", "income"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setType(t)}
            className={`rounded-xl py-1.5 text-sm font-medium capitalize transition active:scale-95 ${
              type === t ? (dark ? "bg-white/15" : "bg-white shadow-sm") : th.sub
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Wallet filter */}
      <div className="-mx-4 px-4 flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]">
        <button onClick={() => onWalletFilterChange("all")} className={pill(walletFilter === "all")}>
          All Wallets
        </button>
        {wallets.map((w) => (
          <button key={w.id} onClick={() => onWalletFilterChange(w.id)} className={pill(walletFilter === w.id)}>
            {w.icon} {w.name}
          </button>
        ))}
      </div>

      {/* Category filter */}
      <div className="-mx-4 px-4 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
        <button onClick={() => setCat("all")} className={pill(cat === "all")}>
          All Categories
        </button>
        {categories.map((c) => (
          <button key={c.id} onClick={() => setCat(c.id)} className={pill(cat === c.id)}>
            {c.icon} {c.label}
          </button>
        ))}
      </div>

      {/* Filtered result summary */}
      {filtersActive && filteredList.length > 0 && (
        <div
          className={`rounded-2xl border backdrop-blur-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${th.glass}`}
        >
          <span className={`font-medium ${th.sub}`}>{summary.count} matched</span>
          <div className="flex items-center gap-3 tabular-nums">
            <span className={dark ? "text-emerald-400" : "text-emerald-600"}>+{formatIDR(summary.income)}</span>
            <span className={dark ? "text-red-400" : "text-red-600"}>-{formatIDR(summary.expense)}</span>
            <span className="font-semibold">
              Net: {summary.net > 0 ? "+" : ""}
              {formatIDR(summary.net)}
            </span>
          </div>
        </div>
      )}

      {groups.length === 0 ? (
        <div className={`mt-4 rounded-3xl border backdrop-blur-xl px-6 py-12 text-center ${th.glass}`}>
          <div className="text-4xl">{filtersActive ? "🔍" : "🗒️"}</div>
          <h2 className="mt-3 text-base font-semibold">
            {filtersActive ? "No matching transactions" : "Nothing this month"}
          </h2>
          <p className={`mt-1 text-sm ${th.sub}`}>
            {filtersActive
              ? "Try a different search or filter."
              : inMonthCount === 0
              ? "Tap + to add a transaction for this month."
              : ""}
          </p>
          {filtersActive && (
            <button
              onClick={clear}
              className="mt-4 rounded-full bg-teal-600 px-5 py-2 text-sm font-medium text-white active:scale-95 transition"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        groups.map(([date, items]) => {
          const net = items.reduce((n, t) => n + (t.type === "income" ? t.amount : -t.amount), 0);
          return (
            <section key={date}>
              <div
                className={`sticky top-0 z-10 -mx-4 px-5 py-2 flex items-center justify-between text-xs font-medium backdrop-blur-xl ${
                  dark ? "bg-neutral-950/80" : "bg-stone-100/80"
                } ${th.sub}`}
              >
                <span>{dayLabel(date)}</span>
                <span className={`tabular-nums ${net > 0 ? (dark ? "text-emerald-400" : "text-emerald-600") : ""}`}>
                  {net > 0 ? "+" : ""}
                  {formatIDR(net)}
                </span>
              </div>
              <ul
                className={`rounded-2xl border backdrop-blur-xl divide-y ${th.glass} ${
                  dark ? "divide-white/10" : "divide-black/[0.06]"
                }`}
              >
                {items.map((t) => (
                  <TxRow
                    key={t.id}
                    t={t}
                    cat={findCategory(t.category, customCats)}
                    wallet={findWallet(t.walletId, wallets)}
                    dark={dark}
                    sub={th.sub}
                    chip={th.chip}
                    onClick={() => onEdit(t)}
                  />
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}

/* ───────── AI Financial Insight Engine ───────── */
interface AIAnalysis {
  score: number;
  verdict: "Sangat Hemat" | "Seimbang & Terkendali" | "Mulai Boros" | "Terlalu Boros" | "Belum Ada Data";
  badgeColor: string;
  headline: string;
  tips: string[];
  savingsRate: number;
  momDeltaPct: number | null;
}

const CAT_COLORS: Record<string, string> = {
  food: "#f59e0b",
  transport: "#0ea5e9",
  bills: "#8b5cf6",
  shopping: "#ec4899",
  entertainment: "#f43f5e",
  other: "#64748b",
};

const PALETTE_FALLBACK = ["#14b8a6", "#f97316", "#6366f1", "#eab308", "#06b6d4", "#a855f7"];
const colorOf = (id: string, idx: number) => CAT_COLORS[id] ?? PALETTE_FALLBACK[idx % PALETTE_FALLBACK.length];
const pctFmt = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });

function buildAIAnalysis(params: {
  income: number;
  expense: number;
  prevExpense: number;
  rows: { id: string; value: number; pct: number; cat: Cat }[];
  txCount: number;
  walletLabel: string;
}): AIAnalysis {
  const { income, expense, prevExpense, rows, txCount, walletLabel } = params;

  if (txCount === 0 || (income === 0 && expense === 0)) {
    return {
      score: 0,
      verdict: "Belum Ada Data",
      badgeColor: "bg-neutral-500/20 text-neutral-300",
      headline: `Belum ada catatan transaksi di ${walletLabel} pada bulan ini untuk dianalisis.`,
      tips: [
        "Catat pemasukan dan pengeluaran harian agar AI dapat menghitung rasio hemat/boros secara akurat.",
        "Gunakan fitur Transaksi Rutin untuk tagihan tetap seperti internet, kos, atau gaji bulanan.",
      ],
      savingsRate: 0,
      momDeltaPct: null,
    };
  }

  const topCat = rows[0];
  const momDeltaPct = prevExpense > 0 ? ((expense - prevExpense) / prevExpense) * 100 : null;
  const savingsRate = income > 0 ? ((income - expense) / income) * 100 : expense > 0 ? -100 : 0;

  let score = 70;
  if (income > 0) {
    const ratio = expense / income;
    if (ratio <= 0.4) score = 94;
    else if (ratio <= 0.6) score = 84;
    else if (ratio <= 0.8) score = 70;
    else if (ratio <= 1.0) score = 52;
    else score = 30;
  } else {
    score = expense > 0 ? 45 : 70;
  }

  if (momDeltaPct !== null) {
    if (momDeltaPct <= -10) score = Math.min(99, score + 6);
    else if (momDeltaPct >= 25) score = Math.max(15, score - 10);
  }

  let verdict: AIAnalysis["verdict"] = "Seimbang & Terkendali";
  let badgeColor = "bg-teal-500/20 text-teal-300";
  if (score >= 82) {
    verdict = "Sangat Hemat";
    badgeColor = "bg-emerald-500/20 text-emerald-300";
  } else if (score >= 65) {
    verdict = "Seimbang & Terkendali";
    badgeColor = "bg-teal-500/20 text-teal-300";
  } else if (score >= 48) {
    verdict = "Mulai Boros";
    badgeColor = "bg-amber-500/20 text-amber-300";
  } else {
    verdict = "Terlalu Boros";
    badgeColor = "bg-red-500/20 text-red-300";
  }

  const headline =
    income > 0
      ? expense > income
        ? `Pengeluaran (${formatIDR(expense)}) melebihi pemasukan (${formatIDR(income)}) sebesar ${formatIDR(expense - income)} di ${walletLabel}.`
        : `Kamu menyisihkan ${pctFmt.format(Math.max(0, savingsRate))}% (${formatIDR(income - expense)}) dari pemasukan bulan ini di ${walletLabel}.`
      : `Total pengeluaran bulan ini tercatat ${formatIDR(expense)} tanpa pemasukan tercatat di ${walletLabel}.`;

  const tips: string[] = [];

  if (topCat && topCat.pct >= 35) {
    const targetSave = Math.round(topCat.value * 0.15);
    tips.push(
      `Kategori ${topCat.cat.icon} ${topCat.cat.label} menyerap ${pctFmt.format(topCat.pct)}% pengeluaran (${formatIDR(topCat.value)}). Pangkas 15% untuk hemat ${formatIDR(targetSave)}.`
    );
  } else if (topCat) {
    tips.push(
      `Distribusi pengeluaran cukup merata dengan pos terbesar di ${topCat.cat.icon} ${topCat.cat.label} (${pctFmt.format(topCat.pct)}%).`
    );
  }

  if (momDeltaPct !== null) {
    if (momDeltaPct > 10) {
      tips.push(
        `Pengeluaran naik ${pctFmt.format(momDeltaPct)}% dibanding bulan lalu (${formatIDR(prevExpense)}). Cek transaksi non-rutin minggu ini.`
      );
    } else if (momDeltaPct < -5) {
      tips.push(
        `Bagus! Pengeluaran turun ${pctFmt.format(Math.abs(momDeltaPct))}% dibanding bulan lalu (${formatIDR(prevExpense)}).`
      );
    }
  }

  if (income > 0 && savingsRate < 20) {
    const idealSave = Math.round(income * 0.2);
    const gap = Math.max(0, idealSave - (income - expense));
    tips.push(
      `Target tabungan sehat minimal 20% (${formatIDR(idealSave)}). Kurangi belanja impulsif sekitar ${formatIDR(gap)} lagi.`
    );
  } else if (income > 0 && savingsRate >= 20) {
    tips.push(
      `Rasio tabunganmu sudah melampaui standar sehat 20%. Pertimbangkan memindahkan surplus ke dompet tabungan khusus.`
    );
  }

  if (tips.length === 0) {
    tips.push("Pertahankan pencatatan setiap transaksi kecil agar pola pengeluaran tetap terbaca jelas.");
  }

  return { score, verdict, badgeColor, headline, tips: tips.slice(0, 3), savingsRate, momDeltaPct };
}

/* ───────── Investment Advisor Engine (Live Market Sync) ───────── */
type RiskProfile = "conservative" | "moderate" | "aggressive";

interface MarketRates {
  usdToIdr: number; // Rp per 1 USD
  goldPerGram: number; // Rp / gram
  btcPrice: number; // Rp / BTC
  ihsgTrend: "bullish" | "sideways" | "bearish";
  updatedAt?: string; // ISO timestamp
}

const TROY_OUNCE_IN_GRAMS = 31.1034768;

const DEFAULT_MARKET_RATES: MarketRates = {
  usdToIdr: 16250,
  goldPerGram: 2483000,
  btcPrice: 818000000,
  ihsgTrend: "sideways",
};

function loadMarketRates(): MarketRates {
  try {
    const raw = localStorage.getItem(MARKET_KEY);
    if (!raw) return DEFAULT_MARKET_RATES;
    const p = JSON.parse(raw);
    return {
      usdToIdr: typeof p.usdToIdr === "number" && p.usdToIdr > 0 ? p.usdToIdr : DEFAULT_MARKET_RATES.usdToIdr,
      goldPerGram: typeof p.goldPerGram === "number" && p.goldPerGram > 0 ? p.goldPerGram : DEFAULT_MARKET_RATES.goldPerGram,
      btcPrice: typeof p.btcPrice === "number" && p.btcPrice > 0 ? p.btcPrice : DEFAULT_MARKET_RATES.btcPrice,
      ihsgTrend: p.ihsgTrend === "bullish" || p.ihsgTrend === "bearish" ? p.ihsgTrend : "sideways",
      updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : undefined,
    };
  } catch {
    return DEFAULT_MARKET_RATES;
  }
}

async function fetchLiveMarketRates(current: MarketRates): Promise<{ rates: MarketRates; partial: boolean }> {
  let usdToIdr = current.usdToIdr;
  let goldPerGram = current.goldPerGram;
  let btcPrice = current.btcPrice;
  let fxOk = false;
  let cryptoGoldOk = false;

  const [fxRes, cgRes] = await Promise.allSettled([
    fetch("https://open.er-api.com/v6/latest/USD"),
    fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,pax-gold&vs_currencies=idr"),
  ]);

  if (fxRes.status === "fulfilled" && fxRes.value.ok) {
    const fxJson = await fxRes.value.json();
    const idrRate = fxJson?.rates?.IDR;
    if (typeof idrRate === "number" && idrRate > 0) {
      usdToIdr = Math.round(idrRate);
      fxOk = true;
    }
  }

  if (cgRes.status === "fulfilled" && cgRes.value.ok) {
    const cgJson = await cgRes.value.json();
    const btcIdr = cgJson?.bitcoin?.idr;
    const paxgIdr = cgJson?.["pax-gold"]?.idr;
    if (typeof btcIdr === "number" && btcIdr > 0) {
      btcPrice = Math.round(btcIdr);
      cryptoGoldOk = true;
    }
    if (typeof paxgIdr === "number" && paxgIdr > 0) {
      goldPerGram = Math.round(paxgIdr / TROY_OUNCE_IN_GRAMS);
      cryptoGoldOk = true;
    }
  }

  if (!fxOk && !cryptoGoldOk) {
    throw new Error("Gagal mengambil data pasar.");
  }

  return {
    rates: {
      ...current,
      usdToIdr,
      goldPerGram,
      btcPrice,
      updatedAt: new Date().toISOString(),
    },
    partial: !(fxOk && cryptoGoldOk),
  };
}

function buildInvestmentPlan(params: {
  surplus: number;
  expense: number;
  profile: RiskProfile;
  market: MarketRates;
}) {
  const { surplus, expense, profile, market } = params;
  const investable = Math.max(0, surplus);

  const baseWeights: Record<RiskProfile, { cash: number; gold: number; stock: number; crypto: number }> = {
    conservative: { cash: 45, gold: 35, stock: 15, crypto: 5 },
    moderate: { cash: 30, gold: 30, stock: 30, crypto: 10 },
    aggressive: { cash: 15, gold: 20, stock: 45, crypto: 20 },
  };

  const w = { ...baseWeights[profile] };

  // Penyesuaian taktis berdasarkan tren saham & kurs USD/IDR
  if (market.ihsgTrend === "bearish" && w.stock >= 10) {
    w.stock -= 5;
    w.gold += 5;
  } else if (market.ihsgTrend === "bullish" && w.cash >= 10) {
    w.cash -= 5;
    w.stock += 5;
  }

  const weakRupiah = market.usdToIdr >= 16500;
  if (weakRupiah && w.cash >= 10) {
    w.cash -= 5;
    w.gold += 5;
  }

  const cashAmt = Math.round((investable * w.cash) / 100);
  const goldAmt = Math.round((investable * w.gold) / 100);
  const stockAmt = Math.round((investable * w.stock) / 100);
  const cryptoAmt = Math.max(0, investable - cashAmt - goldAmt - stockAmt);

  const estGoldGram = market.goldPerGram > 0 ? goldAmt / market.goldPerGram : 0;
  const estBtcUnit = market.btcPrice > 0 ? cryptoAmt / market.btcPrice : 0;
  const estUsdEq = market.usdToIdr > 0 ? cashAmt / market.usdToIdr : 0;

  const fxNote = weakRupiah
    ? `Kurs USD tinggi (${formatIDR(market.usdToIdr)}): porsi emas ditambah +5% untuk lindung nilai terhadap pelemahan Rupiah.`
    : `Kurs USD stabil di ${formatIDR(market.usdToIdr)}: likuiditas Rupiah tetap terjaga optimal.`;

  const stockNote =
    market.ihsgTrend === "bearish"
      ? "Pasar saham tertekan: cicil bertahap (DCA) pada saham berfundamental kuat."
      : market.ihsgTrend === "bullish"
      ? "Pasar saham menguat: hindari FOMO di harga pucuk, tetap disiplin DCA."
      : "Pasar saham bergerak mendatar (sideways): ideal untuk akumulasi rutin reksa dana indeks / bluechip.";

  return {
    investable,
    weights: w,
    allocations: [
      {
        id: "cash",
        icon: "🛡️",
        label: "Dana Darurat / RDPU / USD",
        pct: w.cash,
        amount: cashAmt,
        detail:
          expense > 0
            ? `Setara ± $${estUsdEq.toFixed(1)} USD · Target darurat ${formatIDR(expense * 3)} – ${formatIDR(expense * 6)}`
            : `Setara ± $${estUsdEq.toFixed(1)} USD (@ ${formatIDR(market.usdToIdr)})`,
      },
      {
        id: "gold",
        icon: "🪙",
        label: "Emas (Tabungan / Batangan)",
        pct: w.gold,
        amount: goldAmt,
        detail: `Setara ± ${estGoldGram.toFixed(3)} gr @ ${formatIDR(market.goldPerGram)}/gr`,
      },
      {
        id: "stock",
        icon: "📈",
        label: "Saham Bluechip / Indeks (DCA)",
        pct: w.stock,
        amount: stockAmt,
        detail: `Strategi cicil berkala (sentimen: ${market.ihsgTrend.toUpperCase()})`,
      },
      {
        id: "crypto",
        icon: "₿",
        label: "Kripto (BTC / Aset Utama)",
        pct: w.crypto,
        amount: cryptoAmt,
        detail: `Setara ± ${estBtcUnit.toFixed(6)} BTC @ ${formatIDR(market.btcPrice)}`,
      },
    ],
    marketNote: `${fxNote} ${stockNote}`,
  };
}

function AnalyticsView({
  txs,
  month,
  wallets,
  customCats,
  dark,
  th,
}: {
  txs: Tx[];
  month: Date;
  wallets: Wallet[];
  customCats: Cat[];
  dark: boolean;
  th: Theme;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [walletId, setWalletId] = useState<string>("all");

  const [riskProfile, setRiskProfile] = useState<RiskProfile>("moderate");
  const [market, setMarket] = useState<MarketRates>(loadMarketRates);
  const [editMarket, setEditMarket] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const key = monthKey(month);
  const prevKey = monthKey(new Date(month.getFullYear(), month.getMonth() - 1, 1));

  useEffect(() => {
    try {
      localStorage.setItem(MARKET_KEY, JSON.stringify(market));
    } catch {
      /* ignore */
    }
  }, [market]);

  const syncRates = async (force = false) => {
    if (!force && market.updatedAt) {
      const ageMs = Date.now() - Date.parse(market.updatedAt);
      if (!Number.isNaN(ageMs) && ageMs < 15 * 60 * 1000) return;
    }
    setSyncing(true);
    setSyncError(null);
    try {
      const { rates, partial } = await fetchLiveMarketRates(market);
      setMarket(rates);
      if (partial) {
        setSyncError("Sebagian harga ter-update (menggunakan cache untuk sumber yang sibuk).");
      }
    } catch {
      setSyncError("Gagal sync otomatis (offline/limit). Menampilkan harga terakhir.");
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    syncRates(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { income, expense, prevExpense, txCount, rows } = useMemo(() => {
    let inc = 0,
      exp = 0,
      prevExp = 0,
      count = 0;
    const byCat = new Map<string, number>();
    for (const t of txs) {
      if (walletId !== "all" && t.walletId !== walletId) continue;
      if (t.date.startsWith(prevKey) && t.type === "expense") {
        prevExp += t.amount;
      }
      if (!t.date.startsWith(key)) continue;
      count++;
      if (t.type === "income") inc += t.amount;
      else {
        exp += t.amount;
        byCat.set(t.category, (byCat.get(t.category) ?? 0) + t.amount);
      }
    }
    const sortedEntries = [...byCat.entries()].sort((a, b) => b[1] - a[1]);
    const list = sortedEntries.map(([id, value], idx) => ({
      id,
      value,
      pct: exp ? (value / exp) * 100 : 0,
      cat: findCategory(id, customCats),
      color: colorOf(id, idx),
    }));
    return { income: inc, expense: exp, prevExpense: prevExp, txCount: count, rows: list };
  }, [txs, key, prevKey, walletId, customCats]);

  const walletLabel =
    walletId === "all" ? "semua dompet" : findWallet(walletId, wallets).name;

  const aiInsight = useMemo(
    () =>
      buildAIAnalysis({
        income,
        expense,
        prevExpense,
        rows,
        txCount,
        walletLabel,
      }),
    [income, expense, prevExpense, rows, txCount, walletLabel]
  );

  const net = income - expense;

  const investPlan = useMemo(
    () =>
      buildInvestmentPlan({
        surplus: net,
        expense,
        profile: riskProfile,
        market,
      }),
    [net, expense, riskProfile, market]
  );

  const max = Math.max(income, expense, 1);
  const cand = hover ?? selected;
  const active = rows.find((r) => r.id === cand) ?? null;

  const R = 70;
  const C = 2 * Math.PI * R;
  let acc = 0;

  const interact = (id: string) => ({
    onClick: () => setSelected((s) => (s === id ? null : id)),
    onPointerEnter: (e: PointerEvent) => {
      if (e.pointerType === "mouse") setHover(id);
    },
    onPointerLeave: () => setHover(null),
  });

  const card = `rounded-3xl border backdrop-blur-xl p-5 ${th.glass}`;
  const track = dark ? "bg-white/10" : "bg-black/[0.06]";
  const pill = (activePill: boolean) => {
    const cls = activePill
      ? "bg-teal-600 border-teal-600 text-white"
      : dark
      ? "border-white/10 bg-white/5"
      : "border-black/[0.08] bg-white/60";
    return `shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition active:scale-95 ${cls}`;
  };

  const updatedLabel = market.updatedAt
    ? new Date(market.updatedAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
    : "Default";

  return (
    <div className="space-y-4">
      <div className="-mx-4 px-4 flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]">
        <button onClick={() => setWalletId("all")} className={pill(walletId === "all")}>
          All Wallets
        </button>
        {wallets.map((w) => (
          <button key={w.id} onClick={() => setWalletId(w.id)} className={pill(walletId === w.id)}>
            {w.icon} {w.name}
          </button>
        ))}
      </div>

      {/* AI Financial Advisor Card */}
      <section
        className={`rounded-3xl border p-5 backdrop-blur-xl ${
          dark
            ? "bg-gradient-to-br from-teal-950/80 via-neutral-900/90 to-neutral-900/90 border-teal-400/25"
            : "bg-gradient-to-br from-teal-50 via-white to-stone-50 border-teal-600/20"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-600 text-white">
              <Icon d={ICONS.sparkles} className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold">AI Financial Advisor</h2>
              <p className={`text-[11px] ${th.sub}`}>Analisis hemat & boros · {formatMonth(month)}</p>
            </div>
          </div>
          {aiInsight.score > 0 && (
            <div className="text-right">
              <span className="text-lg font-bold tabular-nums">{aiInsight.score}</span>
              <span className={`text-xs ${th.sub}`}>/100</span>
            </div>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              dark ? aiInsight.badgeColor : "bg-teal-600/15 text-teal-800"
            }`}
          >
            {aiInsight.verdict}
          </span>
          {aiInsight.momDeltaPct !== null && (
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${th.chip}`}>
              {aiInsight.momDeltaPct > 0 ? "▲" : "▼"} {pctFmt.format(Math.abs(aiInsight.momDeltaPct))}% vs bulan lalu
            </span>
          )}
        </div>

        <p className="mt-3 text-sm leading-relaxed font-medium">{aiInsight.headline}</p>

        <div className="mt-3 space-y-2">
          {aiInsight.tips.map((tip, i) => (
            <div
              key={i}
              className={`rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                dark ? "bg-white/[0.05] text-neutral-200" : "bg-black/[0.04] text-neutral-700"
              }`}
            >
              💡 {tip}
            </div>
          ))}
        </div>
      </section>

      {/* Live Market & Investment Advisor Card */}
      <section className={card}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Saran Alokasi Investasi</h2>
            <p className={`text-xs ${th.sub}`}>
              Surplus bulan ini: <span className="font-semibold">{net > 0 ? formatIDR(net) : "Rp 0"}</span>
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => syncRates(true)}
              disabled={syncing}
              title="Perbarui kurs USD, Emas & BTC"
              className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition active:scale-95 ${th.chip} disabled:opacity-50`}
            >
              <Icon d={ICONS.refresh} className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
              <span>{syncing ? "Sync..." : "Sync"}</span>
            </button>
            <button
              type="button"
              onClick={() => setEditMarket((v) => !v)}
              className={`rounded-full px-2.5 py-1 text-xs font-medium transition active:scale-95 ${th.chip}`}
            >
              {editMarket ? "Tutup" : "⚙️"}
            </button>
          </div>
        </div>

        {/* Live Ticker Strip */}
        <div
          className={`mt-3 grid grid-cols-3 gap-1.5 rounded-2xl border p-2.5 text-center ${
            dark ? "border-white/10 bg-white/[0.03]" : "border-black/[0.05] bg-black/[0.02]"
          }`}
        >
          <div>
            <p className={`text-[10px] ${th.sub}`}>🇺🇸 USD/IDR</p>
            <p className="mt-0.5 text-xs font-semibold tabular-nums">{formatIDR(market.usdToIdr)}</p>
          </div>
          <div className={`border-x ${dark ? "border-white/10" : "border-black/[0.06]"}`}>
            <p className={`text-[10px] ${th.sub}`}>🪙 Emas/gr</p>
            <p className="mt-0.5 text-xs font-semibold tabular-nums">{formatIDR(market.goldPerGram)}</p>
          </div>
          <div>
            <p className={`text-[10px] ${th.sub}`}>₿ BTC/IDR</p>
            <p className="mt-0.5 text-xs font-semibold tabular-nums">
              {idr.format(Math.round(market.btcPrice / 1000000))} jt
            </p>
          </div>
        </div>

        <div className={`mt-1.5 flex items-center justify-between px-1 text-[10px] ${th.sub}`}>
          <span>Update pasar: {updatedLabel}</span>
          <span>Sentimen Saham: {market.ihsgTrend.toUpperCase()}</span>
        </div>

        {syncError && (
          <p className={`mt-2 rounded-xl px-3 py-1.5 text-[11px] ${dark ? "bg-amber-500/10 text-amber-300" : "bg-amber-50 text-amber-700"}`}>
            {syncError}
          </p>
        )}

        {/* Editable Market Override */}
        {editMarket && (
          <div
            className={`mt-3 space-y-2.5 rounded-2xl border p-3 text-xs ${
              dark ? "border-white/10 bg-white/[0.04]" : "border-black/[0.06] bg-black/[0.02]"
            }`}
          >
            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className={`block mb-1 text-[11px] ${th.sub}`}>USD/IDR</span>
                <input
                  inputMode="numeric"
                  value={idr.format(market.usdToIdr)}
                  onChange={(e) => {
                    const val = Number(e.target.value.replace(/\D/g, "")) || 0;
                    setMarket((m) => ({ ...m, usdToIdr: val }));
                  }}
                  className={`w-full rounded-xl border px-2 py-1.5 text-xs font-medium tabular-nums outline-none ${
                    dark ? "border-white/10 bg-neutral-900" : "border-black/[0.08] bg-white"
                  }`}
                />
              </label>
              <label className="block">
                <span className={`block mb-1 text-[11px] ${th.sub}`}>Emas / gr</span>
                <input
                  inputMode="numeric"
                  value={idr.format(market.goldPerGram)}
                  onChange={(e) => {
                    const val = Number(e.target.value.replace(/\D/g, "")) || 0;
                    setMarket((m) => ({ ...m, goldPerGram: val }));
                  }}
                  className={`w-full rounded-xl border px-2 py-1.5 text-xs font-medium tabular-nums outline-none ${
                    dark ? "border-white/10 bg-neutral-900" : "border-black/[0.08] bg-white"
                  }`}
                />
              </label>
              <label className="block">
                <span className={`block mb-1 text-[11px] ${th.sub}`}>1 BTC (Rp)</span>
                <input
                  inputMode="numeric"
                  value={idr.format(market.btcPrice)}
                  onChange={(e) => {
                    const val = Number(e.target.value.replace(/\D/g, "")) || 0;
                    setMarket((m) => ({ ...m, btcPrice: val }));
                  }}
                  className={`w-full rounded-xl border px-2 py-1.5 text-xs font-medium tabular-nums outline-none ${
                    dark ? "border-white/10 bg-neutral-900" : "border-black/[0.08] bg-white"
                  }`}
                />
              </label>
            </div>
            <label className="block">
              <span className={`block mb-1 ${th.sub}`}>Sentimen Pasar Saham (IHSG)</span>
              <select
                value={market.ihsgTrend}
                onChange={(e) =>
                  setMarket((m) => ({ ...m, ihsgTrend: e.target.value as MarketRates["ihsgTrend"] }))
                }
                className={`w-full rounded-xl border px-2.5 py-1.5 text-xs font-medium outline-none ${
                  dark ? "border-white/10 bg-neutral-900" : "border-black/[0.08] bg-white"
                }`}
              >
                <option value="bullish">Naik / Bullish</option>
                <option value="sideways">Mendatar / Sideways</option>
                <option value="bearish">Turun / Bearish</option>
              </select>
            </label>
          </div>
        )}

        {/* Risk profile selector */}
        <div className={`mt-3 grid grid-cols-3 rounded-2xl p-1 ${th.chip}`}>
          {(
            [
              ["conservative", "Konservatif"],
              ["moderate", "Moderat"],
              ["aggressive", "Agresif"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setRiskProfile(id)}
              className={`rounded-xl py-1.5 text-xs font-medium transition active:scale-95 ${
                riskProfile === id ? (dark ? "bg-white/15" : "bg-white shadow-sm") : th.sub
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {investPlan.investable <= 0 ? (
          <div className={`mt-3 rounded-2xl p-3.5 text-xs leading-relaxed ${th.chip} ${th.sub}`}>
            Belum ada surplus positif bulan ini. Fokuskan dulu untuk menekan pengeluaran agar muncul dana dingin untuk investasi.
          </div>
        ) : (
          <>
            <div className="mt-3 space-y-2">
              {investPlan.allocations.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-2xl border px-3.5 py-2.5 ${
                    dark ? "border-white/10 bg-white/[0.03]" : "border-black/[0.05] bg-black/[0.02]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-medium truncate">
                      {item.icon} {item.label}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-teal-400">
                      {formatIDR(item.amount)} <span className={`text-xs font-normal ${th.sub}`}>({item.pct}%)</span>
                    </span>
                  </div>
                  <p className={`mt-0.5 text-[11px] ${th.sub}`}>{item.detail}</p>
                </div>
              ))}
            </div>

            <p className={`mt-3 rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${th.chip}`}>
              📊 {investPlan.marketNote}
            </p>
            <p className={`mt-2 text-[10px] leading-normal ${th.sub}`}>
              *Kurs USD/IDR dari Open Exchange Rates; Emas (XAU) & BTC dari CoinGecko. Simulasi edukatif, bukan saran investasi resmi.
            </p>
          </>
        )}
      </section>

      {/* Income vs expense */}
      <section className={card}>
        <h2 className="text-base font-semibold">Income vs. expense</h2>
        <p className={`mt-3 text-xs ${th.sub}`}>Net cashflow</p>
        <p
          className={`text-2xl font-semibold tabular-nums tracking-tight ${
            net > 0
              ? dark
                ? "text-emerald-400"
                : "text-emerald-600"
              : net < 0
              ? dark
                ? "text-red-400"
                : "text-red-600"
              : ""
          }`}
        >
          {net > 0 ? "+" : ""}
          {formatIDR(net)}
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
                <div
                  className={`h-full rounded-full transition-all duration-500 ${b.bar}`}
                  style={{ width: `${(b.value / max) * 100}%` }}
                />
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
            <p className={`mt-1 text-sm ${th.sub}`}>Add an expense with + or pick another month/wallet.</p>
          </div>
        ) : (
          <>
            <div className="relative mx-auto mt-3 h-[220px] w-[220px]">
              <svg viewBox="0 0 200 200" className="h-full w-full" role="img" aria-label="Expenses by category donut chart">
                <circle
                  cx="100"
                  cy="100"
                  r={R}
                  fill="none"
                  strokeWidth="24"
                  stroke={dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)"}
                />
                {rows.map((r) => {
                  const len = (r.value / expense) * C;
                  const gap = rows.length > 1 ? Math.min(2.5, len * 0.5) : 0;
                  const el = (
                    <circle
                      key={r.id}
                      cx="100"
                      cy="100"
                      r={R}
                      fill="none"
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
                    <span className={`text-xs ${th.sub}`}>
                      {active.cat.icon} {active.cat.label}
                    </span>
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

            <ul className="mt-4 space-y-1">
              {rows.map((r) => (
                <li key={r.id}>
                  <button
                    {...interact(r.id)}
                    aria-pressed={selected === r.id}
                    className={`w-full rounded-2xl px-3 py-2.5 text-left transition active:scale-[0.99] ${
                      active?.id === r.id ? th.chip : ""
                    }`}
                  >
                    <div className="flex items-center gap-2 text-sm">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: r.color }} />
                      <span className="flex-1 truncate font-medium">{r.cat.label}</span>
                      <span className={`text-xs tabular-nums ${th.sub}`}>{pctFmt.format(r.pct)}%</span>
                      <span className="min-w-[96px] text-right font-medium tabular-nums">
                        {formatIDR(r.value)}
                      </span>
                    </div>
                    <div className={`mt-2 h-1.5 overflow-hidden rounded-full ${track}`}>
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{ width: `${r.pct}%`, backgroundColor: r.color }}
                      />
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

function AddSheet({
  open,
  editing,
  wallets,
  categories,
  dark,
  th,
  onClose,
  onSave,
  onDelete,
  onCreateCategory,
}: {
  open: boolean;
  editing: Tx | null;
  wallets: Wallet[];
  categories: Cat[];
  dark: boolean;
  th: Theme;
  onClose: () => void;
  onSave: (
    t: Omit<Tx, "id">,
    recurringOpt?: { enabled: boolean; dayOfMonth: number; autoLog: boolean }
  ) => void;
  onDelete: () => void;
  onCreateCategory: (label: string, icon: string, types: TxType[]) => Cat | null;
}) {
  const defaultWallet = wallets[0]?.id ?? "cash";
  const [type, setType] = useState<TxType>("expense");
  const [digits, setDigits] = useState("");
  const [category, setCategory] = useState("food");
  const [walletId, setWalletId] = useState(defaultWallet);
  const [note, setNote] = useState("");
  const [date, setDate] = useState(() => toISO(new Date()));
  const [confirmDel, setConfirmDel] = useState(false);

  const [makeRecurring, setMakeRecurring] = useState(false);
  const [recDay, setRecDay] = useState(() => Math.min(28, new Date().getDate()));
  const [recAuto, setRecAuto] = useState(true);

  const [quickCatOpen, setQuickCatOpen] = useState(false);
  const [quickCatName, setQuickCatName] = useState("");
  const [quickCatIcon, setQuickCatIcon] = useState("🎯");

  useEffect(() => {
    if (!open) return;
    setConfirmDel(false);
    setQuickCatOpen(false);
    setQuickCatName("");
    setMakeRecurring(false);
    if (editing) {
      setType(editing.type);
      setDigits(String(editing.amount));
      setCategory(editing.category);
      setWalletId(wallets.some((w) => w.id === editing.walletId) ? editing.walletId : defaultWallet);
      setNote(editing.note);
      setDate(editing.date);
    } else {
      const now = new Date();
      setType("expense");
      setDigits("");
      setCategory("food");
      setWalletId(defaultWallet);
      setNote("");
      setDate(toISO(now));
      setRecDay(Math.min(28, now.getDate()));
      setRecAuto(true);
    }
  }, [open, editing, wallets, defaultWallet]);

  const amount = Number(digits || 0);
  const cats = categories.filter((c) => c.types.includes(type));

  const switchType = (next: TxType) => {
    setType(next);
    const available = categories.filter((c) => c.types.includes(next));
    if (!available.some((c) => c.id === category)) {
      setCategory(next === "expense" ? "food" : "salary");
    }
  };

  const handleQuickCreateCat = () => {
    const created = onCreateCategory(quickCatName, quickCatIcon, [type]);
    if (created) {
      setCategory(created.id);
      setQuickCatName("");
      setQuickCatOpen(false);
    }
  };

  const canSave = amount > 0 && !!date && !!walletId;
  const save = () => {
    if (!canSave) return;
    onSave(
      { type, amount, category, walletId, note: note.trim(), date },
      !editing && makeRecurring ? { enabled: true, dayOfMonth: recDay, autoLog: recAuto } : undefined
    );
    onClose();
  };

  const field = `w-full rounded-2xl px-4 py-3 text-sm outline-none border focus:ring-2 focus:ring-teal-500/50 ${
    dark ? "bg-white/5 border-white/10" : "bg-black/[0.03] border-black/[0.06]"
  }`;

  return (
    <div className={`absolute inset-0 z-30 ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
      <div
        onClick={onClose}
        className={`absolute inset-0 bg-black/40 backdrop-blur-sm transition-opacity duration-300 ${
          open ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add transaction"
        className={`absolute inset-x-0 bottom-0 max-h-[92%] overflow-y-auto rounded-t-3xl border-t backdrop-blur-2xl px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] transition-transform duration-300 ease-out ${
          open ? "translate-y-0" : "translate-y-full"
        } ${dark ? "bg-neutral-900/90 border-white/10" : "bg-white/90 border-black/[0.06]"}`}
      >
        <div className={`mx-auto mb-3 h-1 w-10 rounded-full ${dark ? "bg-white/20" : "bg-black/15"}`} />
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">{editing ? "Edit transaction" : "New transaction"}</h2>
          <button aria-label="Close" onClick={onClose} className={`p-2 rounded-full active:scale-90 transition ${th.chip}`}>
            <Icon d={ICONS.close} className="w-4 h-4" />
          </button>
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

        {/* Wallet selector */}
        <div className="mt-4">
          <span className={`block text-xs mb-1.5 ${th.sub}`}>Wallet</span>
          <div className="-mx-5 px-5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
            {wallets.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => setWalletId(w.id)}
                className={`shrink-0 flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm transition active:scale-95 ${
                  walletId === w.id
                    ? "bg-teal-600 border-teal-600 text-white"
                    : dark
                    ? "border-white/10 bg-white/5"
                    : "border-black/[0.08] bg-black/[0.02]"
                }`}
              >
                <span>{w.icon}</span>
                {w.name}
              </button>
            ))}
          </div>
        </div>

        {/* Categories + quick add */}
        <div className="mt-4">
          <span className={`block text-xs mb-1.5 ${th.sub}`}>Category</span>
          <div className="-mx-5 px-5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
            {cats.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className={`shrink-0 flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm transition active:scale-95 ${
                  category === c.id
                    ? "bg-teal-600 border-teal-600 text-white"
                    : dark
                    ? "border-white/10 bg-white/5"
                    : "border-black/[0.08] bg-black/[0.02]"
                }`}
              >
                <span>{c.icon}</span>
                {c.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setQuickCatOpen((o) => !o)}
              className={`shrink-0 flex items-center gap-1 rounded-full border border-dashed px-3.5 py-2 text-sm transition active:scale-95 ${
                dark ? "border-white/20 text-neutral-300" : "border-black/20 text-neutral-700"
              }`}
            >
              <span>+</span>Custom
            </button>
          </div>

          {quickCatOpen && (
            <div
              className={`mt-2.5 rounded-2xl border p-3 flex gap-2 ${
                dark ? "border-white/10 bg-white/5" : "border-black/[0.08] bg-black/[0.02]"
              }`}
            >
              <select
                aria-label="New category icon"
                value={quickCatIcon}
                onChange={(e) => setQuickCatIcon(e.target.value)}
                className={`rounded-xl border px-2 py-1.5 text-sm outline-none ${
                  dark ? "border-white/10 bg-neutral-900" : "border-black/[0.08] bg-white"
                }`}
              >
                {EMOJI_CHOICES.map((em) => (
                  <option key={em} value={em}>
                    {em}
                  </option>
                ))}
              </select>
              <input
                value={quickCatName}
                maxLength={24}
                onChange={(e) => setQuickCatName(e.target.value)}
                placeholder={`New ${type} category`}
                className={`w-full rounded-xl border px-3 py-1.5 text-sm outline-none ${
                  dark ? "border-white/10 bg-white/5" : "border-black/[0.08] bg-white"
                }`}
              />
              <button
                type="button"
                onClick={handleQuickCreateCat}
                disabled={!quickCatName.trim()}
                className="shrink-0 rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white transition active:scale-95 disabled:opacity-40"
              >
                Save
              </button>
            </div>
          )}
        </div>

        {/* Note + date */}
        <div className="mt-4 space-y-3">
          <input
            value={note}
            maxLength={60}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (e.g. Kos, Internet, Gaji)"
            className={field}
          />
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={`${field} tabular-nums ${dark ? "[color-scheme:dark]" : ""}`}
          />
        </div>

        {/* Recurring option when creating new */}
        {!editing && (
          <div
            className={`mt-4 rounded-2xl border p-3.5 space-y-2.5 ${
              dark ? "border-white/10 bg-white/5" : "border-black/[0.06] bg-black/[0.02]"
            }`}
          >
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="flex items-center gap-2 text-sm font-medium">
                <Icon d={ICONS.repeat} className="w-4 h-4 text-teal-400" />
                Jadikan transaksi rutin bulanan
              </span>
              <input
                type="checkbox"
                checked={makeRecurring}
                onChange={(e) => setMakeRecurring(e.target.checked)}
                className="accent-teal-600 h-4 w-4 rounded"
              />
            </label>

            {makeRecurring && (
              <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                <select
                  aria-label="Tanggal rutin"
                  value={recDay}
                  onChange={(e) => setRecDay(Number(e.target.value))}
                  className={`rounded-xl border px-2.5 py-1.5 outline-none ${
                    dark ? "border-white/10 bg-neutral-900" : "border-black/[0.08] bg-white"
                  }`}
                >
                  {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      Setiap tanggal {d}
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recAuto}
                    onChange={(e) => setRecAuto(e.target.checked)}
                    className="accent-teal-600 h-3.5 w-3.5 rounded"
                  />
                  <span>Otomatis dicatat tiap bulan</span>
                </label>
              </div>
            )}
          </div>
        )}

        <button
          onClick={save}
          disabled={!canSave}
          className="mt-5 w-full rounded-2xl bg-teal-600 py-3.5 text-sm font-semibold text-white transition active:scale-95 disabled:opacity-40 disabled:active:scale-100"
        >
          {editing ? "Save changes" : `Save ${type}`}
        </button>

        {editing &&
          (confirmDel ? (
            <div
              className={`mt-3 rounded-2xl border p-3 ${
                dark ? "border-red-400/30 bg-red-500/10" : "border-red-200 bg-red-50"
              }`}
            >
              <p className="text-sm font-medium">Delete this transaction?</p>
              <p className={`text-xs ${th.sub}`}>This can't be undone.</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  onClick={() => setConfirmDel(false)}
                  className={`rounded-xl py-2.5 text-sm font-medium transition active:scale-95 ${th.chip}`}
                >
                  Cancel
                </button>
                <button
                  onClick={onDelete}
                  className="rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white transition active:scale-95"
                >
                  Delete
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setConfirmDel(true)}
              className={`mt-2 w-full rounded-2xl py-3 text-sm font-medium transition active:scale-95 ${
                dark ? "text-red-400" : "text-red-600"
              }`}
            >
              Delete transaction
            </button>
          ))}
      </div>
    </div>
  );
}
