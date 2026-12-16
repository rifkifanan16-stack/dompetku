import { useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent } from "react";

/* ───────── Types ───────── */
type TxType = "expense" | "income";
type Tab = "overview" | "transactions" | "analytics" | "recurring";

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
  glassStrong: string;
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
const GOAL_KEY = "finance-tracker:savings-goal-pct:v1";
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

const QUICK_PRESETS = [
  { id: "makan", icon: "🍜", label: "Makan", amount: 25000, category: "food" },
  { id: "kopi", icon: "☕", label: "Kopi", amount: 20000, category: "food" },
  { id: "bensin", icon: "🛵", label: "Bensin", amount: 30000, category: "transport" },
  { id: "jajan", icon: "🛍️", label: "Jajan", amount: 50000, category: "shopping" },
];

const QUICK_AMOUNTS = [10000, 25000, 50000, 100000, 500000];

const EMOJI_CHOICES = [
  "🍜", "🛵", "💡", "🛍️", "🎬", "💼", "💻", "✨",
  "💵", "🏦", "📲", "💳", "☕", "🩺", "🎓", "🎁",
  "🏠", "🏋️", "🐾", "✈️",
];

const WALLET_GRADIENTS = [
  "from-emerald-500/15 via-teal-500/5 to-transparent border-emerald-400/20",
  "from-sky-500/15 via-indigo-500/5 to-transparent border-sky-400/20",
  "from-violet-500/15 via-fuchsia-500/5 to-transparent border-violet-400/20",
  "from-amber-500/15 via-orange-500/5 to-transparent border-amber-400/20",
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

function loadGoalPct(): number {
  try {
    const raw = localStorage.getItem(GOAL_KEY);
    const n = Number(raw);
    if (n >= 5 && n <= 80) return n;
  } catch {
    /* ignore */
  }
  return 25;
}

/* ───────── Icons ───────── */
const Icon = ({ d, className = "w-5 h-5" }: { d: string; className?: string }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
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
  arrowUpRight: "M7 17L17 7M7 7h10v10",
  arrowDownLeft: "M17 7L7 17M17 17H7V7",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  eyeOff: "M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24M1 1l22 22",
  zap: "M13 2L3 14h9l-1 8 10-12h-9l1-8z",
  wifi: "M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01",
};

/* ───────── App ───────── */
export default function App() {
  const [wallets, setWallets] = useState<Wallet[]>(loadWallets);
  const [customCats, setCustomCats] = useState<Cat[]>(loadCustomCats);
  const [recurring, setRecurring] = useState<RecurringRule[]>(() => loadRecurring(wallets));
  const [txs, setTxs] = useState<Tx[]>(() => loadTxs(wallets));
  const [dark, setDark] = useState<boolean>(loadDark);
  const [hideBalance, setHideBalance] = useState<boolean>(false);
  const [goalPct, setGoalPct] = useState<number>(loadGoalPct);
  const [tab, setTab] = useState<Tab>("overview");
  const [month, setMonth] = useState<Date>(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [sheet, setSheet] = useState<{ open: boolean; editing: Tx | null }>({ open: false, editing: null });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [txWalletFilter, setTxWalletFilter] = useState<string>("all");
  const [toast, setToast] = useState<{ id: string; text: string; undoTxId?: string } | null>(null);

  const allCategories = useMemo(() => getAllCategories(customCats), [customCats]);

  const showToast = (text: string, undoTxId?: string) => {
    const id = uid();
    setToast({ id, text, undoTxId });
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    try {
      localStorage.setItem(GOAL_KEY, String(goalPct));
    } catch {
      /* ignore */
    }
  }, [goalPct]);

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
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#070b0d" : "#eef2f1");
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

    // 7-day rolling expense sparkline
    const today = new Date();
    const last7: { date: string; total: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const iso = toISO(d);
      const total = txs
        .filter((t) => t.type === "expense" && t.date === iso)
        .reduce((sum, t) => sum + t.amount, 0);
      last7.push({ date: iso, total });
    }

    // Daily safe-to-spend budget for selected month
    const isCurrentMonth = monthKey(today) === key;
    const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const remainingDays = isCurrentMonth ? Math.max(1, daysInMonth - today.getDate() + 1) : daysInMonth;
    const netSurplus = income - expense;
    const dailySafe = netSurplus > 0 ? Math.floor(netSurplus / remainingDays) : 0;

    return { income, expense, balance, walletBalances, last7, dailySafe, remainingDays, isCurrentMonth };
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
    const newId = uid();
    const newTx: Tx = {
      id: newId,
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
    showToast(`${newTx.note} (${formatIDR(newTx.amount)}) dicatat`, newId);
  };

  const triggerQuickPreset = (preset: (typeof QUICK_PRESETS)[number]) => {
    const newId = uid();
    const defaultW = wallets.find((w) => w.id === "ewallet")?.id ?? wallets[0]?.id ?? "cash";
    const newTx: Tx = {
      id: newId,
      type: "expense",
      amount: preset.amount,
      category: preset.category,
      walletId: defaultW,
      note: preset.label,
      date: toISO(new Date()),
    };
    setTxs((prev) => [newTx, ...prev]);
    showToast(`${preset.icon} ${preset.label} · ${formatIDR(preset.amount)}`, newId);
  };

  const undoTransaction = (txId: string) => {
    setTxs((prev) => prev.filter((t) => t.id !== txId));
    setToast(null);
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
    if (editId) {
      setTxs((p) => p.map((x) => (x.id === editId ? { ...x, ...payload } : x)));
      showToast("Perubahan disimpan");
    } else {
      const newId = uid();
      setTxs((p) => [{ ...payload, id: newId }, ...p]);
      showToast(`${t.type === "income" ? "Pemasukan" : "Pengeluaran"} ${formatIDR(t.amount)} dicatat`, newId);
    }
  };

  const deleteTx = () => {
    const editId = sheet.editing?.id;
    if (editId) {
      setTxs((p) => p.filter((x) => x.id !== editId));
      showToast("Transaksi dihapus");
    }
    closeSheet();
  };

  const openWalletTransactions = (walletId: string) => {
    setTxWalletFilter(walletId);
    setTab("transactions");
  };

  const th: Theme = dark
    ? {
        glass:
          "bg-white/[0.045] border-white/[0.09] shadow-[0_4px_20px_-6px_rgba(0,0,0,0.45)]",
        glassStrong:
          "bg-neutral-900/85 border-white/[0.12] shadow-[0_8px_28px_-6px_rgba(0,0,0,0.65)]",
        sub: "text-neutral-400",
        chip: "bg-white/[0.07] border border-white/[0.06]",
        hover: "active:bg-white/10",
      }
    : {
        glass:
          "bg-white/80 border-white/90 shadow-[0_4px_18px_-6px_rgba(15,23,42,0.06)]",
        glassStrong:
          "bg-white/90 border-white shadow-[0_8px_26px_-6px_rgba(15,23,42,0.1)]",
        sub: "text-slate-500",
        chip: "bg-slate-900/[0.05] border border-slate-900/[0.04]",
        hover: "active:bg-black/5",
      };

  const leftNav: { id: Tab; label: string; icon: string }[] = [
    { id: "overview", label: "Home", icon: ICONS.home },
    { id: "transactions", label: "Activity", icon: ICONS.list },
  ];

  const rightNav: { id: Tab; label: string; icon: string }[] = [
    { id: "analytics", label: "Stats", icon: ICONS.chart },
    { id: "recurring", label: "Rutin", icon: ICONS.repeat },
  ];

  const NavBtn = ({ n }: { n: { id: Tab; label: string; icon: string } }) => {
    const active = tab === n.id;
    return (
      <button
        onClick={() => setTab(n.id)}
        aria-current={active ? "page" : undefined}
        className={`relative flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 text-[10.5px] font-semibold transition-all duration-200 active:scale-95 ${
          active ? (dark ? "text-teal-300" : "text-teal-700") : th.sub
        }`}
      >
        {active && (
          <span
            className={`absolute inset-x-1.5 inset-y-0.5 rounded-2xl -z-10 transition-all ${
              dark ? "bg-teal-400/15" : "bg-teal-600/10"
            }`}
          />
        )}
        <Icon d={n.icon} className="w-[18px] h-[18px]" />
        <span className="truncate">{n.label}</span>
      </button>
    );
  };

  const curMonthStr = monthKey(new Date());
  const activeRecurringCount = recurring.filter((r) => r.active).length;
  const savingsRate =
    stats.income > 0 ? Math.max(0, Math.round(((stats.income - stats.expense) / stats.income) * 100)) : 0;

  // Sparkline geometry
  const maxSpark = Math.max(...stats.last7.map((d) => d.total), 1);
  const sparkPoints = stats.last7
    .map((d, i) => {
      const x = (i / 6) * 100;
      const y = 30 - (d.total / maxSpark) * 24;
      return `${x},${y}`;
    })
    .join(" ");
  const sparkArea = `0,34 ${sparkPoints} 100,34`;
  const last7Total = stats.last7.reduce((s, d) => s + d.total, 0);

  // Circular Goal Progress
  const goalRatio = Math.min(1, savingsRate / goalPct);
  const goalReached = stats.income > 0 && savingsRate >= goalPct;
  const ringR = 22;
  const ringC = 2 * Math.PI * ringR;
  const ringOffset = ringC * (1 - goalRatio);

  const maskVal = (val: string) => (hideBalance ? "Rp •••••••" : val);

  return (
    <div
      className={`min-h-[100dvh] w-full flex justify-center relative overflow-hidden ${
        dark
          ? "bg-[#050709] text-neutral-100"
          : "bg-gradient-to-br from-slate-200 via-teal-50/70 to-stone-200 text-slate-900"
      }`}
    >
      {/* Desktop Ambient Glow */}
      <div
        aria-hidden
        className={`pointer-events-none fixed inset-0 overflow-hidden ${dark ? "opacity-55" : "opacity-75"}`}
      >
        <div className="absolute -top-32 left-1/2 -translate-x-[380px] h-[420px] w-[420px] rounded-full bg-teal-500/20 blur-[120px]" />
        <div className="absolute bottom-0 left-1/2 translate-x-[120px] h-[380px] w-[380px] rounded-full bg-emerald-500/15 blur-[120px]" />
      </div>

      {/* App Shell */}
      <div
        className={`relative w-full max-w-[460px] h-[100dvh] overflow-hidden flex flex-col sm:my-3 sm:h-[calc(100dvh-1.5rem)] sm:rounded-[36px] sm:border backdrop-blur-2xl ${
          dark
            ? "bg-[#090d10]/90 sm:border-white/[0.11] sm:shadow-[0_24px_80px_rgba(0,0,0,0.85)]"
            : "bg-[#f4f7f6]/90 sm:border-white sm:shadow-[0_24px_70px_rgba(15,23,42,0.14)]"
        }`}
      >
        {/* Ambient Inner Mesh */}
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <div
            className={`absolute -top-24 -right-16 h-64 w-64 rounded-full blur-3xl ${
              dark ? "bg-teal-500/[0.11]" : "bg-teal-400/[0.16]"
            }`}
          />
          <div
            className={`absolute top-64 -left-24 h-64 w-64 rounded-full blur-3xl ${
              dark ? "bg-emerald-500/[0.07]" : "bg-emerald-300/[0.16]"
            }`}
          />
        </div>

        {/* Clean Top Header */}
        <header className="relative z-10 flex items-center justify-between gap-2 px-4 pb-2 pt-[calc(env(safe-area-inset-top)+0.8rem)]">
          <div className="flex items-center gap-2 shrink-0">
            <div className="h-8 w-8 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 flex items-center justify-center text-white font-bold text-sm shadow-sm shadow-teal-600/25">
              D
            </div>
            <span className="text-[15px] font-bold tracking-tight">Dompetku</span>
          </div>

          <div className={`flex items-center rounded-full border backdrop-blur-xl px-1 py-0.5 ${th.glass}`}>
            <button
              aria-label="Previous month"
              onClick={() => shiftMonth(-1)}
              className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10 active:scale-90 transition"
            >
              <Icon d={ICONS.left} className="w-3.5 h-3.5" />
            </button>
            <span className="min-w-[92px] text-center text-[11.5px] font-semibold capitalize tracking-tight">
              {formatMonth(month)}
            </span>
            <button
              aria-label="Next month"
              onClick={() => shiftMonth(1)}
              className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10 active:scale-90 transition"
            >
              <Icon d={ICONS.right} className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className={`flex shrink-0 items-center rounded-full border backdrop-blur-xl p-0.5 ${th.glass}`}>
            <button
              aria-label="Toggle theme"
              onClick={() => setDark((d) => !d)}
              className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10 active:scale-90 transition"
            >
              <Icon d={dark ? ICONS.sun : ICONS.moon} className="w-3.5 h-3.5" />
            </button>
            <button
              aria-label="Settings"
              onClick={() => setSettingsOpen(true)}
              className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10 active:scale-90 transition"
            >
              <Icon d={ICONS.sliders} className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* Content */}
        <main className="relative z-10 flex-1 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+6.2rem)] [scrollbar-width:none]">
          {tab === "overview" && (
            <div className="space-y-3.5 pt-1">
              {/* Hero Balance Card */}
              <section className="relative overflow-hidden rounded-[26px] p-5 text-white bg-gradient-to-br from-[#0d6e66] via-[#0a4c4b] to-[#062b2d] shadow-[0_14px_32px_-12px_rgba(13,110,102,0.5)] border border-white/15">
                <div
                  aria-hidden
                  className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-emerald-300/20 blur-2xl"
                />
                <div className="relative flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Icon d={ICONS.wifi} className="w-4 h-4 rotate-90 text-teal-100/70" />
                    <span className="text-[11px] font-semibold uppercase tracking-widest text-teal-100/80">
                      Net Balance
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {stats.income > 0 && (
                      <span className="rounded-full bg-white/15 backdrop-blur-md px-2.5 py-0.5 text-[11px] font-semibold text-emerald-200 border border-white/15">
                        Hemat {savingsRate}%
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setHideBalance((h) => !h)}
                      aria-label={hideBalance ? "Tampilkan saldo" : "Sembunyikan saldo"}
                      className="rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md p-1.5 text-white/90 border border-white/15 transition active:scale-90"
                    >
                      <Icon d={hideBalance ? ICONS.eyeOff : ICONS.eye} className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <p className="relative mt-3 text-[31px] leading-none font-bold tabular-nums tracking-tight text-white">
                  {maskVal(formatIDR(stats.balance))}
                </p>

                <div className="relative mt-4 grid grid-cols-2 gap-2.5">
                  <div className="rounded-2xl bg-white/[0.11] backdrop-blur-md p-3 border border-white/10">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-teal-100/85">
                      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-400/25 text-emerald-200">
                        <Icon d={ICONS.arrowDownLeft} className="w-2.5 h-2.5" />
                      </span>
                      Pemasukan
                    </div>
                    <p className="mt-1 text-sm font-bold tabular-nums text-white">
                      {maskVal(formatIDR(stats.income))}
                    </p>
                  </div>

                  <div className="rounded-2xl bg-white/[0.11] backdrop-blur-md p-3 border border-white/10">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-teal-100/85">
                      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-rose-400/25 text-rose-200">
                        <Icon d={ICONS.arrowUpRight} className="w-2.5 h-2.5" />
                      </span>
                      Pengeluaran
                    </div>
                    <p className="mt-1 text-sm font-bold tabular-nums text-white">
                      {maskVal(formatIDR(stats.expense))}
                    </p>
                  </div>
                </div>
              </section>

              {/* Daily Safe-to-Spend & 7-Day Trend Sparkline */}
              <section className="grid grid-cols-2 gap-2.5">
                <div className={`rounded-2xl border backdrop-blur-xl p-3.5 flex flex-col justify-between ${th.glass}`}>
                  <div className="flex items-center justify-between">
                    <span className={`text-[11px] font-semibold ${th.sub}`}>Batas Aman / Hari</span>
                    <span className="rounded-full bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold text-teal-500">
                      {stats.remainingDays} hr
                    </span>
                  </div>
                  <p className="mt-2 text-base font-bold tabular-nums tracking-tight">
                    {maskVal(formatIDR(stats.dailySafe))}
                  </p>
                  <p className={`mt-1 text-[10px] ${th.sub}`}>
                    {stats.dailySafe > 0 ? "Agar tetap surplus bulan ini" : "Surplus bulan ini Rp 0"}
                  </p>
                </div>

                <div className={`rounded-2xl border backdrop-blur-xl p-3.5 flex flex-col justify-between ${th.glass}`}>
                  <div className="flex items-center justify-between">
                    <span className={`text-[11px] font-semibold ${th.sub}`}>Tren 7 Hari</span>
                    <span className={`text-[10px] font-semibold tabular-nums ${th.sub}`}>
                      {hideBalance ? "••••" : formatIDR(last7Total)}
                    </span>
                  </div>
                  <div className="mt-1.5 h-8 w-full">
                    <svg viewBox="0 0 100 34" preserveAspectRatio="none" className="h-full w-full overflow-visible">
                      <defs>
                        <linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.32" />
                          <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.0" />
                        </linearGradient>
                      </defs>
                      <polygon points={sparkArea} fill="url(#sparkFill)" />
                      <polyline
                        fill="none"
                        stroke="#14b8a6"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={sparkPoints}
                      />
                    </svg>
                  </div>
                  <p className={`mt-0.5 text-[10px] ${th.sub}`}>Pengeluaran harian</p>
                </div>
              </section>

              {/* Quick Tap Presets */}
              <section>
                <div className="flex items-center justify-between px-1 pb-2">
                  <div className="flex items-center gap-1.5">
                    <Icon d={ICONS.zap} className="w-3.5 h-3.5 text-amber-400" />
                    <h2 className="text-[13px] font-bold tracking-tight">Catat Cepat (1-Tap)</h2>
                  </div>
                  <span className={`text-[10px] font-medium ${th.sub}`}>Langsung tercatat</span>
                </div>
                <div className="-mx-4 px-4 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
                  {QUICK_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => triggerQuickPreset(p)}
                      className={`shrink-0 flex items-center gap-2 rounded-2xl border backdrop-blur-xl px-3 py-2 text-left transition-all duration-200 hover:-translate-y-0.5 active:scale-95 ${th.glass}`}
                    >
                      <span className="text-base">{p.icon}</span>
                      <div>
                        <p className="text-xs font-bold leading-tight">{p.label}</p>
                        <p className={`text-[10px] font-semibold tabular-nums ${th.sub}`}>
                          {idr.format(p.amount / 1000)}rb
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>

              {/* Wallets summary */}
              <section>
                <div className="flex items-center justify-between px-1 pb-2">
                  <h2 className="text-[13.5px] font-bold tracking-tight">Dompet & Akun</h2>
                  <button
                    onClick={() => setSettingsOpen(true)}
                    className="text-xs font-semibold text-teal-600 dark:text-teal-400 active:scale-95 transition"
                  >
                    + Kelola
                  </button>
                </div>
                <div className="-mx-4 px-4 flex gap-2.5 overflow-x-auto pb-1 [scrollbar-width:none]">
                  {wallets.map((w, idx) => {
                    const bal = stats.walletBalances.get(w.id) ?? 0;
                    const grad = WALLET_GRADIENTS[idx % WALLET_GRADIENTS.length];
                    return (
                      <button
                        key={w.id}
                        onClick={() => openWalletTransactions(w.id)}
                        className={`shrink-0 min-w-[144px] rounded-2xl border backdrop-blur-xl bg-gradient-to-br ${grad} ${
                          dark ? "bg-white/[0.04]" : "bg-white/80"
                        } px-3.5 py-3 text-left transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.97]`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-white/60 dark:bg-white/10 text-base">
                            {w.icon}
                          </span>
                          <span className={`h-1.5 w-1.5 rounded-full ${bal >= 0 ? "bg-emerald-400" : "bg-rose-400"}`} />
                        </div>
                        <p className={`mt-2.5 text-xs font-medium truncate ${th.sub}`}>{w.name}</p>
                        <p
                          className={`mt-0.5 text-[14px] font-bold tabular-nums ${
                            bal < 0 ? (dark ? "text-rose-400" : "text-rose-600") : ""
                          }`}
                        >
                          {maskVal(formatIDR(bal))}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Savings Target Widget */}
              <section className={`rounded-2xl border backdrop-blur-xl p-3.5 flex items-center gap-3.5 ${th.glass}`}>
                <div className="relative h-14 w-14 shrink-0 flex items-center justify-center">
                  <svg viewBox="0 0 56 56" className="h-full w-full -rotate-90">
                    <circle
                      cx="28"
                      cy="28"
                      r={ringR}
                      fill="none"
                      strokeWidth="5"
                      stroke={dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.07)"}
                    />
                    <circle
                      cx="28"
                      cy="28"
                      r={ringR}
                      fill="none"
                      strokeWidth="5"
                      strokeLinecap="round"
                      stroke={goalReached ? "#10b981" : "#14b8a6"}
                      strokeDasharray={ringC}
                      strokeDashoffset={ringOffset}
                      className="transition-all duration-500"
                    />
                  </svg>
                  <span className="absolute text-[11px] font-bold tabular-nums">{savingsRate}%</span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-xs font-bold">Target Tabungan Bulan Ini</h3>
                    {goalReached && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-500">
                        Tercapai!
                      </span>
                    )}
                  </div>
                  <p className={`mt-0.5 text-[11px] ${th.sub}`}>
                    {stats.income > 0
                      ? `Tersisih ${maskVal(formatIDR(Math.max(0, stats.income - stats.expense)))} dari target ${goalPct}%`
                      : "Catat pemasukan untuk melacak rasio tabungan"}
                  </p>
                </div>

                <select
                  aria-label="Target tabungan"
                  value={goalPct}
                  onChange={(e) => setGoalPct(Number(e.target.value))}
                  className={`shrink-0 rounded-xl px-2 py-1.5 text-[11px] font-bold outline-none ${
                    dark ? "bg-white/10 text-teal-300" : "bg-teal-600/10 text-teal-800"
                  }`}
                >
                  {[15, 20, 25, 30, 40].map((p) => (
                    <option key={p} value={p} className={dark ? "bg-neutral-900" : "bg-white"}>
                      Target {p}%
                    </option>
                  ))}
                </select>
              </section>

              {/* Recent transactions */}
              <section>
                <div className="flex items-center justify-between px-1 pb-2">
                  <h2 className="text-[13.5px] font-bold tracking-tight">Aktivitas Terbaru</h2>
                  <button
                    onClick={() => {
                      setTxWalletFilter("all");
                      setTab("transactions");
                    }}
                    className="text-xs font-semibold text-teal-600 dark:text-teal-400 active:scale-95 transition"
                  >
                    Lihat semua
                  </button>
                </div>
                {recent.length === 0 ? (
                  <div className={`rounded-2xl border p-6 text-center text-sm backdrop-blur-xl ${th.glass} ${th.sub}`}>
                    Belum ada transaksi. Ketuk tombol + di bawah untuk mulai.
                  </div>
                ) : (
                  <ul
                    className={`rounded-2xl border backdrop-blur-xl divide-y overflow-hidden ${th.glass} ${
                      dark ? "divide-white/[0.07]" : "divide-slate-900/[0.05]"
                    }`}
                  >
                    {recent.map((t) => (
                      <TxRow
                        key={t.id}
                        t={t}
                        cat={findCategory(t.category, customCats)}
                        wallet={findWallet(t.walletId, wallets)}
                        dark={dark}
                        hideBalance={hideBalance}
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
              hideBalance={hideBalance}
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

          {tab === "recurring" && (
            <RecurringView
              recurring={recurring}
              wallets={wallets}
              allCategories={allCategories}
              customCats={customCats}
              curMonthStr={curMonthStr}
              hideBalance={hideBalance}
              dark={dark}
              th={th}
              onAddRecurring={addRecurringRule}
              onToggleRecurring={toggleRecurringActive}
              onDeleteRecurring={deleteRecurringRule}
              onTriggerRecurring={triggerRecurringNow}
            />
          )}
        </main>

        {/* Floating Glass Toast with Undo */}
        {toast && (
          <div className="absolute inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] z-30 flex justify-center pointer-events-none">
            <div
              className={`pointer-events-auto flex items-center gap-3 rounded-full border backdrop-blur-2xl px-4 py-2 text-xs font-semibold shadow-lg ${
                dark
                  ? "bg-neutral-900/90 border-teal-400/30 text-white"
                  : "bg-slate-900/90 border-white/20 text-white"
              }`}
            >
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="truncate max-w-[230px]">{toast.text}</span>
              {toast.undoTxId && (
                <button
                  onClick={() => undoTransaction(toast.undoTxId!)}
                  className="rounded-full bg-white/15 hover:bg-white/25 px-2.5 py-0.5 text-[11px] font-bold text-teal-300 transition active:scale-90"
                >
                  Undo
                </button>
              )}
            </div>
          </div>
        )}

        {/* Symmetrical 2 + (+) + 2 Bottom Taskbar */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-3.5 pb-[calc(env(safe-area-inset-bottom)+0.65rem)] pt-2">
          <nav
            aria-label="Bottom navigation"
            className={`pointer-events-auto mx-auto flex items-center justify-between gap-1 rounded-[24px] border backdrop-blur-2xl px-1.5 py-1 ${th.glassStrong}`}
          >
            <div className="flex flex-1 items-center">
              <NavBtn n={leftNav[0]} />
              <NavBtn n={leftNav[1]} />
            </div>

            <button
              aria-label="Add transaction"
              onClick={openAdd}
              className="mx-1 h-10 w-10 shrink-0 rounded-full flex items-center justify-center bg-gradient-to-br from-teal-500 to-emerald-600 text-white shadow-md shadow-teal-600/30 active:scale-90 hover:brightness-105 transition-all duration-200"
            >
              <Icon d={ICONS.plus} className="w-5 h-5" />
            </button>

            <div className="flex flex-1 items-center">
              <NavBtn n={rightNav[0]} />
              <div className="relative flex-1 min-w-0 flex">
                <NavBtn n={rightNav[1]} />
                {activeRecurringCount > 0 && (
                  <span className="pointer-events-none absolute right-2.5 top-1 h-1.5 w-1.5 rounded-full bg-teal-400" />
                )}
              </div>
            </div>
          </nav>
        </div>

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

/* ───────── Recurring Dedicated View ───────── */
function RecurringView({
  recurring,
  wallets,
  allCategories,
  customCats,
  curMonthStr,
  hideBalance,
  dark,
  th,
  onAddRecurring,
  onToggleRecurring,
  onDeleteRecurring,
  onTriggerRecurring,
}: {
  recurring: RecurringRule[];
  wallets: Wallet[];
  allCategories: Cat[];
  customCats: Cat[];
  curMonthStr: string;
  hideBalance: boolean;
  dark: boolean;
  th: Theme;
  onAddRecurring: (rule: Omit<RecurringRule, "id">) => void;
  onToggleRecurring: (id: string) => void;
  onDeleteRecurring: (id: string) => void;
  onTriggerRecurring: (rule: RecurringRule) => void;
}) {
  const [recType, setRecType] = useState<TxType>("expense");
  const [recNote, setRecNote] = useState("");
  const [recDigits, setRecDigits] = useState("");
  const [recCat, setRecCat] = useState("bills");
  const [recWallet, setRecWallet] = useState(wallets[0]?.id ?? "cash");
  const [recDay, setRecDay] = useState(1);
  const [recAuto, setRecAuto] = useState(true);

  useEffect(() => {
    if (!wallets.some((w) => w.id === recWallet)) {
      setRecWallet(wallets[0]?.id ?? "cash");
    }
  }, [wallets, recWallet]);

  const filteredCats = allCategories.filter((c) => c.types.includes(recType));

  const handleCreate = () => {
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
  };

  const inputCls = `w-full rounded-xl border px-3 py-2 text-sm outline-none ${
    dark ? "border-white/10 bg-white/5" : "border-slate-900/[0.08] bg-white/80"
  }`;
  const selectCls = `rounded-xl border px-2.5 py-2 text-xs font-semibold outline-none ${
    dark ? "border-white/10 bg-neutral-900" : "border-slate-900/[0.08] bg-white"
  }`;

  return (
    <div className="space-y-3.5 pt-1">
      <section className={`rounded-2xl border backdrop-blur-xl p-4 space-y-3 ${th.glass}`}>
        <div>
          <h2 className="text-sm font-bold">Jadwal Transaksi Rutin</h2>
          <p className={`text-xs ${th.sub}`}>Catat tagihan, langganan, atau gaji secara otomatis atau 1-klik.</p>
        </div>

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
            {filteredCats.map((c) => (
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

        <div className="grid grid-cols-2 gap-2">
          <input
            value={recNote}
            maxLength={40}
            onChange={(e) => setRecNote(e.target.value)}
            placeholder="Nama (mis. Internet, Kos)"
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

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={recAuto}
              onChange={(e) => setRecAuto(e.target.checked)}
              className="accent-teal-600 h-4 w-4 rounded"
            />
            <span>Otomatis tiap jatuh tempo</span>
          </label>
          <button
            onClick={handleCreate}
            disabled={Number(recDigits || 0) <= 0}
            className="rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 px-4 py-2 text-xs font-semibold text-white transition active:scale-95 disabled:opacity-40"
          >
            + Tambah
          </button>
        </div>
      </section>

      {recurring.length === 0 ? (
        <div className={`rounded-2xl border backdrop-blur-xl p-8 text-center ${th.glass}`}>
          <div className="text-3xl">🔁</div>
          <p className="mt-2 text-sm font-bold">Belum ada jadwal rutin</p>
          <p className={`mt-1 text-xs ${th.sub}`}>
            Tambahkan jadwal di atas atau centang opsi rutin saat membuat transaksi baru.
          </p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {recurring.map((r) => {
            const cat = findCategory(r.category, customCats);
            const wal = findWallet(r.walletId, wallets);
            const loggedThisMonth = r.lastAppliedMonth === curMonthStr;
            return (
              <li
                key={r.id}
                className={`rounded-2xl border backdrop-blur-xl p-3.5 ${th.glass} ${!r.active ? "opacity-55" : ""}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`h-10 w-10 shrink-0 rounded-xl flex items-center justify-center text-lg ${th.chip}`}>
                      {cat.icon}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{r.note || cat.label}</p>
                      <p className={`text-[11px] ${th.sub}`}>
                        {wal.icon} {wal.name} · Tgl {r.dayOfMonth} · {r.autoLog ? "Auto" : "Manual"}
                      </p>
                    </div>
                  </div>
                  <p
                    className={`shrink-0 text-sm font-bold tabular-nums ${
                      r.type === "income" ? (dark ? "text-emerald-400" : "text-emerald-600") : ""
                    }`}
                  >
                    {r.type === "income" ? "+" : "-"}
                    {hideBalance ? "••••••" : formatIDR(r.amount)}
                  </p>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2">
                  <button
                    onClick={() => onTriggerRecurring(r)}
                    className={`flex-1 rounded-xl py-2 text-xs font-semibold transition active:scale-95 ${
                      loggedThisMonth
                        ? dark
                          ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/20"
                          : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : "bg-gradient-to-r from-teal-600 to-emerald-600 text-white"
                    }`}
                  >
                    {loggedThisMonth ? "✓ Tercatat · Catat lagi" : "+ Catat sekarang"}
                  </button>
                  <button
                    onClick={() => onToggleRecurring(r.id)}
                    className={`rounded-xl px-3 py-2 text-xs font-semibold transition active:scale-95 ${th.chip}`}
                  >
                    {r.active ? "Aktif" : "Jeda"}
                  </button>
                  <button
                    onClick={() => onDeleteRecurring(r.id)}
                    aria-label="Hapus jadwal rutin"
                    className="rounded-xl px-2.5 py-2 text-xs font-semibold text-rose-500 transition active:scale-95"
                  >
                    Hapus
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ───────── Components ───────── */
function TxRow({
  t,
  cat,
  wallet,
  dark,
  hideBalance,
  sub,
  chip,
  onClick,
}: {
  t: Tx;
  cat: Cat;
  wallet: Wallet;
  dark: boolean;
  hideBalance?: boolean;
  sub: string;
  chip: string;
  onClick: () => void;
}) {
  const income = t.type === "income";
  return (
    <li>
      <button
        onClick={onClick}
        className="w-full flex items-center gap-3 px-3.5 py-3 text-left transition hover:bg-black/[0.02] dark:hover:bg-white/[0.03] active:scale-[0.99]"
      >
        <span className={`h-10 w-10 shrink-0 rounded-2xl flex items-center justify-center text-lg ${chip}`}>
          {cat.icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-sm font-semibold">{t.note || cat.label}</p>
            {t.recurringId && (
              <span className="shrink-0 rounded-md bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-teal-600 dark:text-teal-300">
                Rutin
              </span>
            )}
          </div>
          <p className={`truncate text-xs ${sub}`}>
            {cat.label} · {wallet.icon} {wallet.name} · {formatDate(t.date)}
          </p>
        </div>
        <p
          className={`text-sm font-bold tabular-nums ${
            income ? (dark ? "text-emerald-400" : "text-emerald-600") : ""
          }`}
        >
          {hideBalance ? "••••••" : `${income ? "+" : "-"}${formatIDR(t.amount)}`}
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
        dark ? "border-white/10 bg-white/[0.04]" : "border-slate-900/[0.06] bg-white/60"
      }`}
    >
      <span className="text-lg">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className={`block text-sm font-semibold ${danger ? (dark ? "text-rose-400" : "text-rose-600") : ""}`}>
          {title}
        </span>
        <span className={`block text-xs ${th.sub}`}>{sub}</span>
      </span>
    </button>
  );

  const heading = `px-1 pb-2 pt-5 text-xs font-bold uppercase tracking-wider ${th.sub}`;
  const inputCls = `w-full rounded-xl border px-3 py-2 text-sm outline-none ${
    dark ? "border-white/10 bg-white/5" : "border-slate-900/[0.08] bg-white/80"
  }`;
  const selectCls = `rounded-xl border px-2.5 py-2 text-xs font-semibold outline-none ${
    dark ? "border-white/10 bg-neutral-900" : "border-slate-900/[0.08] bg-white"
  }`;

  const recFilteredCats = allCategories.filter((c) => c.types.includes(recType));

  return (
    <div className={`absolute inset-0 z-40 ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
      <div
        onClick={onClose}
        className={`absolute inset-0 bg-black/45 backdrop-blur-sm transition-opacity duration-300 ${
          open ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className={`absolute inset-x-0 bottom-0 max-h-[92%] overflow-y-auto rounded-t-[32px] border-t backdrop-blur-2xl px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] transition-transform duration-300 ease-out ${
          open ? "translate-y-0" : "translate-y-full"
        } ${dark ? "bg-neutral-900/95 border-white/15" : "bg-[#f6f8f7]/95 border-white"}`}
      >
        <div className={`mx-auto mb-3 h-1 w-10 rounded-full ${dark ? "bg-white/20" : "bg-black/15"}`} />
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">Pengaturan & Data</h2>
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
              dark ? "border-rose-400/30 bg-rose-500/10" : "border-rose-200 bg-rose-50"
            }`}
          >
            <p className="text-sm font-semibold">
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
                className="rounded-xl bg-rose-600 py-2.5 text-sm font-semibold text-white transition active:scale-95"
              >
                {pending.kind === "restore" ? "Replace data" : pending.kind === "sample" ? "Restore" : "Clear all"}
              </button>
            </div>
          </div>
        )}

        {msg && (
          <p
            role="status"
            className={`mt-4 rounded-2xl px-3.5 py-2.5 text-xs font-medium ${
              msg.ok
                ? dark
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-emerald-50 text-emerald-700"
                : dark
                ? "bg-rose-500/15 text-rose-300"
                : "bg-rose-50 text-rose-700"
            }`}
          >
            {msg.text}
          </p>
        )}

        {/* Recurring Rules */}
        <h3 className={heading}>Transaksi Berulang / Rutin</h3>
        <div
          className={`rounded-2xl border p-3.5 space-y-3 ${
            dark ? "border-white/10 bg-white/[0.04]" : "border-slate-900/[0.06] bg-white/70"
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
              className="rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition active:scale-95 disabled:opacity-40"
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
                      dark ? "border-white/10 bg-black/20" : "border-slate-900/[0.06] bg-white"
                    } ${!r.active ? "opacity-55" : ""}`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">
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
                        className="rounded-lg bg-teal-600/20 text-teal-600 dark:text-teal-300 px-2 py-1 font-semibold"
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
                        className="rounded-lg px-2 py-1 text-rose-500"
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
            dark ? "border-white/10 bg-white/[0.04]" : "border-slate-900/[0.06] bg-white/70"
          }`}
        >
          <div className="flex flex-wrap gap-1.5">
            {wallets.map((w) => (
              <span key={w.id} className={`rounded-full px-3 py-1 text-xs font-semibold ${th.chip}`}>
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
              placeholder="Dompet baru (mis. GoPay, BCA)"
              className={inputCls}
            />
            <button
              onClick={handleCreateWallet}
              disabled={!newWalletName.trim()}
              className="shrink-0 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition active:scale-95 disabled:opacity-40"
            >
              Add
            </button>
          </div>
        </div>

        {/* Custom Categories */}
        <h3 className={heading}>Kategori Kustom ({allCategories.length} total)</h3>
        <div
          className={`rounded-2xl border p-3.5 space-y-3 ${
            dark ? "border-white/10 bg-white/[0.04]" : "border-slate-900/[0.06] bg-white/70"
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
              placeholder="Nama kategori"
              className={inputCls}
            />
            <button
              onClick={handleCreateCategory}
              disabled={!newCatName.trim()}
              className="shrink-0 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition active:scale-95 disabled:opacity-40"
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
                  className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition active:scale-95 ${th.chip}`}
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
              ["all", "Semua waktu"],
              ["month", formatMonth(month)],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setScope(id)}
              className={`truncate rounded-xl px-2 py-1.5 text-xs font-semibold capitalize transition active:scale-95 ${
                scope === id ? (dark ? "bg-white/15 text-white" : "bg-white shadow-xs") : th.sub
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <Row
          icon="📄"
          title="Export CSV"
          sub={`${scoped.length} transaksi · Date, Type, Category, Wallet, Note, Amount`}
          onClick={exportCSV}
        />

        {/* Backup */}
        <h3 className={heading}>Backup</h3>
        <div className="space-y-2">
          <Row
            icon="💾"
            title="Backup JSON"
            sub="Unduh transaksi, dompet, kategori & jadwal rutin"
            onClick={backup}
          />
          <Row
            icon="📥"
            title="Restore dari JSON"
            sub="Pilih file backup untuk memulihkan data"
            onClick={() => fileRef.current?.click()}
          />
          <input ref={fileRef} type="file" accept="application/json,.json" onChange={onFile} className="hidden" />
        </div>

        {/* Data */}
        <h3 className={heading}>Data</h3>
        <div className="space-y-2">
          <Row
            icon="🧪"
            title="Pulihkan data contoh"
            sub="Ganti data dengan 6 transaksi simulasi"
            onClick={() => setPending({ kind: "sample" })}
          />
          <Row
            icon="🗑️"
            title="Hapus semua transaksi"
            sub="Mulai ulang dari catatan kosong"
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
  if (iso === toISO(now)) return "Hari Ini";
  if (iso === toISO(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return "Kemarin";
  return new Date(iso + "T00:00:00").toLocaleDateString("id-ID", {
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
  hideBalance,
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
  hideBalance: boolean;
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
      ? "bg-gradient-to-r from-teal-600 to-emerald-600 border-transparent text-white shadow-sm shadow-teal-700/20"
      : dark
      ? "border-white/10 bg-white/[0.04] hover:bg-white/[0.08]"
      : "border-white/80 bg-white/75 hover:bg-white";
    return `shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${cls}`;
  };

  return (
    <div className="space-y-3 pt-1">
      <div className={`flex items-center gap-2.5 rounded-2xl border backdrop-blur-xl px-3.5 ${th.glass}`}>
        <Icon d={ICONS.search} className={`w-4 h-4 shrink-0 ${th.sub}`} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari catatan, kategori, atau dompet..."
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
        {(
          [
            ["all", "Semua"],
            ["expense", "Keluar"],
            ["income", "Masuk"],
          ] as const
        ).map(([t, label]) => (
          <button
            key={t}
            onClick={() => setType(t)}
            className={`rounded-xl py-1.5 text-xs font-semibold transition active:scale-95 ${
              type === t ? (dark ? "bg-white/15 text-white" : "bg-white shadow-xs") : th.sub
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Wallet filter */}
      <div className="-mx-4 px-4 flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]">
        <button onClick={() => onWalletFilterChange("all")} className={pill(walletFilter === "all")}>
          Semua Dompet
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
          Semua Kategori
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
          <span className={`font-semibold ${th.sub}`}>{summary.count} cocok</span>
          <div className="flex items-center gap-3 tabular-nums font-semibold">
            <span className={dark ? "text-emerald-400" : "text-emerald-600"}>
              +{hideBalance ? "•••" : formatIDR(summary.income)}
            </span>
            <span className={dark ? "text-rose-400" : "text-rose-600"}>
              -{hideBalance ? "•••" : formatIDR(summary.expense)}
            </span>
          </div>
        </div>
      )}

      {groups.length === 0 ? (
        <div className={`mt-4 rounded-3xl border backdrop-blur-xl px-6 py-12 text-center ${th.glass}`}>
          <div className="text-4xl">{filtersActive ? "🔍" : "🗒️"}</div>
          <h2 className="mt-3 text-base font-bold">
            {filtersActive ? "Tidak ada transaksi yang cocok" : "Belum ada transaksi bulan ini"}
          </h2>
          <p className={`mt-1 text-xs ${th.sub}`}>
            {filtersActive
              ? "Coba ubah kata kunci atau filter dompet/kategori."
              : inMonthCount === 0
              ? "Ketuk tombol + di bawah untuk mencatat transaksi baru."
              : ""}
          </p>
          {filtersActive && (
            <button
              onClick={clear}
              className="mt-4 rounded-full bg-gradient-to-r from-teal-600 to-emerald-600 px-5 py-2 text-xs font-semibold text-white active:scale-95 transition"
            >
              Reset filter
            </button>
          )}
        </div>
      ) : (
        groups.map(([date, items]) => {
          const net = items.reduce((n, t) => n + (t.type === "income" ? t.amount : -t.amount), 0);
          return (
            <section key={date} className="space-y-1.5">
              <div className={`px-1 pt-2 flex items-center justify-between text-xs font-semibold ${th.sub}`}>
                <span>{dayLabel(date)}</span>
                <span className={`tabular-nums ${net > 0 ? (dark ? "text-emerald-400" : "text-emerald-600") : ""}`}>
                  {hideBalance ? "••••••" : `${net > 0 ? "+" : ""}${formatIDR(net)}`}
                </span>
              </div>
              <ul
                className={`rounded-2xl border backdrop-blur-xl divide-y overflow-hidden ${th.glass} ${
                  dark ? "divide-white/[0.07]" : "divide-slate-900/[0.05]"
                }`}
              >
                {items.map((t) => (
                  <TxRow
                    key={t.id}
                    t={t}
                    cat={findCategory(t.category, customCats)}
                    wallet={findWallet(t.walletId, wallets)}
                    dark={dark}
                    hideBalance={hideBalance}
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
    badgeColor = "bg-rose-500/20 text-rose-300";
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

  const key = monthKey(month);
  const prevKey = monthKey(new Date(month.getFullYear(), month.getMonth() - 1, 1));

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
  const track = dark ? "bg-white/10" : "bg-slate-900/[0.06]";
  const pill = (activePill: boolean) => {
    const cls = activePill
      ? "bg-gradient-to-r from-teal-600 to-emerald-600 border-transparent text-white shadow-sm shadow-teal-700/20"
      : dark
      ? "border-white/10 bg-white/[0.04]"
      : "border-white/80 bg-white/75";
    return `shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${cls}`;
  };

  // Radial Score Gauge
  const scoreR = 20;
  const scoreC = 2 * Math.PI * scoreR;
  const scoreOffset = scoreC * (1 - aiInsight.score / 100);

  return (
    <div className="space-y-4 pt-1">
      <div className="-mx-4 px-4 flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]">
        <button onClick={() => setWalletId("all")} className={pill(walletId === "all")}>
          Semua Dompet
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
            ? "bg-gradient-to-br from-teal-950/90 via-neutral-900/90 to-neutral-900/90 border-teal-400/20"
            : "bg-gradient-to-br from-teal-50/95 via-white/90 to-emerald-50/70 border-teal-600/15"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white">
              <Icon d={ICONS.sparkles} className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold">AI Financial Advisor</h2>
              <p className={`text-[11px] ${th.sub}`}>Skor kesehatan · {formatMonth(month)}</p>
            </div>
          </div>

          {aiInsight.score > 0 && (
            <div className="relative h-12 w-12 flex items-center justify-center">
              <svg viewBox="0 0 48 48" className="h-full w-full -rotate-90">
                <circle
                  cx="24"
                  cy="24"
                  r={scoreR}
                  fill="none"
                  strokeWidth="4"
                  stroke={dark ? "rgba(255,255,255,0.1)" : "rgba(15,23,42,0.08)"}
                />
                <circle
                  cx="24"
                  cy="24"
                  r={scoreR}
                  fill="none"
                  strokeWidth="4"
                  strokeLinecap="round"
                  stroke="#14b8a6"
                  strokeDasharray={scoreC}
                  strokeDashoffset={scoreOffset}
                />
              </svg>
              <span className="absolute text-xs font-extrabold tabular-nums">{aiInsight.score}</span>
            </div>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${
              dark ? aiInsight.badgeColor : "bg-teal-600/15 text-teal-800"
            }`}
          >
            {aiInsight.verdict}
          </span>
          {aiInsight.momDeltaPct !== null && (
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${th.chip}`}>
              {aiInsight.momDeltaPct > 0 ? "▲" : "▼"} {pctFmt.format(Math.abs(aiInsight.momDeltaPct))}% vs bulan lalu
            </span>
          )}
        </div>

        <p className="mt-3 text-sm leading-relaxed font-semibold">{aiInsight.headline}</p>

        <div className="mt-3 space-y-2">
          {aiInsight.tips.map((tip, i) => (
            <div
              key={i}
              className={`rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                dark ? "bg-white/[0.05] text-neutral-200" : "bg-white/80 text-slate-700 border border-slate-900/[0.04]"
              }`}
            >
              💡 {tip}
            </div>
          ))}
        </div>
      </section>

      {/* Income vs expense */}
      <section className={card}>
        <h2 className="text-base font-bold">Arus Kas Bulanan</h2>
        <p className={`mt-3 text-xs font-medium ${th.sub}`}>Net cashflow</p>
        <p
          className={`text-2xl font-bold tabular-nums tracking-tight ${
            net > 0
              ? dark
                ? "text-emerald-400"
                : "text-emerald-600"
              : net < 0
              ? dark
                ? "text-rose-400"
                : "text-rose-600"
              : ""
          }`}
        >
          {net > 0 ? "+" : ""}
          {formatIDR(net)}
        </p>
        <div className="mt-4 space-y-3">
          {[
            { label: "Pemasukan", value: income, bar: "bg-gradient-to-r from-emerald-500 to-teal-400" },
            { label: "Pengeluaran", value: expense, bar: "bg-gradient-to-r from-rose-500 to-orange-400" },
          ].map((b) => (
            <div key={b.label}>
              <div className="flex items-baseline justify-between text-sm">
                <span className={th.sub}>{b.label}</span>
                <span className="font-semibold tabular-nums">{formatIDR(b.value)}</span>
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
        <h2 className="text-base font-bold">Pengeluaran per Kategori</h2>
        {rows.length === 0 ? (
          <div className="py-10 text-center">
            <div className="text-4xl">🥧</div>
            <p className="mt-3 text-sm font-semibold">Belum ada pengeluaran bulan ini</p>
            <p className={`mt-1 text-xs ${th.sub}`}>Catat pengeluaran dengan + atau pilih bulan/dompet lain.</p>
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
                  stroke={dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.06)"}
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
                    <span className={`text-xs font-medium ${th.sub}`}>
                      {active.cat.icon} {active.cat.label}
                    </span>
                    <span className="mt-0.5 text-sm font-bold tabular-nums">{formatIDR(active.value)}</span>
                    <span className={`text-xs font-semibold tabular-nums ${th.sub}`}>{pctFmt.format(active.pct)}%</span>
                  </>
                ) : (
                  <>
                    <span className={`text-xs ${th.sub}`}>Total keluar</span>
                    <span className="mt-0.5 text-sm font-bold tabular-nums">{formatIDR(expense)}</span>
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
                      <span className="flex-1 truncate font-semibold">{r.cat.label}</span>
                      <span className={`text-xs tabular-nums ${th.sub}`}>{pctFmt.format(r.pct)}%</span>
                      <span className="min-w-[96px] text-right font-bold tabular-nums">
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

  const addQuickAmount = (delta: number) => {
    const next = Math.min(9999999999999, Number(digits || 0) + delta);
    setDigits(String(next));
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
    dark ? "bg-white/[0.04] border-white/10" : "bg-white/80 border-slate-900/[0.08]"
  }`;

  return (
    <div className={`absolute inset-0 z-30 ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
      <div
        onClick={onClose}
        className={`absolute inset-0 bg-black/45 backdrop-blur-sm transition-opacity duration-300 ${
          open ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add transaction"
        className={`absolute inset-x-0 bottom-0 max-h-[92%] overflow-y-auto rounded-t-[32px] border-t backdrop-blur-2xl px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] transition-transform duration-300 ease-out ${
          open ? "translate-y-0" : "translate-y-full"
        } ${dark ? "bg-neutral-900/95 border-white/15" : "bg-[#f6f8f7]/95 border-white"}`}
      >
        <div className={`mx-auto mb-3 h-1 w-10 rounded-full ${dark ? "bg-white/20" : "bg-black/15"}`} />
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">{editing ? "Edit Transaksi" : "Transaksi Baru"}</h2>
          <button aria-label="Close" onClick={onClose} className={`p-2 rounded-full active:scale-90 transition ${th.chip}`}>
            <Icon d={ICONS.close} className="w-4 h-4" />
          </button>
        </div>

        {/* Type toggle */}
        <div className={`mt-4 grid grid-cols-2 rounded-2xl p-1 ${th.chip}`}>
          {(
            [
              ["expense", "Pengeluaran"],
              ["income", "Pemasukan"],
            ] as const
          ).map(([t, label]) => (
            <button
              key={t}
              onClick={() => switchType(t)}
              className={`rounded-xl py-2 text-xs font-bold transition active:scale-95 ${
                type === t
                  ? t === "expense"
                    ? "bg-rose-500 text-white shadow-sm"
                    : "bg-emerald-600 text-white shadow-sm"
                  : th.sub
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Amount */}
        <div
          className={`mt-4 rounded-2xl border px-4 py-3 ${
            dark ? "bg-white/[0.03] border-white/10" : "bg-white/80 border-slate-900/[0.06]"
          }`}
        >
          <span className={`text-[11px] font-semibold uppercase tracking-wider ${th.sub}`}>Nominal</span>
          <div className="mt-1 flex items-baseline gap-2">
            <span className={`text-xl font-bold ${th.sub}`}>Rp</span>
            <input
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              value={digits ? idr.format(Number(digits)) : ""}
              onChange={(e) => setDigits(e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 13))}
              className="w-full bg-transparent text-3xl font-bold tabular-nums tracking-tight outline-none placeholder:opacity-30"
            />
            {digits && (
              <button
                type="button"
                onClick={() => setDigits("")}
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${th.chip} ${th.sub}`}
              >
                Reset
              </button>
            )}
          </div>

          {/* Quick Amount Chips */}
          <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
            {QUICK_AMOUNTS.map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => addQuickAmount(amt)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums transition active:scale-90 ${th.chip}`}
              >
                +{idr.format(amt / 1000)}rb
              </button>
            ))}
          </div>
        </div>

        {/* Wallet selector */}
        <div className="mt-4">
          <span className={`block text-xs font-semibold mb-1.5 ${th.sub}`}>Dompet</span>
          <div className="-mx-5 px-5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
            {wallets.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => setWalletId(w.id)}
                className={`shrink-0 flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition active:scale-95 ${
                  walletId === w.id
                    ? "bg-gradient-to-r from-teal-600 to-emerald-600 border-transparent text-white shadow-sm shadow-teal-700/20"
                    : dark
                    ? "border-white/10 bg-white/[0.04]"
                    : "border-slate-900/[0.08] bg-white/80"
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
          <span className={`block text-xs font-semibold mb-1.5 ${th.sub}`}>Kategori</span>
          <div className="-mx-5 px-5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
            {cats.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className={`shrink-0 flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition active:scale-95 ${
                  category === c.id
                    ? "bg-gradient-to-r from-teal-600 to-emerald-600 border-transparent text-white shadow-sm shadow-teal-700/20"
                    : dark
                    ? "border-white/10 bg-white/[0.04]"
                    : "border-slate-900/[0.08] bg-white/80"
                }`}
              >
                <span>{c.icon}</span>
                {c.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setQuickCatOpen((o) => !o)}
              className={`shrink-0 flex items-center gap-1 rounded-full border border-dashed px-3.5 py-2 text-xs font-semibold transition active:scale-95 ${
                dark ? "border-white/25 text-neutral-300" : "border-slate-900/25 text-slate-700"
              }`}
            >
              <span>+</span>Kustom
            </button>
          </div>

          {quickCatOpen && (
            <div
              className={`mt-2.5 rounded-2xl border p-3 flex gap-2 ${
                dark ? "border-white/10 bg-white/[0.04]" : "border-slate-900/[0.08] bg-white"
              }`}
            >
              <select
                aria-label="New category icon"
                value={quickCatIcon}
                onChange={(e) => setQuickCatIcon(e.target.value)}
                className={`rounded-xl border px-2 py-1.5 text-sm outline-none ${
                  dark ? "border-white/10 bg-neutral-900" : "border-slate-900/[0.08] bg-white"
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
                placeholder="Nama kategori baru"
                className={`w-full rounded-xl border px-3 py-1.5 text-sm outline-none ${
                  dark ? "border-white/10 bg-white/5" : "border-slate-900/[0.08] bg-white"
                }`}
              />
              <button
                type="button"
                onClick={handleQuickCreateCat}
                disabled={!quickCatName.trim()}
                className="shrink-0 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition active:scale-95 disabled:opacity-40"
              >
                Save
              </button>
            </div>
          )}
        </div>

        {/* Note + date */}
        <div className="mt-4 space-y-2.5">
          <input
            value={note}
            maxLength={60}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Catatan (mis. Kos, Internet, Gaji)"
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
              dark ? "border-white/10 bg-white/[0.04]" : "border-slate-900/[0.06] bg-white/80"
            }`}
          >
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="flex items-center gap-2 text-xs font-semibold">
                <Icon d={ICONS.repeat} className="w-4 h-4 text-teal-500" />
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
                    dark ? "border-white/10 bg-neutral-900" : "border-slate-900/[0.08] bg-white"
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
          className="mt-5 w-full rounded-2xl bg-gradient-to-r from-teal-600 to-emerald-600 py-3.5 text-sm font-bold text-white shadow-lg shadow-teal-700/25 transition active:scale-95 disabled:opacity-40 disabled:active:scale-100"
        >
          {editing ? "Simpan Perubahan" : `Simpan ${type === "income" ? "Pemasukan" : "Pengeluaran"}`}
        </button>

        {editing &&
          (confirmDel ? (
            <div
              className={`mt-3 rounded-2xl border p-3 ${
                dark ? "border-rose-400/30 bg-rose-500/10" : "border-rose-200 bg-rose-50"
              }`}
            >
              <p className="text-sm font-semibold">Hapus transaksi ini?</p>
              <p className={`text-xs ${th.sub}`}>Tindakan ini tidak bisa dibatalkan.</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  onClick={() => setConfirmDel(false)}
                  className={`rounded-xl py-2.5 text-sm font-medium transition active:scale-95 ${th.chip}`}
                >
                  Batal
                </button>
                <button
                  onClick={onDelete}
                  className="rounded-xl bg-rose-600 py-2.5 text-sm font-semibold text-white transition active:scale-95"
                >
                  Hapus
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setConfirmDel(true)}
              className={`mt-2 w-full rounded-2xl py-3 text-xs font-semibold transition active:scale-95 ${
                dark ? "text-rose-400" : "text-rose-600"
              }`}
            >
              Hapus transaksi
            </button>
          ))}
      </div>
    </div>
  );
}