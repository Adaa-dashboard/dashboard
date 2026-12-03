"use client";

import { asset } from "@/lib/base";

import { apiFetch } from "@/lib/api";
import { setOpBands } from "@/lib/opxl";
import { sb } from "@/lib/supa";
import { subscribeUndo, undoSnapshot, undoServerSnapshot } from "@/lib/undoBus";

import type { ReactElement, ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Activity, { type Item as ActivityItem } from "./Activity";
import Changes from "./Changes";
import Backup from "./Backup";
import Mic from "./Mic";
import Docs from "./Docs";
import Entities2 from "./Entities2";
import Tools from "./Tools";
import Portfolio from "./Portfolio";
import Audit from "./Audit";
import StickyLayer from "./Sticky";
import Assistant, { PinnedBar, usePins } from "./Assistant";
import Notes from "./Notes";
import Structure from "./Structure";
import {
  ADMIN_ONLY,
  ALL_SCOPES,
  DEFAULT_SCOPES,
  READONLY_SCOPES,
  PAGE_ROWS,
  type PageRow,
  can as hasScope,
  scopeLabel,
  type Scope,
} from "@/lib/scopes";
import Tasks from "./Tasks";
import Ticker, { TickerCompose, useTicker } from "./Ticker";
import {
  SectionPage,
  Sessions,
  StatusBars,
  SessionsBox,
  useSectionKpis,
  type SecKpi,
  StrategyBox,
  Projects,
  CxBox,
  NotesQBox,
  useCollapse,
  CollapseBtn,
  SECTION_TITLE,
  SECTION_NAV_TITLE,
  type SectionKey,
  useItems,
  sectionSplit,
  secKey,
} from "./Sections";
import {
  IconOverview,
  IconKpi,
  IconSess,
  IconNat,
  IconInst,
  IconOut,
  IconProj,
  IconCx,
  IconSettings,
  IconFolder,
  IconBank,
  IconAward,
  IconLayers,
  IconTree,
  IconCheck3,
  IconQuality,
  IconSwap,
  IconDots,
} from "./icons";
import OpPlan, { OpPlanCard } from "./OpPlan";
import WeeklyPanel from "./WeeklyPanel";
import Details from "./Details";
import { useRouter } from "next/navigation";
import { evaluate, fmtValue, fmtNum, bandOf, tint, Band, DEFAULT_BANDS } from "@/lib/calc";

/* ============ اللغة (عربي / English) ============ */
type Lang = "ar" | "en";
const LangCtx = createContext<{ lang: Lang; t: (ar: string, en: string) => string }>({
  lang: "ar",
  t: (ar) => ar,
});
function useT() {
  return useContext(LangCtx);
}

type Role = "admin" | "manager";
type Unit = "percent" | "number";

interface Me {
  id: string;
  name: string;
  phone: string;
  username?: string;
  hasPassword?: boolean;
  role: Role;
  sectorIds: string[];
  /** الصلاحيات الممنوحة لهذا الحساب */
  scopes: string[];
  /** المسمّى الوظيفي — يظهر تحت الاسم */
  jobTitle?: string;
  /** مدير قطاع — يُسند المهام ويتابع موظفيه */
  isLead?: boolean;
}
interface Sector {
  id: string;
  name: string;
  order: number;
}
interface Indicator {
  id: string;
  name: string;
  unit: Unit;
  active: boolean;
  order: number;
}
interface Period {
  id: string;
  label: string;
  order: number;
  weekStart?: string;
}

interface Measurement {
  id: string;
  sectorId: string;
  indicatorId: string;
  periodId: string;
  target: number | null;
  actual: number | null;
  updatedAt: string;
}
interface RefData {
  sectors: Sector[];
  indicators: Indicator[];
  periods: Period[];
  statuses: Band[]; // حالات الأداء القابلة للتخصيص
  targets: Record<string, number | number[]>; // سنوي: رقم · ربعي: [ر1..ر4]
  targetMode: "annual" | "quarterly";
}

const EMPTY_REF: RefData = {
  sectors: [],
  indicators: [],
  periods: [],
  statuses: DEFAULT_BANDS,
  targets: {},
  targetMode: "annual",
};

function tkey(sectorId: string, indicatorId: string) {
  return `${sectorId}|${indicatorId}`;
}
// المستهدف السنوي (مجموع الأرباع في الوضع الربعي)
function tgtAnnual(refData: RefData, key: string): number | null {
  const t = refData.targets[key];
  if (t == null) return null;
  return Array.isArray(t) ? t.reduce((a, b) => a + (Number(b) || 0), 0) : Number(t);
}
// مستهدف ربع معيّن (1..4)
function tgtQuarter(refData: RefData, key: string, q: number): number | null {
  const t = refData.targets[key];
  if (t == null) return null;
  if (Array.isArray(t)) {
    const v = Number(t[q - 1]);
    return Number.isFinite(v) ? v : 0;
  }
  return Number(t);
}
// المستهدف المطبّق حسب الوضع (ربعي → مستهدف الربع · سنوي → السنوي)
function tgtEff(refData: RefData, key: string, q: number): number | null {
  return refData.targetMode === "quarterly" ? tgtQuarter(refData, key, q) : tgtAnnual(refData, key);
}
/* الصفحات التي تقبل ملاحظةً لاصقة — تُخزَّن بمفتاح صلاحيتها لا
   بمفتاح التبويب، فسياسة القاعدة تقارنه بالصلاحية مباشرة.
   («الإنجاز الأسبوعي» تبويبه report وصلاحيته weekly) */
/* صلاحية كل صفحة — تُستعمل لاستعادة الصفحة المفتوحة بعد تحديث
   المتصفح: الصفحة المحفوظة لا تُفتح إن سُحبت صلاحيتها بعدها.
   «محفظتي» ليست هنا لأنها لكل موظف بلا صلاحية. */
/* المؤشر الذي له صفحة تحسبه — يُقرأ منها بدل الإدخال اليدوي.
   المطابقة بكلمةٍ من نصّ المؤشر نفسه لا بمعرّفه، فلا يتعطّل إن
   أُعيدت تسميته أو أُضيف مؤشر بنفس المعنى. */
const IND_SECTION: { has: string[]; section: SectionKey; page: string }[] = [
  { has: ["خدمات"], section: "cx", page: "أعمال قياس تجربة المستفيد" },
  { has: ["منخفض"], section: "sessions", page: "جلسات مراجعة الأداء" },
  { has: ["وزراء"], section: "natstrat", page: "الاستراتيجيات الوطنية" },
  { has: ["مؤسسي"], section: "inststrat", page: "الاستراتيجيات المؤسسية" },
];
const indSection = (name: string) =>
  IND_SECTION.find((x) => x.has.every((w) => String(name || "").includes(w)));

const STICKY_PAGES: Record<string, Scope> = {
  overview: "overview",
  details: "details",
  sessions: "sessions",
  natstrat: "natstrat",
  inststrat: "inststrat",
  outputs: "outputs",
  cx: "cx",
  projects: "projects",
  report: "weekly",
};


/* الأقسام الخمسة في القائمة الجانبية — الترتيب هو ترتيب ظهورها */
/** اسم مختصر تحت عمود المؤشر — أسماء المؤشرات جملٌ كاملة لا تسع
    تحت عمود، والاسم الكامل يبقى في تلميح العمود */
/* ---------------- الاسم المختصر للمؤشر ----------------
   أسماء المؤشرات جملٌ كاملة لا تسع تحت عمود، والاقتطاع الأعمى يجعل
   مؤشّرين مختلفين يظهران باسمٍ واحد («الأجهزة العامة التي…» مرتين).
   فلكل مؤشر معروف اسمٌ مختصر دالّ، ولغيره اختصارٌ يحذف الحشو.
   والاسم الكامل يبقى في تلميح العمود دائماً. */
/* الأسماء المختصرة كما سمّتها المستخدمة، بترتيب صفحة «المؤشرات التفصيلية» */
const KPI_SHORT: { has: string[]; short: string }[] = [
  { has: ["خدمات"], short: "قياس خدمات الأجهزة العامة" },
  { has: ["منخفض"], short: "الأجهزة ذات الأداء المنخفض" },
  { has: ["مخرجات"], short: "المخرجات الوطنية" },
  { has: ["وزراء"], short: "الاستراتيجيات الوطنية" },
  { has: ["مؤسسي"], short: "الاستراتيجيات المؤسسية" },
  { has: ["تكليف"], short: "التكليفات" },
  { has: ["فردي"], short: "إتمام الخطة الفردية" },
  { has: ["توثيق"], short: "التزام التوثيق" },
  { has: ["ربع"], short: "الاجتماعات الربعية" },
];
/** كلماتٌ لا تعرّف مؤشراً — تُحذف قبل اختصار الاسم غير المعروف */
const KPI_FILLER = new Set([
  "نسبة", "عدد", "مستوى", "معدل", "إلمام", "الإلمام",
  "الأجهزة", "العامة", "التي", "تم", "يتم", "لها", "من", "على", "أو", "في", "ذات", "عقد",
]);
function shortKpi(name: string): string {
  const full = String(name || "").trim();
  const n = full.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه");
  for (const r of KPI_SHORT) {
    if (r.has.every((k) => n.includes(k.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه")))) return r.short;
  }
  const w = full.split(/\s+/).filter((x) => !KPI_FILLER.has(x));
  if (!w.length) return full;
  return w.length <= 3 ? w.join(" ") : w.slice(0, 3).join(" ") + "…";
}

const SECTION_NAV: [SectionKey & Scope, (p: { size?: number }) => ReactElement][] = [
  ["sessions", IconSess],
  ["natstrat", IconNat],
  ["inststrat", IconInst],
  ["outputs", IconOut],
  ["cx", IconCx],
  ["projects", IconProj],
  ["notesq", IconQuality],
];

/** تبويبات الأقسام — صفحاتُها محجوبةٌ بصلاحية القسم نفسه */
const SECTION_TABS = new Set<string>(SECTION_NAV.map(([k]) => k));

/* صلاحيةُ كل صفحة — تحدّد ما يُفتح للحساب وما يُستعاد بعد تحديث
   المتصفح. **وأقسامُها تُشتقّ من `SECTION_NAV` لا تُكتب يدوياً**:
   قسمٌ جديد كان يُنسى هنا فتعود الصفحة إلى «نظرة عامة» مع كل F5،
   وهو ما وقع لصفحة «جودة ملاحظات الأداء». */
const TAB_SCOPE: Record<string, Scope> = {
  overview: "overview",
  details: "details",
  tasks: "tasks",
  report: "weekly",
  structure: "structure",
  entities: "entities",
  users: "users",
  audit: "audit",
  docs: "docs",
  opplan: "opplan",
  changes: "changes",
  ...Object.fromEntries(SECTION_NAV.map(([k]) => [k, k as Scope])),
};

export default function Dashboard({ me }: { me: Me }) {
  const router = useRouter();
  const isAdmin = me.role === "admin";
  const can = useCallback((s: Scope) => hasScope(me.scopes, s), [me.scopes]);
  // أول صفحة يملكها — فلا يفتح الحساب على صفحة ممنوعة عليه
  const firstTab =
    (["overview", "details", "tasks", "report"] as const).find((k) =>
      can(k === "report" ? "weekly" : (k as Scope))
    ) || "overview";
  const allowedTab = useCallback(
    (k: string) => k === "mypage" || (k in TAB_SCOPE && can(TAB_SCOPE[k])),
    [can],
  );
  const [tab, setTabRaw] = useState<string>(firstTab);
  /* تحديث المتصفح (F5) كان يعيد الجميع إلى الصفحة الأولى، لأن
     الصفحات تبديلُ حالة لا انتقالُ روابط. الآن تُحفظ الصفحة
     المفتوحة لكل متصفح وتُستعاد — بشرط أن تبقى من صفحاته. */
  useEffect(() => {
    try {
      const saved = localStorage.getItem("perfTab");
      if (saved && saved !== tabRef.current && allowedTab(saved)) {
        tabRef.current = saved;
        setTabRaw(saved);
      }
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem("perfTab", tab);
    } catch {
      /* ignore */
    }
  }, [tab]);
  /* المجموعة التي فيها الصفحة المفتوحة تُفتح وحدها، فلا يبحث
     أحدٌ عن صفحته داخل عنوان مطويّ */
  useEffect(() => {
    const work: string[] = ["details", "changes", ...SECTION_NAV.map(([k]) => k as string)];
    const more = ["users", "audit", "docs"];
    setGrp((g) => (work.includes(tab) ? "work" : more.includes(tab) ? "more" : g));
  }, [tab]);

  /* الرجوع داخل المنصة:
     الصفحات تبديل حالة لا انتقال روابط، فزر رجوع المتصفح كان يخرج من
     اللوحة كلها. الآن كل انتقال يضيف سجلاً في المتصفح، وسهم الرجوع
     في الصفحة يستدعي history.back() نفسه — فالاثنان يعملان معاً */
  const tabRef = useRef<string>(firstTab);
  const backRef = useRef<string[]>([]);

  const setTab = useCallback((next: string) => {
    if (tabRef.current === next) return;
    backRef.current.push(tabRef.current);
    tabRef.current = next;
    setTabRaw(next);
    try {
      window.history.pushState({ t: next }, "");
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const onPop = () => {
      const prev = backRef.current.pop();
      if (prev !== undefined) {
        tabRef.current = prev;
        setTabRaw(prev);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  /* سهم التراجع في رأس الصفحة: يتراجع عن آخر حذف أو تعديل في
     الصفحة المفتوحة — لا يرجع للصفحة السابقة (رجوع المتصفح باقٍ
     كما هو من سجل الصفحات أعلاه). الخطوة تصله من ناقل التراجع. */
  const undoSlot = useSyncExternalStore(subscribeUndo, undoSnapshot, undoServerSnapshot);
  const [undoBusy, setUndoBusy] = useState(false);
  const runUndo = useCallback(async () => {
    const e = undoSlot?.entry;
    if (!e || undoBusy) return;
    setUndoBusy(true);
    await e.run();
    setUndoBusy(false);
  }, [undoSlot, undoBusy]);
  const [backupOpen, setBackupOpen] = useState(false);
  const [refData, setRefData] = useState<RefData>(EMPTY_REF);
  const [loaded, setLoaded] = useState(false);
  const [lang, setLang] = useState<Lang>("ar");
  /* الوضع الداكن — محفوظ لكل شخص على متصفحه */
  const [dark, setDark] = useState(false);
  /* مجموعتا الشريط المنسدلتان — واحدة مفتوحة في كل مرة
     حتى يبقى الشريط قصيراً */
  const [grp, setGrp] = useState<"work" | "more" | null>(null);
  const t = useCallback((ar: string, en: string) => (lang === "en" ? en : ar), [lang]);
  const [pwOpen, setPwOpen] = useState(false);
  const [devOpen, setDevOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const pins = usePins();
  const tick = useTicker();
  /* نافذة نشر الإعلان — تُفتح من قلم الصفحة */
  const [announce, setAnnounce] = useState(false);
  const [sheet, setSheet] = useState(false); // ورقة الإعدادات على الجوال
  // طيّ الشريط الجانبي — الحالة تبقى بين الجلسات لكل متصفح
  const [railCol, setRailCol] = useState(false);
  useEffect(() => {
    try {
      setRailCol(localStorage.getItem("railCol") === "1");
    } catch {
      /* ignore */
    }
  }, []);
  function toggleRail() {
    setRailCol((v) => {
      try {
        localStorage.setItem("railCol", v ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !v;
    });
  }

  useEffect(() => {
    const savedLang = typeof window !== "undefined" ? localStorage.getItem("lang") : null;
    if (savedLang === "en" || savedLang === "ar") setLang(savedLang);
    try {
      // «dark» وحدها مقبولة — أي قيمة قديمة أخرى تُعامل كوضع فاتح
      setDark(localStorage.getItem("theme") === "dark");
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const el = document.documentElement;
    if (dark) el.setAttribute("data-theme", "dark");
    else el.removeAttribute("data-theme");
    try {
      localStorage.setItem("theme", dark ? "dark" : "light");
    } catch {
      /* ignore */
    }
  }, [dark]);

  useEffect(() => {
    document.documentElement.setAttribute("lang", lang);
    document.documentElement.setAttribute("dir", lang === "en" ? "ltr" : "rtl");
    try {
      localStorage.setItem("lang", lang);
    } catch {
      /* ignore */
    }
  }, [lang]);

  const loadRef = useCallback(async () => {
    const [s, i, p, st, tg] = await Promise.all([
      apiFetch("/api/sectors").then((r) => r.json()),
      apiFetch(`/api/indicators${isAdmin ? "?all=1" : ""}`).then((r) => r.json()),
      apiFetch("/api/periods").then((r) => r.json()),
      apiFetch("/api/settings").then((r) => r.json()),
      apiFetch("/api/targets").then((r) => r.json()),
    ]);
    const statuses = st.settings?.statuses?.length ? st.settings.statuses : DEFAULT_BANDS;
    /* حالات مؤشرات الخطة التشغيلية تتبع السلّم المضبوط في الإعدادات
       لا الافتراضي المكتوب في الكود — فلا سلّمان في منصةٍ واحدة */
    setOpBands(statuses);
    setRefData({
      sectors: s.sectors || [],
      indicators: i.indicators || [],
      periods: p.periods || [],
      statuses,
      targetMode: st.settings?.targetMode === "quarterly" ? "quarterly" : "annual",
      targets: tg.targets || {},
    });
    setLoaded(true);
  }, [isAdmin]);

  useEffect(() => {
    loadRef();
  }, [loadRef]);

  // من زر «عرض» في آخر التحديثات: ننتقل للصفحة ونفتح البند نفسه
  const [detFocus, setDetFocus] = useState<
    { indicatorId: string; sectorId?: string; notes?: boolean } | null
  >(null);
  const [taskFocus, setTaskFocus] = useState<string | null>(null);
  /* البند المقصود تكليفٌ أم مهمة — فتُفتح صفحتهما على تبويبه */
  const [taskFocusKind, setTaskFocusKind] = useState<"task" | "assignment">("task");

  function goFromActivity(it: ActivityItem) {
    if (it.taskId) {
      setTaskFocus(it.taskId);
      setTaskFocusKind(it.kind === "assignment" ? "assignment" : "task");
      setTab("tasks");
      return;
    }
    if (it.indicatorId) {
      setDetFocus({ indicatorId: it.indicatorId, sectorId: it.sectorId, notes: it.kind === "note" });
      setTab("details");
    }
  }

  async function logout() {
    await apiFetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const TITLES: Record<string, [string, string]> = {
    overview: ["نظرة عامة", "Overview"],
    details: ["المؤشرات التفصيلية", "KPI Details"],
    entry: ["المؤشرات والمستهدفات", "KPIs & Targets"],
    tasks: ["المهام", "Tasks"],
    mypage: ["محفظتي", "My portfolio"],
    report: ["الإنجاز الأسبوعي", "Weekly Achievement"],
    audit: ["سجل النشاط", "Activity log"],
    docs: ["منهجيات أداء", "Adaa methodologies"],
    entities: ["الجهات ونقاط التواصل", "Entities & contacts"],
    structure: ["الهيكل التنظيمي", "Org chart"],
    users: ["المستخدمون والصلاحيات", "Users & Roles"],
    /* كان ساقطاً، فيقع العنوان على القيمة الاحتياطية «نظرة عامة»
       ويكتبها الشريط فوق صفحة الخطة التشغيلية */
    opplan: ["الخطة التشغيلية لإدارة عمليات الأداء 2026م", "Operational plan 2026"],
    sessions: SECTION_TITLE.sessions,
    natstrat: SECTION_TITLE.natstrat,
    inststrat: SECTION_TITLE.inststrat,
    outputs: SECTION_TITLE.outputs,
    cx: SECTION_TITLE.cx,
    projects: SECTION_TITLE.projects,
    notesq: SECTION_TITLE.notesq,
    changes: ["مراجعة طلبات التغيير", "Change requests"],
  };
  const title = TITLES[tab] ?? TITLES.overview;

  function NavItem({
    id,
    icon,
    label,
    small,
  }: {
    id: string;
    icon: ReactNode;
    label: [string, string];
    small?: boolean;
  }) {
    const name = t(label[0], label[1]);
    return (
      <button
        className={`nav-item ${small ? "sub" : ""} ${tab === id ? "active" : ""}`}
        onClick={() => setTab(id)}
        title={name}
      >
        <span className="ic">{icon}</span> <span className="lb">{name}</span>
      </button>
    );
  }
  function TabBtn({ id, icon, label }: { id: string; icon: ReactElement; label: [string, string] }) {
    return (
      <button className={`tab-btn ${tab === id ? "active" : ""}`} onClick={() => setTab(id)}>
        <span className="ic">{icon}</span>
        <span className="lb">{t(label[0], label[1])}</span>
      </button>
    );
  }
  /* بنود الورقة تحمل أيقونات الشريط الجانبي نفسها: الجوال نسخةٌ
     من المنصة لا منصّةٌ أخرى، فما تغيّر في الشريط يتغيّر هنا */
  function SheetItem({ id, label, icon }: { id: string; label: [string, string]; icon?: ReactElement }) {
    return (
      <button
        className={`sheet-item ${tab === id ? "active" : ""}`}
        onClick={() => {
          setTab(id);
          setSheet(false);
        }}
      >
        {icon && <span className="si">{icon}</span>}
        {t(label[0], label[1])}
      </button>
    );
  }
  function SubItem({ id, label }: { id: string; label: [string, string] }) {
    return (
      <button className={`sub-item ${tab === id ? "active" : ""}`} onClick={() => setTab(id)}>
        {t(label[0], label[1])}
      </button>
    );
  }

  return (
    <LangCtx.Provider value={{ lang, t }}>
      <div className="shell">
        <aside className={`rail ${railCol ? "col" : ""}`}>
          <button
            className="rail-tog"
            onClick={toggleRail}
            title={railCol ? t("توسيع القائمة", "Expand") : t("طيّ القائمة", "Collapse")}
            aria-label={railCol ? "expand" : "collapse"}
          >
            {/* سهم مرسوم لا حرفاً: «‹ ›» يُقلبان تلقائياً في RTL
                فيشيران للجهة الخاطئة */}
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              {railCol ? <path d="M15 5 8 12l7 7" /> : <path d="M9 5l7 7-7 7" />}
            </svg>
          </button>
          {/* صورة مبنى المركز باهتة أسفل الشريط تتلاشى في الأخضر —
              خلف البنود لا فوقها */}
          <div className="rail-photo" aria-hidden="true">
            <img src={asset("/rail-photo.jpg")} alt="" />
          </div>
          <div className="rail-in">
          <div className="rail-brand">
            <div className="nm">{t("إدارة عمليات الأداء", "Performance Operations")}</div>
            <div className="sb">{t("مركز أداء", "Adaa")}</div>
          </div>

          {can("overview") && <NavItem id="overview" icon={<IconOverview />} label={["نظرة عامة", "Overview"]} />}
          <NavItem id="mypage" icon={<IconFolder />} label={["محفظتي", "My portfolio"]} />

          {/* الأعمال الرئيسية — الأقسام التشغيلية كلها تحت عنوان واحد */}
          {(can("details") || SECTION_NAV.some(([k]) => can(k))) && (
            <>
              <button
                className={`nav-item ${grp === "work" ? "open" : ""}`}
                onClick={() => setGrp(grp === "work" ? null : "work")}
              >
                <span className="ic">
                  <IconKpi />
                </span>{" "}
                <span className="lb">{t("الأعمال الرئيسية", "Core work")}</span>{" "}
                <span className="cv">▾</span>
              </button>
              <div className={`subnav ${grp === "work" ? "show" : ""}`}>
                {SECTION_NAV.map(([key]) =>
                  can(key) ? (
                    <SubItem key={key} id={key} label={SECTION_NAV_TITLE[key] ?? SECTION_TITLE[key]} />
                  ) : null,
                )}
                {/* **صفحةٌ مستقلّة لطلبات التغيير** — بطلب صاحبة المنصة:
                    كانت صندوقاً داخل «نظرة عامة» وحدها، فمتابعتُها
                    تعني النزول في صفحةٍ طويلة في كل مرة. والبيانات
                    هي هي (`perf_change_requests`)، فما يظهر هنا هو
                    ما يظهر هناك ولا تُدخَل مرّتين. */}
                {can("changes") && <SubItem id="changes" label={["مراجعة طلبات التغيير", "Change requests"]} />}
                {can("details") && <SubItem id="details" label={["المؤشرات التفصيلية", "KPI Details"]} />}
              </div>
            </>
          )}

          {/* التكاليف والمهام والإنجاز الأسبوعي: لمن يُسند ويتابع — مدير
              الإدارة ومدير القطاع. وبقية الفريق يرون مهامهم في محفظتهم */}
          {can("tasks") && (isAdmin || me.isLead || can("tasks:all")) && (
            <NavItem id="tasks" icon={<IconCheck3 />} label={["التكاليف والمهام", "Tasks"]} />
          )}
          {/* الخطة التشغيلية بعد التكاليف والمهام — خطة الإدارة نفسها */}
          {can("opplan") && (
            <NavItem id="opplan" icon={<IconLayers />} label={["الخطة التشغيلية", "Operational plan"]} />
          )}
          {can("weekly") && (isAdmin || me.isLead) && (
            <NavItem id="report" icon={<IconAward />} label={["الإنجاز الأسبوعي", "Weekly Achievement"]} />
          )}
          {can("structure") && <NavItem id="structure" icon={<IconTree />} label={["الهيكل التنظيمي", "Org chart"]} />}
          {can("entities") && <NavItem id="entities" icon={<IconBank />} label={["الجهات ونقاط التواصل", "Entities"]} />}

          <div className="rail-gap" />

          {/* المزيد — ما يُفتح مرةً في الشهر: الصلاحيات والسجل والمراجع
              وتفضيلات الحساب */}
          <button
            className={`nav-item ${grp === "more" ? "open" : ""}`}
            onClick={() => setGrp(grp === "more" ? null : "more")}
          >
            <span className="ic">
              <IconSettings />
            </span>{" "}
            <span className="lb">{t("المزيد", "More")}</span> <span className="cv">▾</span>
          </button>
          <div className={`subnav ${grp === "more" ? "show" : ""}`}>
            {can("users") && <SubItem id="users" label={["المستخدمون والصلاحيات", "Users & Roles"]} />}
            {can("audit") && <SubItem id="audit" label={["سجل النشاط", "Activity log"]} />}
            {can("docs") && <SubItem id="docs" label={["منهجيات أداء", "Methodologies"]} />}
            <button className="sub-item" onClick={() => setBackupOpen(true)}>
              {t("نسخة احتياطية من البيانات", "Download backup")}
            </button>
            <button className="sub-item" onClick={() => setPwOpen(true)}>
              {t("تغيير كلمة المرور", "Change password")}
            </button>
            <button className="sub-item" onClick={() => setLang(lang === "ar" ? "en" : "ar")}>
              {t("اللغة", "Language")}
              <span className="lang-chip">{lang === "ar" ? "EN" : "AR"}</span>
            </button>
            <button className="sub-item" onClick={() => setDark(!dark)} aria-pressed={dark}>
              {t("الوضع الداكن", "Dark mode")}
              <span className={`thm-sw ${dark ? "on" : ""}`}>
                <i />
              </span>
            </button>
          </div>

          <div className="whoami">
            <div className="av">{(me.name || "?").trim().charAt(0)}</div>
            <div>
              <div className="nm">{me.name}</div>
              <div className="rl">
                {me.jobTitle || (isAdmin ? t("مدير الإدارة", "Admin") : t("مدير قطاع", "Sector Manager"))}
              </div>
            </div>
            <button className="out" onClick={logout} title={t("خروج", "Logout")} aria-label="logout">
              ⏻
            </button>
          </div>
          </div>
        </aside>

        <main className="main-area">
          <div className="page-head">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="hlogo" src={asset("/adaa-logo.png")} alt="أداء — المركز الوطني لقياس أداء الأجهزة العامة" />
            <div className="hsep" />
            <h1>{t(title[0], title[1])}</h1>
            <div className="grow" />
            {undoSlot && (
              <button
                className="back-b undo-b"
                onClick={runUndo}
                disabled={undoBusy}
                title={t(
                  `${undoSlot.entry.kind === "delete" ? "تراجع عن حذف" : undoSlot.entry.kind === "add" ? "تراجع عن إضافة" : "تراجع عن تعديل"} «${undoSlot.entry.label}»`,
                  `Undo: ${undoSlot.entry.label}`
                )}
                aria-label={t("تراجع", "Undo")}
              >
                {/* سهم منحنٍ بلا خلفية — والاتجاه حسب لغة الصفحة،
                    فالـSVG لا يُقلب تلقائياً مع RTL */}
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  {lang === "en" ? (
                    <>
                      <path d="M3.5 8h11.5a6 6 0 0 1 0 12h-5" />
                      <path d="M3.5 8l5-5M3.5 8l5 5" />
                    </>
                  ) : (
                    <>
                      <path d="M20.5 8H9a6 6 0 0 0 0 12h5" />
                      <path d="M20.5 8l-5-5M20.5 8l-5 5" />
                    </>
                  )}
                </svg>
              </button>
            )}
            {/* تنبيهُ الجرس قد يشير إلى قسمٍ لا يملك صاحبُ الحساب
                صلاحيةَ صفحته (نقطةُ تواصلٍ على جهةٍ في قسمِ فريقٍ
                آخر)، فالضغطةُ تُهمَل بدل أن تفتح صفحةً فارغة */}
            <Tools
              t={t}
              meId={me.id}
              meName={me.name || ""}
              onGo={(x) => {
                if (SECTION_TABS.has(x) && !hasScope(me.scopes, x as Scope)) return;
                setTab(x);
              }}
            />
          </div>

          {/* شريط الإعلانات فوق كل صفحة — للقراءة، والنشر من القلم */}
          <Ticker items={tick.items} t={t} />

          <PinnedBar pins={pins.pins} onRemove={pins.remove} t={t} />

          {!loaded ? (
            <div className="empty">{t("جارٍ التحميل...", "Loading...")}</div>
          ) : (
            <>
              {tab === "overview" && can("overview") && (
                <Overview me={me} refData={refData} onGo={goFromActivity} onOpenTab={setTab} />
              )}
              {tab === "details" && can("details") && (
                <Details
                  isAdmin={isAdmin}
                  mySectorIds={me.sectorIds}
                  sectors={visibleSectors(me, refData)}
                  indicators={activeIndicators(refData)}
                  periods={refData.periods}
                  statuses={refData.statuses}
                  targetOf={(sid, iid, q) => tgtForScope(refData, tkey(sid, iid), q)}
                  t={t}
                  reload={loadRef}
                  focus={detFocus}
                  onFocusDone={() => setDetFocus(null)}
                  targetSectors={
                    can("targets")
                      ? can("details:all")
                        ? refData.sectors.map((x) => x.id)
                        : me.sectorIds
                      : []
                  }
                  onSaveTarget={async (sid, iid, value, quarter) => {
                    // في الوضع الربعي نعدّل خانة الربع وحده ونُبقي البقية
                    const key = tkey(sid, iid);
                    const cur = refData.targets[key];
                    let next: number | number[] | null = value;
                    if (refData.targetMode === "quarterly" && quarter) {
                      const arr = Array.isArray(cur)
                        ? [...cur]
                        : [0, 0, 0, 0].map(() => (typeof cur === "number" ? cur / 4 : 0));
                      arr[quarter - 1] = value ?? 0;
                      next = arr;
                    }
                    const res = await apiFetch("/api/targets", {
                      method: "PUT",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ targets: { [key]: next } }),
                    });
                    const d = await res.json().catch(() => ({}));
                    if (!res.ok) return d.error || "تعذّر الحفظ";
                    await loadRef();
                    return null;
                  }}
                />
              )}
              {tab === "tasks" && can("tasks") && (
                <TasksPage
                  meId={me.id}
                  isAdmin={isAdmin}
                  indicators={refData.indicators.map((i) => ({ id: i.id, name: i.name }))}
                  t={t}
                  canAsg={can("assignments")}
                  onlyMine={!can("tasks:all")}
                  focusId={taskFocus}
                  focusKind={taskFocusKind}
                  onFocusDone={() => setTaskFocus(null)}
                />
              )}
              {tab === "mypage" && <Portfolio me={me} t={t} onOpenNotes={() => setNotesOpen(true)} />}
              {tab === "report" && can("weekly") && <WeeklyPanel t={t} canEdit={can("weekly:edit")} />}
              {tab === "structure" && can("structure") && (
                <Structure
                  sectors={refData.sectors}
                  canEdit={can("structure")}
                  reload={loadRef}
                  t={t}
                />
              )}
              {tab === "users" && can("users") && <UsersManager refData={refData} />}
              {tab === "audit" && can("audit") && <Audit t={t} />}
              {tab === "docs" && can("docs") && <Docs t={t} canEdit={can("docs:edit")} />}
              {tab === "entities" && can("entities") && (
                <Entities2
                  t={t}
                  canEdit={can("entities:edit")}
                  me={{ id: me.id, sectorIds: me.sectorIds || [], scopes: me.scopes || [] }}
                />
              )}
              {tab === "opplan" && can("opplan") && (
                <OpPlan
                  t={t}
                  canEdit={can("opplan:edit")}
                  /* صاحب المحفظة يحدّث بنوده من الصفحة نفسها */
                  canMine={can("opplan:mine")}
                  meName={me.name || ""}
                />
              )}
              {tab === "changes" && can("changes") && (
                <Changes
                  t={t}
                  canEdit={can("changes:upload")}
                  canLink={can("changes:upload") || can("entities:edit")}
                />
              )}
              {SECTION_NAV.map(([key]) =>
                tab === key && can(key) ? (
                  <SectionPage key={key} section={key} canEdit={can(`${key}:edit` as Scope)} meId={me.id} t={t} />
                ) : null,
              )}
            </>
          )}

          {/* القلم في كل صفحة — فالإعلان يُنشر من أيّها كان. أما
              الملاحظات اللاصقة فعلى الصفحات التي لها صلاحية باسمها
              وحدها، فالورقة تُرى وتُكتب بقدر ما تُرى صفحتُها. */}
          {(() => {
            const sp = STICKY_PAGES[tab];
            const notes = !!sp && can(sp);
            return (
              <StickyLayer
                page={notes ? sp : ""}
                canWrite={notes && can("sticky")}
                canClose={notes && can(`${sp}:edit` as Scope)}
                t={t}
                onAnnounce={() => setAnnounce(true)}
              />
            );
          })()}

          {announce && (
            <TickerCompose
              items={tick.items}
              t={t}
              onClose={() => setAnnounce(false)}
              onReload={tick.reload}
            />
          )}
        </main>

        {/* شريط التنقّل السفلي — يظهر على الجوال وحده بدل القائمة الجانبية */}
        <nav className="tabbar" aria-label={t("التنقل", "Navigation")}>
          {/* **أيقوناتٌ مرسومة لا رموزاً تعبيرية**: 🗂 يرسمه النظام
              بألوانه فيخرج أصفر على الشريط الأخضر، وهذه تتبع لون
              النصّ فتبيضّ معه — وهي عين أيقونات الشريط الجانبي */}
          {/* ثلاثة مقاصد ثمّ «مزيد» — لا خمسة أزرار متزاحمة: الشريط
              للأكثر طَرْقاً، وكلُّ ما عداه خلف النقاط الثلاث */}
          {can("overview") && <TabBtn id="overview" icon={<IconOverview size={20} />} label={["نظرة عامة", "Overview"]} />}
          <TabBtn id="mypage" icon={<IconFolder size={20} />} label={["محفظتي", "Portfolio"]} />
          <button
            className={`tab-btn ${sheet ? "active" : ""}`}
            onClick={() => setSheet(true)}
            aria-label={t("مزيد", "More")}
          >
            <span className="ic"><IconDots size={20} /></span>
            <span className="lb">{t("مزيد", "More")}</span>
          </button>
        </nav>
      </div>

      <Assistant me={me} t={t} onPin={pins.add} onOpenTab={setTab} />

      {/* الإملاء الصوتي: زرّ واحد يتبع الحقل المركَّز عليه في كل الصفحات */}
      <Mic t={t} />

      {notesOpen && <Notes t={t} onClose={() => setNotesOpen(false)} />}

      {sheet && (
        <div className="sheet-wrap" onClick={() => setSheet(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-grip" />
            <div className="sheet-me">
              <div className="av">{(me.name || "?").trim().charAt(0)}</div>
              <div>
                <div className="nm">{me.name}</div>
                <div className="rl">
                  {me.jobTitle || (isAdmin ? t("مدير الإدارة", "Admin") : t("مدير قطاع", "Sector Manager"))}
                </div>
              </div>
            </div>
            {/* الترتيب نفسه الذي في الشريط الجانبي، مسطَّحاً:
                على الجوال ورقةٌ تُمرَّر، فالانسدال فيها عائق لا تنظيم */}
            <SheetItem id="mypage" icon={<IconFolder />} label={["محفظتي", "My portfolio"]} />
            <div className="sheet-h">{t("الأعمال الرئيسية", "Core work")}</div>
            {can("changes") && (
              <SheetItem id="changes" icon={<IconSwap />} label={["مراجعة طلبات التغيير", "Change requests"]} />
            )}
            {SECTION_NAV.map(([key, Ic]) =>
              can(key) ? (
                <SheetItem key={key} id={key} icon={<Ic />} label={SECTION_NAV_TITLE[key] ?? SECTION_TITLE[key]} />
              ) : null,
            )}
            {can("opplan") && <SheetItem id="opplan" icon={<IconLayers />} label={["الخطة التشغيلية", "Operational plan"]} />}
            {can("details") && <SheetItem id="details" icon={<IconKpi />} label={["المؤشرات التفصيلية", "KPI Details"]} />}
            {/* التكاليف والمهام لمن يُسند ويتابع — وبقيةُ الفريق يرون
                مهامهم داخل محفظتهم */}
            {can("tasks") && (isAdmin || me.isLead || can("tasks:all")) && (
              <SheetItem id="tasks" icon={<IconCheck3 />} label={["التكاليف والمهام", "Tasks"]} />
            )}
            <div className="sheet-h">{t("المزيد", "More")}</div>
            {can("weekly") && (isAdmin || me.isLead) && (
              <SheetItem id="report" icon={<IconAward />} label={["الإنجاز الأسبوعي", "Weekly Achievement"]} />
            )}
            {can("structure") && <SheetItem id="structure" icon={<IconTree />} label={["الهيكل التنظيمي", "Org chart"]} />}
            {can("entities") && <SheetItem id="entities" icon={<IconBank />} label={["الجهات ونقاط التواصل", "Entities"]} />}
            {can("users") && <SheetItem id="users" label={["المستخدمون والصلاحيات", "Users & Roles"]} />}
            {can("audit") && <SheetItem id="audit" label={["سجل النشاط", "Activity log"]} />}
            {can("docs") && <SheetItem id="docs" label={["منهجيات أداء", "Methodologies"]} />}
            <button
              className="sheet-item"
              onClick={() => {
                setSheet(false);
                setBackupOpen(true);
              }}
            >
              {t("نسخة احتياطية من البيانات", "Download backup")}
            </button>
            <button
              className="sheet-item"
              onClick={() => {
                setSheet(false);
                setDevOpen(true);
              }}
            >
              {t("أجهزتي الداخلة", "My devices")}
            </button>
            <button
              className="sheet-item"
              onClick={() => {
                setSheet(false);
                setPwOpen(true);
              }}
            >
              {t("تغيير كلمة المرور", "Change password")}
            </button>
            <button className="sheet-item" onClick={() => setLang(lang === "ar" ? "en" : "ar")}>
              {t("اللغة", "Language")}
              <span className="lang-chip">{lang === "ar" ? "EN" : "AR"}</span>
            </button>
            <button className="sheet-item" onClick={() => setDark(!dark)} aria-pressed={dark}>
              {t("الوضع الداكن", "Dark mode")}
              <span className={`thm-sw ${dark ? "on" : ""}`}>
                <i />
              </span>
            </button>
            <button className="sheet-item danger" onClick={logout}>
              {t("تسجيل الخروج", "Sign out")}
            </button>
          </div>
        </div>
      )}

      {pwOpen && <PasswordModal onClose={() => setPwOpen(false)} t={t} />}
      {devOpen && <DevicesModal onClose={() => setDevOpen(false)} t={t} />}
      {backupOpen && (
        <Backup me={me} refData={refData} t={t} onClose={() => setBackupOpen(false)} />
      )}
    </LangCtx.Provider>
  );
}

/* ============ تغيير كلمة المرور ============ */
function PasswordModal({
  onClose,
  t,
}: {
  onClose: () => void;
  t: (ar: string, en: string) => string;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    setErr("");
    setMsg("");
    if (next !== again) return setErr(t("الكلمتان غير متطابقتين", "Passwords do not match"));
    setBusy(true);
    const res = await apiFetch("/api/me/password", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ current, next }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(d.error || t("تعذّر التغيير", "Could not change"));
    setMsg(t("تم تغيير كلمة المرور ✓", "Password changed ✓"));
    setCurrent("");
    setNext("");
    setAgain("");
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal task-modal" onClick={(e) => e.stopPropagation()}>
        <div className="m-h">
          <h3>{t("تغيير كلمة المرور", "Change password")}</h3>
          <button className="mx" onClick={onClose} aria-label="close">
            ✕
          </button>
        </div>
        <div className="m-b">
          {err && <div className="alert alert-error">{err}</div>}
          {msg && <div className="alert alert-success">{msg}</div>}
          <label>{t("كلمة المرور الحالية", "Current password")}</label>
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} dir="ltr" />
          <label>{t("كلمة المرور الجديدة", "New password")}</label>
          <input type="password" value={next} onChange={(e) => setNext(e.target.value)} dir="ltr" minLength={6} />
          <label>{t("تأكيد الجديدة", "Confirm new password")}</label>
          <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} dir="ltr" minLength={6} />
        </div>
        <div className="m-f">
          <button className="btn" onClick={save} disabled={busy || !current || !next}>
            {busy ? t("جارٍ...", "Saving...") : t("حفظ", "Save")}
          </button>
          <button className="btn btn-ghost" onClick={onClose}>
            {t("إغلاق", "Close")}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ============ أجهزتي الداخلة ============
   من يدخل بحسابي الآن، ومن أي جهاز، ومتى كان آخر نشاطٍ له — ولكلٍّ
   زرُّ إخراج. البيانات من `perf_my_devices` و`perf_device_end`،
   وكلتاهما تتحقّقان في القاعدة أن الجلسة لحسابي أنا. */
type MyDev = {
  id: string; agent: string | null;
  first_seen: string; last_seen: string; is_current: boolean;
};
function DevicesModal({
  onClose, t,
}: {
  onClose: () => void;
  t: (ar: string, en: string) => string;
}) {
  const [rows, setRows] = useState<MyDev[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await sb().rpc("perf_my_devices");
    setErr(error ? String(error.message || error) : "");
    setRows(error ? [] : ((data || []) as MyDev[]));
    setLoading(false);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function end(d: MyDev) {
    if (!confirm(d.is_current
      ? t("هذا هو جهازك الحالي — إخراجه يعيدك إلى شاشة الدخول. متابعة؟", "Sign out this device?")
      : t(`إخراج «${d.agent || "جهاز"}» من حسابك؟`, "Sign out this device?"))) return;
    setBusy(d.id);
    const { error } = await sb().rpc("perf_device_end", { p_id: d.id });
    setBusy("");
    if (error) return setErr(String(error.message || error));
    if (d.is_current) return window.location.reload();
    void load();
  }

  const others = rows.filter((x) => !x.is_current);
  async function endAll() {
    if (!confirm(t(`إخراج ${others.length} جهازاً من حسابك؟ سيبقى جهازك الحالي وحده.`, "Sign out all other devices?"))) return;
    setBusy("all");
    for (const d of others) await sb().rpc("perf_device_end", { p_id: d.id });
    setBusy("");
    void load();
  }

  const when2 = (iso: string) => {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "—";
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()} · ${hh}:${mm}`;
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal task-modal" onClick={(e) => e.stopPropagation()}>
        <div className="m-h">
          <h3>{t("أجهزتي الداخلة", "My devices")}</h3>
          <button className="mx" onClick={onClose} aria-label="close">✕</button>
        </div>
        <div className="m-b">
          {err && <div className="alert alert-error">{err}</div>}
          {loading ? (
            <div className="empty">{t("جارٍ التحميل...", "Loading...")}</div>
          ) : rows.length === 0 ? (
            <div className="empty">{t("لا أجهزة مسجَّلة بعد.", "No devices yet.")}</div>
          ) : (
            <>
              <p className="muted">
                {t(`${rows.length} جهازاً يدخل بحسابك الآن. ما لا تعرفينه أخرجيه، ثم غيّري كلمة المرور.`,
                   `${rows.length} devices are signed in.`)}
              </p>
              <table className="users-tbl au-tbl">
                <thead>
                  <tr>
                    <th>{t("الجهاز", "Device")}</th>
                    <th>{t("أول دخول", "First sign-in")}</th>
                    <th>{t("آخر نشاط", "Last activity")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((d) => (
                    <tr key={d.id}>
                      <td>
                        {d.agent || t("جهاز غير معروف", "Unknown")}
                        {d.is_current && <span className="au-x">{t("جهازك الحالي", "this device")}</span>}
                      </td>
                      <td>{when2(d.first_seen)}</td>
                      <td>{when2(d.last_seen)}</td>
                      <td>
                        <button className="btn btn-sm" disabled={!!busy} onClick={() => void end(d)}>
                          {busy === d.id ? t("جارٍ...", "...") : t("إخراج", "Sign out")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
        <div className="m-f">
          {others.length > 0 && (
            <button className="btn" disabled={!!busy} onClick={() => void endAll()}>
              {busy === "all" ? t("جارٍ...", "...") : t("إخراج كل الأجهزة الأخرى", "Sign out all others")}
            </button>
          )}
          <button className="btn btn-ghost" onClick={onClose}>{t("إغلاق", "Close")}</button>
        </div>
      </div>
    </div>
  );
}

/* ============ أدوات مساعدة ============ */
function visibleSectors(me: Me, refData: RefData): Sector[] {
  // «كل القطاعات» صلاحية صريحة — الدور وحده لم يعد يكفي
  if (hasScope(me.scopes, "details:all")) return refData.sectors;
  return refData.sectors.filter((s) => me.sectorIds.includes(s.id));
}
function activeIndicators(refData: RefData): Indicator[] {
  return refData.indicators.filter((i) => i.active);
}
// أحدث قياس لكل (قطاع×مؤشر) — القيمة التي أدخلها المستخدم آخر مرة (بغضّ النظر عن الفترة)
function latestByCell(measurements: Measurement[]): Map<string, Measurement> {
  const m = new Map<string, Measurement>();
  for (const x of measurements) {
    const k = tkey(x.sectorId, x.indicatorId);
    const prev = m.get(k);
    if (!prev || (x.updatedAt || "") > (prev.updatedAt || "")) m.set(k, x);
  }
  return m;
}
// المستهدف حسب النطاق: السنة → السنوي · ربع → مستهدف الربع
function tgtForScope(refData: RefData, key: string, scopeQ: number | null): number | null {
  return scopeQ == null ? tgtAnnual(refData, key) : tgtEff(refData, key, scopeQ);
}
// تنسيق تاريخ آخر تحديث
function fmtDate(iso: string | undefined, lang: Lang): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString(lang === "en" ? "en-US" : "ar-SA-u-nu-latn", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}
// أحدث تاريخ تحديث عبر كل القياسات
function lastUpdatedOf(measurements: Measurement[]): string {
  let max = "";
  for (const x of measurements) if ((x.updatedAt || "") > max) max = x.updatedAt || "";
  return max;
}

/* ============ النظرة العامة ============ */
/** سنةُ القراءة — تُعرض في فلتر النطاق بدل «السنة كاملة» */
const YR_NOW = new Date().getFullYear();
const SCOPES: { key: string; label: string; en: string; q: number | null }[] = [
  { key: "year", label: "السنة كاملة", en: "Full Year", q: null },
  { key: "q1", label: "الربع الأول", en: "Q1", q: 1 },
  { key: "q2", label: "الربع الثاني", en: "Q2", q: 2 },
  { key: "q3", label: "الربع الثالث", en: "Q3", q: 3 },
  { key: "q4", label: "الربع الرابع", en: "Q4", q: 4 },
];
/* ============================================================
   قسمٌ في «نظرة عامة» ورابطُ تفاصيله
   ------------------------------------------------------------
   **خارج `Overview` عمداً.** كانا معرَّفين داخله، فمع كل تحديثٍ
   دوري (القياسات كل ٢٠ ثانية) يتغيّر «نوع» المكوّن في نظر React
   فتُفكَّك أقسامُ الصفحة وتُركَّب من جديد: كل بطاقةٍ فيها تعود
   إلى «جارٍ التحميل» وتُعيد طلب بياناتها، فتبدو الصفحة كأنها لا
   تكفّ عن التحميل. تعريفُهما هنا يُثبّت النوع فلا تُفكَّك.
   ============================================================ */
function MoreLink({ k, scopes, onOpen }: { k: Scope; scopes: string[]; onOpen: (tab: string) => void }) {
  const { t } = useT();
  if (!hasScope(scopes, k)) return null;
  return (
    <button className="sx-link" onClick={() => onOpen(k)}>
      {t("المزيد من التفاصيل", "More details")} ‹
    </button>
  );
}

function Sec({
  id,
  title,
  extra,
  chips,
  children,
}: {
  id: string;
  title: string;
  extra?: ReactNode;
  chips?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useT();
  const { open, toggle } = useCollapse(id);
  return (
    <>
      <h2 className={`section-title sx-title ${chips ? "with-chips" : ""}`} style={{ marginTop: 28 }}>
        <CollapseBtn open={open} toggle={toggle} t={t} />
        {title}
        {chips}
        {extra}
      </h2>
      {open && children}
    </>
  );
}

function Overview({
  me,
  refData,
  onGo,
  onOpenTab,
}: {
  me: Me;
  refData: RefData;
  onGo: (item: ActivityItem) => void;
  onOpenTab: (tab: string) => void;
}) {
  const { t, lang } = useT();
  const sectors = visibleSectors(me, refData);
  const indicators = activeIndicators(refData);
  const bands = refData.statuses;
  /* نطاق المقارنة: السنة كاملة أو ربعٌ بعينه — المستهدف يتغيّر
     بتغيّره. كان ثابتاً على السنة بلا خيار. */
  const [scope, setScope] = useState("year");
  const [measurements, setMeasurements] = useState<Measurement[]>([]);
  const [loading, setLoading] = useState(true);
  const [asgFocus, setAsgFocus] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string | null>(null); // اسم الحالة
  const [openIndicator, setOpenIndicator] = useState<(Indicator & { num: number }) | null>(null);

  /* التحديث الدوري صامت: «جارٍ التحميل» لأول مرة وحدها. كان كل
     تحديث يرفع `loading` فتختفي المؤشرات كل ٢٠ ثانية ثم تعود —
     والبيانات القديمة معروضة أصلاً، فلا داعي لإخفائها ريثما تصل
     الجديدة. وإن فشل الطلب تبقى القديمة ولا تُمسح الشاشة. */
  const load = useCallback(async (first = false) => {
    if (first) setLoading(true);
    try {
      const d = await apiFetch("/api/measurements").then((r) => r.json());
      if (Array.isArray(d.measurements)) setMeasurements(d.measurements);
    } catch {
      /* تبقى القيم السابقة معروضة */
    } finally {
      if (first) setLoading(false);
    }
  }, []);
  useEffect(() => {
    load(true);
    /* لا تحديث والصفحة في الخلفية — يعود فوراً عند الرجوع إليها */
    const tick = () => {
      if (!document.hidden) void load();
    };
    const t = setInterval(tick, 20000);
    const onShow = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [load]);

  const latest = useMemo(() => latestByCell(measurements), [measurements]);

  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

  const scopeQ = SCOPES.find((x) => x.key === scope)?.q ?? null;
  // نسبة إنجاز (قطاع×مؤشر) = المنجز (آخر قيمة مُدخلة) ÷ المستهدف المطبّق
  const achOf = useCallback(
    (sectorId: string, indId: string): number | null => {
      const key = tkey(sectorId, indId);
      const target = tgtForScope(refData, key, scopeQ);
      if (!target || target <= 0) return null;
      const a = latest.get(key)?.actual;
      return a != null ? (a / target) * 100 : null;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest, refData.targets, refData.targetMode, scopeQ]
  );

  /* المؤشر الذي له صفحة يأخذ رقمها؛ وما سواه يبقى على القياسات
     المُدخَلة يدوياً كما كان. والعدد (لا النسبة) يُقسَم على مستهدفه. */
  const secKpi = useSectionKpis();
  const indData = useMemo(
    () =>
      indicators.map((ind, i) => {
        const link = indSection(ind.name);
        const k: SecKpi | undefined = link ? secKpi[link.section] : undefined;
        let value: number | null = null;
        let src = "";
        if (k && (k.pct != null || k.count != null)) {
          if (k.pct != null) value = Math.round(k.pct);
          else {
            /* «عدد» لا «نسبة»: الإنجاز = المحقَّق ÷ المستهدف.
               والمستهدف **مجموع** مستهدفات القطاعات لا أكبرها:
               الرقم المحقَّق مجموع الجهات في القطاعات كلها، فقسمته
               على مستهدف قطاعٍ واحد يضخّم النسبة (٨ بدل ١٩). */
            const tgts = sectors
              .map((s) => tgtForScope(refData, tkey(s.id, ind.id), scopeQ))
              .filter((x): x is number => !!x && x > 0);
            const tgt = tgts.reduce((a, b) => a + b, 0);
            value = tgt > 0 ? Math.round(((k.count as number) / tgt) * 100) : null;
          }
          src = link ? link.page : "";
        } else {
          const vals = sectors.map((s) => achOf(s.id, ind.id)).filter((v): v is number => v != null);
          const a = avg(vals);
          value = a == null ? null : Math.round(a);
        }
        const band = bandOf(value, bands);
        return {
          ...ind,
          num: i + 1,
          value,
          band,
          bandLabel: band?.label ?? null,
          src,
          note: src ? k?.note || "" : "",
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [indicators, sectors, achOf, bands, secKpi, refData.targets, refData.targetMode, scopeQ]
  );

  const bandCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const b of bands) map[b.label] = 0;
    for (const d of indData) if (d.bandLabel) map[d.bandLabel] = (map[d.bandLabel] || 0) + 1;
    return map;
  }, [indData, bands]);

  const overall = useMemo(() => {
    const vals = indData.filter((d) => d.value != null).map((d) => d.value as number);
    return vals.length ? Math.round(avg(vals)!) : null;
  }, [indData]);

  const shownInd = statusFilter ? indData.filter((d) => d.bandLabel === statusFilter) : indData;


  // ===== السلاسل الزمنية للأداء العام وللقطاعات =====
  const targetOf = useCallback(
    (sectorId: string, indicatorId: string) => tgtAnnual(refData, tkey(sectorId, indicatorId)),
    [refData]
  );

  /* عنوان قسم قابل للطيّ — السهم يخفي محتواه ويبقى العنوان.
     الحالة في متصفح المستخدم وحده. */
  /** زرّ «المزيد من التفاصيل» — لمن يملك صلاحية القسم وحده */
  return (
    /* خلفية الهوية خلف الصفحة كما في بطاقات المشاريع — صورةٌ واحدة
       مشتركة مع التقرير الأسبوعي، بشفافيةٍ خفيفة فلا تزاحم المحتوى.
       ومسارها من `asset()` لا من CSS: الملف في `public/` والنشر
       تحت مسارٍ فرعي، فرابطٌ ثابت في الأنماط ينكسر */
    <div
      className="ov-wrap"
      style={{ ["--ovbg" as string]: `url(${asset("/wk-cover-v.jpg")})` }}
    >
      {/* الشريط العلوي أُزيل بطلب صاحبة المنصة: زرّ «تحديث» لا
          يُحتاج — الصفحة تُعيد الجلب عند العودة إليها وكل ٢٠ ثانية.
          و«تصدير Excel» و«اختيار النطاق» أُزيلا قبله. */}

      <div className="ov-top">
        <div className="card">
          <div className="card-top">
            <h3>{t("حالة المؤشرات", "KPI status")}</h3>
            <span className="pills sm">
              {bands.map((b) => (
                <button
                  key={b.label}
                  className={`pill ${statusFilter === b.label ? "on" : ""}`}
                  style={{ ["--c" as string]: b.color }}
                  onClick={() => setStatusFilter(statusFilter === b.label ? null : b.label)}
                >
                  <i />
                  {b.label}
                  <b>{bandCounts[b.label] || 0}</b>
                </button>
              ))}
            </span>
            {/* الربع يغيّر **المستهدف** الذي تُقاس عليه النسبة.
                قائمةٌ منسدلة لا خمسةُ أزرار: الأزرار تزاحم العنوان
                وشرائح الحالة في الصفّ نفسه. */}
            <select
              className="qsel"
              value={scope}
              aria-label={t("نطاق المقارنة", "Scope")}
              onChange={(e) => setScope(e.target.value)}
            >
              {SCOPES.map((x) => (
                <option key={x.key} value={x.key}>
                  {/* السنة بسنتها لا بكلمة «السنة كاملة»: أقصر، وتقول
                      أيَّ سنةٍ تُقرأ الأرقام عليها */}
                  {x.key === "year" ? String(YR_NOW) : x.en}
                </option>
              ))}
            </select>
          </div>
          {scopeQ != null && (
            <div className="qnote">
              {t(
                `النسبة مقيسةٌ على مستهدف ${SCOPES.find((x) => x.key === scope)?.label} — والمنجز تراكميٌّ حتى الآن.`,
                "Measured against the quarter's target; the achieved value is cumulative.",
              )}
            </div>
          )}
          {/* المؤشرات أعمدةً: الأطول إنجازاً أولاً، ولونُ كلٍّ لون حالته،
              وما لا قياس له عمودٌ مخطَّط بـ«—» فلا يختفي من اللوحة */}
          {loading ? (
            <div className="empty">{t("جارٍ التحميل...", "Loading...")}</div>
          ) : !shownInd.length ? (
            <div className="empty">{t("لا توجد مؤشرات مطابقة.", "No matching KPIs.")}</div>
          ) : (
            <>
              <div className="kb">
                {[...shownInd]
                  .sort((a, b) => (b.value ?? -1) - (a.value ?? -1))
                  .map((ind) => (
                    <button
                      key={ind.id}
                      className={`c ${ind.value == null ? "na" : ""}`}
                      title={
                        ind.src
                          ? `${ind.name}\n\n${t("يُقرأ آلياً من صفحة", "Read automatically from")} «${ind.src}»${ind.note ? `\n${ind.note}` : ""}`
                          : ind.name
                      }
                      onClick={() => setOpenIndicator(ind)}
                    >
                      {/* العمود داخل مساره وحده: ارتفاعه نسبةٌ مما تبقّى بعد
                          الاسم، والقيمة ملتصقة بقمّته — فلا ينضغط الاسم مهما
                          طال العمود ولا تفترق القيمة عن عمودها */}
                      <span className="ktrk">
                        <span
                          className="bw"
                          style={
                            ind.value == null
                              ? undefined
                              : { height: `${Math.max(2, Math.min(100, ind.value))}%` }
                          }
                        >
                          <span className="v">{ind.value == null ? "—" : `${ind.value}%`}</span>
                          <span
                            className="bar"
                            style={
                              ind.value == null
                                ? undefined
                                : { background: ind.band?.color ?? "var(--g-700)" }
                            }
                          />
                        </span>
                      </span>
                      <span className="lb">{shortKpi(ind.name)}</span>
                    </button>
                  ))}
              </div>
              <div className="kb-legend">
                {bands.map((b) => (
                  <span key={b.label}>
                    <i style={{ background: b.color }} />
                    {b.label}
                  </span>
                ))}
                <span>
                  <i className="na" />
                  {t("لا قياس", "No data")}
                </span>
              </div>
            </>
          )}
        </div>

        <Activity
          t={t}
          onOpen={(it) => {
            // تحديث قسم: تُفتح صفحته مباشرة
            if (it.section) return onOpenTab(it.section === "weekly" ? "report" : it.section);
            // التكاليف معروضة في هذه الصفحة نفسها، فلا داعي للانتقال
            if (it.kind === "assignment" && it.taskId) {
              setAsgFocus(it.taskId);
              document.getElementById("ov-asg")?.scrollIntoView({ behavior: "smooth", block: "start" });
              return;
            }
            onGo(it);
          }}
        />
      </div>

      {/* قسم عدّادات المؤشرات أُزيل: الأعمدة أعلى الصفحة تغني عنه،
          وبقاؤه يكرّر الأرقام نفسها مرتين — بطلب صاحبة المنصة */}

      {openIndicator && (
        <IndicatorModal
          indicator={openIndicator}
          sectors={sectors}
          latest={latest}
          scopeQ={scopeQ}
          bands={bands}
          refData={refData}
          onClose={() => setOpenIndicator(null)}
        />
      )}

      {hasScope(me.scopes, "assignments") && (
        <div id="ov-asg">
          <Sec
            id="assignments"
            title={t("التكاليف الواردة للمركز", "Incoming assignments")}
            extra={
              hasScope(me.scopes, "tasks") ? (
                <button className="sx-link" onClick={() => onOpenTab("tasks")}>
                  {t("المزيد من التفاصيل", "More details")} ‹
                </button>
              ) : null
            }
          >
          <Tasks
            meId={me.id}
            isAdmin={me.role === "admin"}
            indicators={refData.indicators.map((i) => ({ id: i.id, name: i.name }))}
            t={t}
            kind="assignment"
            /* كل التكاليف لا بنود الشهر وحدها — بطلب المستخدمة.
               و«عرض الكل» يفتح ما زاد على ثلاثة في كل عمود */
            limit={3}
            onlyMine={false}
            focusId={asgFocus}
            onFocusDone={() => setAsgFocus(null)}
          />
          </Sec>
        </div>
      )}

      {/* ملخّصات الأقسام يراها كل من يفتح «نظرة عامة» — بطلب المستخدمة.
          وزرّ «المزيد من التفاصيل» وحده يُحجب عمّن لا يملك صلاحية القسم،
          فالصفحة التفصيلية تبقى لأصحابها. */}
      {/* الترتيب بطلب صاحبة المنصة: الاستراتيجيتان، ثم الجلسات
          وبجانبها تجربة المستفيد، وأخيراً المخرجات الوطنية */}
      <div className="sx-two" style={{ marginTop: 28 }}>
        <StrategyBox
          section="natstrat"
          t={t}
          onOpen={hasScope(me.scopes, "natstrat") ? () => onOpenTab("natstrat") : undefined}
        />
        <StrategyBox
          section="inststrat"
          t={t}
          onOpen={hasScope(me.scopes, "inststrat") ? () => onOpenTab("inststrat") : undefined}
        />
      </div>

      <div className="sx-two" style={{ marginTop: 28 }}>
        <SessionsBox
          t={t}
          onOpen={hasScope(me.scopes, "sessions") ? () => onOpenTab("sessions") : undefined}
        />
        <CxBox
          t={t}
          onOpen={hasScope(me.scopes, "cx") ? () => onOpenTab("cx") : undefined}
        />
      </div>

      <div className="sx-two one" style={{ marginTop: 28 }}>
        <StatusBars
          section="outputs"
          t={t}
          onOpen={hasScope(me.scopes, "outputs") ? () => onOpenTab("outputs") : undefined}
        />
      </div>

      <Sec
        id="projects"
        title={t(SECTION_TITLE.projects[0], SECTION_TITLE.projects[1])}
        extra={<MoreLink k="projects" scopes={me.scopes} onOpen={onOpenTab} />}
      >
        {/* موجزٌ لا تفصيل: المخرجات بأسمائها ونسبها، والكميات
            تبقى في صفحة المشاريع لمن يفتحها */}
        <Projects t={t} canEdit={false} compact />
      </Sec>

      {hasScope(me.scopes, "changes") && (
        <Sec
          id="changes"
          title={t("طلبات التغيير", "Change requests")}
          extra={<MoreLink k="changes" scopes={me.scopes} onOpen={onOpenTab} />}
        >
          {/* موجزٌ لا صفحةً ثانية: المنصّة وخطُّ الأشهر. الجدول
              وأزرار الرفع في «مراجعة طلبات التغيير» وحدها */}
          <Changes
            t={t}
            mode="overview"
            canEdit={hasScope(me.scopes, "changes:upload")}
            canLink={hasScope(me.scopes, "changes:upload") || hasScope(me.scopes, "entities:edit")}
          />
        </Sec>
      )}

      {/* جودة ملاحظات الأداء — **تحت طلبات التغيير** بطلب صاحبة المنصة:
          مراجعةُ الملاحظات ومراجعةُ الطلبات عملٌ واحد متّصل.
          وخطُّ الأرباع يراه كل من يفتح «نظرة عامة»، والصفحة لأصحابها. */}
      <Sec
        id="notesq"
        title={t(SECTION_TITLE.notesq[0], SECTION_TITLE.notesq[1])}
        extra={<MoreLink k="notesq" scopes={me.scopes} onOpen={onOpenTab} />}
      >
        <NotesQBox t={t} />
      </Sec>


      {/* الخطة التشغيلية كبقيّة الأقسام: العنوان في رأس القسم و«المزيد
          من التفاصيل ›» بجانبه. كانت البطاقة تحمل عنوانها الخاص
          و«↩ اضغط للتفاصيل» فتبدو غريبةً بين أخواتها */}
      {hasScope(me.scopes, "opplan") && (
        <Sec
          id="opplan"
          title={t("الخطة التشغيلية", "Operational plan")}
          extra={<MoreLink k="opplan" scopes={me.scopes} onOpen={onOpenTab} />}
        >
          <OpPlanCard t={t} />
        </Sec>
      )}

      {/* «الأداء العام» ومسارات القطاعات أُزيلت كلها — صفحة «نظرة عامة»
          صارت تبدأ بحالة المؤشرات وتنتهي بملخّصات الأقسام */}

    </div>
  );
}

function DetailHead() {
  const { t } = useT();
  return (
    <>
      <th className="mini">{t("مستهدف", "Target")}</th>
      <th className="mini">{t("منجز", "Done")}</th>
      <th className="mini">{t("الإنجاز", "%")}</th>
      <th className="mini">{t("آخر تحديث", "Last update")}</th>
    </>
  );
}

function DetailCells({
  target,
  actual,
  pct,
  updated,
  bg,
  color,
}: {
  target: string;
  actual: string;
  pct: string;
  updated: string;
  bg: string;
  color: string;
}) {
  return (
    <>
      <td className="mini">{target}</td>
      <td className="mini">{actual}</td>
      <td className="mini" style={{ background: bg, color, fontWeight: 700 }}>
        {pct}
      </td>
      <td className="mini muted">{updated || "—"}</td>
    </>
  );
}

function IndicatorModal({
  indicator,
  sectors,
  latest,
  scopeQ,
  bands,
  refData,
  onClose,
}: {
  indicator: Indicator & { num: number };
  sectors: Sector[];
  latest: Map<string, Measurement>;
  scopeQ: number | null;
  bands: Band[];
  refData: RefData;
  onClose: () => void;
}) {
  const { t } = useT();
  const link = indSection(indicator.name);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 920 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>KPI {indicator.num}</div>
            <h3 style={{ margin: "4px 0 0" }}>{indicator.name}</h3>
            <div className="muted" style={{ fontSize: 13 }}>
              {t("المنجز مقابل المستهدف لكل قطاع", "Done vs target per sector")} ·{" "}
              {indicator.unit === "percent" ? t("نسبة %", "percent %") : t("عدد", "number")}
            </div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            {t("إغلاق", "Close")}
          </button>
        </div>

        {link ? (
          <SplitRows
            section={link.section}
            page={link.page}
            indicator={indicator}
            sectors={sectors}
            latest={latest}
            scopeQ={scopeQ}
            bands={bands}
            refData={refData}
          />
        ) : (
          <ManualRows
            indicator={indicator}
            sectors={sectors}
            latest={latest}
            scopeQ={scopeQ}
            bands={bands}
            refData={refData}
          />
        )}
      </div>
    </div>
  );
}

/* الصفوف كما كانت: من «القياسات» المُدخَلة يدوياً */
function ManualRows({
  indicator, sectors, latest, scopeQ, bands, refData,
}: {
  indicator: Indicator & { num: number };
  sectors: Sector[];
  latest: Map<string, Measurement>;
  scopeQ: number | null;
  bands: Band[];
  refData: RefData;
}) {
  const { t, lang } = useT();
  return (
    <div className="sector-detail" style={{ overflowX: "auto", marginTop: 16, padding: 0 }}>
      <table className="detail-table">
        <thead>
          <tr className="sub-head">
            <th className="ind-col">{t("القطاع", "Sector")}</th>
            <DetailHead />
          </tr>
        </thead>
        <tbody>
          {sectors.map((s) => {
            const key = tkey(s.id, indicator.id);
            const m = latest.get(key);
            const tgt = tgtForScope(refData, key, scopeQ);
            const r = evaluate(m?.actual, tgt, bands);
            return (
              <tr key={s.id}>
                <td className="ind-col">{s.name}</td>
                <DetailCells
                  target={fmtValue(tgt, indicator.unit)}
                  actual={fmtValue(m?.actual, indicator.unit)}
                  pct={r.achievement != null ? `${Math.round(r.achievement)}%` : "—"}
                  updated={fmtDate(m?.updatedAt, lang)}
                  bg={r.bg}
                  color={r.color}
                />
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ============================================================
   صفوف المؤشر المرتبط بصفحة — تُشتقّ منها لا من «القياسات»
   ------------------------------------------------------------
   بطاقةُ المؤشر تقرأ صفحة القسم أصلاً، فبقاءُ النافذة على الإدخال
   اليدوي كان يُظهر رقمين متناقضين للمؤشر الواحد. وما لا يُشتقّ
   (الاستراتيجيات الوطنية نسبةٌ لا عدد) يرجع إلى الجدول اليدوي.
   ============================================================ */
function SplitRows({
  section, page, indicator, sectors, latest, scopeQ, bands, refData,
}: {
  section: SectionKey;
  page: string;
  indicator: Indicator & { num: number };
  sectors: Sector[];
  latest: Map<string, Measurement>;
  scopeQ: number | null;
  bands: Band[];
  refData: RefData;
}) {
  const { t, lang } = useT();
  const { items, loaded } = useItems(section);
  const split = useMemo(() => (loaded ? sectionSplit(section, items) : null), [loaded, section, items]);

  if (!loaded) return <div className="empty" style={{ marginTop: 16 }}>{t("جارٍ التحميل...", "Loading...")}</div>;
  if (!split)
    return (
      <ManualRows
        indicator={indicator}
        sectors={sectors}
        latest={latest}
        scopeQ={scopeQ}
        bands={bands}
        refData={refData}
      />
    );

  /* قطاعاتُ المرجع أولاً، ثم أي قطاعٍ ورد في الصفحة وليس فيها */
  const known = new Set(sectors.map((s) => secKey(s.name)));
  const extra = split.bySector
    ? Object.keys(split.bySector).filter((k) => k && !known.has(k))
    : [];
  const upd = fmtDate(split.updated, lang);

  return (
    <>
      <div className="sector-detail" style={{ overflowX: "auto", marginTop: 16, padding: 0 }}>
        <table className="detail-table">
          <thead>
            <tr className="sub-head">
              <th className="ind-col">{t("القطاع", "Sector")}</th>
              <DetailHead />
            </tr>
          </thead>
          <tbody>
            {split.bySector ? (
              [...sectors.map((s) => ({ id: s.id, name: s.name, k: secKey(s.name) })),
               ...extra.map((k) => ({ id: `x-${k}`, name: k, k }))].map((s) => {
                const done = split.bySector?.[s.k] ?? 0;
                const tgt = tgtForScope(refData, tkey(s.id, indicator.id), scopeQ);
                const r = evaluate(done, tgt, bands);
                return (
                  <tr key={s.id}>
                    <td className="ind-col">{s.name}</td>
                    <DetailCells
                      target={fmtValue(tgt, indicator.unit)}
                      actual={fmtValue(done, indicator.unit)}
                      pct={r.achievement != null ? `${Math.round(r.achievement)}%` : "—"}
                      updated={done ? upd : ""}
                      bg={r.bg}
                      color={r.color}
                    />
                  </tr>
                );
              })
            ) : (
              <tr>
                <td className="ind-col">{t("كل القطاعات", "All sectors")}</td>
                {(() => {
                  const tgts = sectors
                    .map((s) => tgtForScope(refData, tkey(s.id, indicator.id), scopeQ))
                    .filter((x): x is number => !!x && x > 0);
                  const tgt = tgts.length ? tgts.reduce((a, b) => a + b, 0) : null;
                  const r = evaluate(split.total, tgt, bands);
                  return (
                    <DetailCells
                      target={fmtValue(tgt, indicator.unit)}
                      actual={fmtValue(split.total, indicator.unit)}
                      pct={r.achievement != null ? `${Math.round(r.achievement)}%` : "—"}
                      updated={upd}
                      bg={r.bg}
                      color={r.color}
                    />
                  );
                })()}
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="kpi-src">
        <b>
          {t(
            `المصدر: صفحة «${page}» — ${split.total} ${split.unitLabel[0]}`,
            `Source: ${page} — ${split.total} ${split.unitLabel[1]}`,
          )}
        </b>
        {split.names.length > 0 && (
          <span>{split.names.slice(0, 12).join(" · ")}{split.names.length > 12 ? " …" : ""}</span>
        )}
        <em>
          {t(
            "هذا الرقم يُحسب من الصفحة مباشرة، فتحديثها يغيّره — ولا يُدخَل في «القياسات».",
            "Computed from the page.",
          )}
        </em>
      </div>
    </>
  );
}

/* ============ إدخال البيانات ============ */
function DataEntry({ me, refData, reload }: { me: Me; refData: RefData; reload: () => void }) {
  const { t, lang } = useT();
  const sectors = visibleSectors(me, refData);
  const indicators = activeIndicators(refData);
  const bands = refData.statuses;
  const [sectorId, setSectorId] = useState(sectors[0]?.id || "");
  const [vals, setVals] = useState<Record<string, string>>({}); // المنجز فقط
  const [updated, setUpdated] = useState<Record<string, string>>({}); // آخر تحديث لكل مؤشر
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  const targetOf = (indId: string): number | null => tgtAnnual(refData, tkey(sectorId, indId));

  const loadVals = useCallback(async () => {
    if (!sectorId) {
      setVals({});
      setUpdated({});
      return;
    }
    const d = await apiFetch(`/api/measurements?sectorId=${sectorId}`).then((r) => r.json());
    // أحدث قيمة لكل مؤشر (بغضّ النظر عن الفترة)
    const byInd = new Map<string, Measurement>();
    for (const m of (d.measurements || []) as Measurement[]) {
      const prev = byInd.get(m.indicatorId);
      if (!prev || (m.updatedAt || "") > (prev.updatedAt || "")) byInd.set(m.indicatorId, m);
    }
    const map: Record<string, string> = {};
    const upd: Record<string, string> = {};
    for (const [iid, m] of byInd) {
      map[iid] = m.actual != null ? String(m.actual) : "";
      upd[iid] = m.updatedAt || "";
    }
    setVals(map);
    setUpdated(upd);
  }, [sectorId]);

  useEffect(() => {
    loadVals();
  }, [loadVals]);

  function setVal(indId: string, v: string) {
    setVals((s) => ({ ...s, [indId]: v }));
  }

  // فترة واحدة ثابتة تُخزَّن فيها القيم الحالية (تُنشأ مرة واحدة إن لم توجد)
  async function ensureCurrentPeriodId(): Promise<string> {
    if (refData.periods.length > 0) return refData.periods[0].id;
    const res = await apiFetch("/api/periods", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: "التحديث" }),
    });
    const d = await res.json();
    if (!res.ok || !d.period) throw new Error(d.error || "تعذّر التهيئة");
    return d.period.id as string;
  }

  async function save() {
    setErr("");
    setMsg("");
    setLoading(true);
    try {
      const pid = await ensureCurrentPeriodId();
      /* المنجز = القيمة المُدخَلة مباشرةً (المستهدف ثابت من شاشة
         المستهدفات). والمؤشر الذي له صفحة تحسبه لا يُكتب له شيء:
         رقمه يُقرأ من صفحته، فكتابته هنا تُنشئ رقماً ثانياً مهملاً
         — وهو أصل اختلاف بطاقة المؤشر عن نافذته. */
      const items = indicators.filter((ind) => !indSection(ind.name)).map((ind) => ({
        sectorId,
        indicatorId: ind.id,
        periodId: pid,
        target: targetOf(ind.id) ?? "",
        actual: vals[ind.id] ?? "",
      }));
      const res = await apiFetch("/api/measurements", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      const data = await res.json();
      if (!res.ok) setErr(data.error || "تعذّر الحفظ");
      else {
        setMsg("تم الحفظ بنجاح ✓");
        reload();
        loadVals();
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "تعذّر الحفظ");
    } finally {
      setLoading(false);
    }
  }

  if (sectors.length === 0) {
    return (
      <div className="empty">
        {t(
          "لم تُسنَد إليك أي قطاعات حتى الآن. يُرجى التواصل مع مدير الإدارة لإسناد القطاعات.",
          "No sectors have been assigned to you yet. Please contact the administrator."
        )}
      </div>
    );
  }

  return (
    <div className="card">
      <h2 className="section-title">{t("إدخال المنجَز", "Data Entry")}</h2>
      <p className="muted" style={{ marginTop: -8, marginBottom: 14 }}>
        {t(
          "يُرجى تحديد القطاع، ثم إدخال القيمة الإجمالية المنجَزة لكل مؤشر (القيمة التراكمية الحالية تُدخَل كرقم مباشر). علمًا بأن المستهدف يُضبط من تبويب «المستهدفات» ويبقى ثابتًا.",
          "Select the sector, then enter the total achieved value for each KPI (enter the current cumulative value directly as a number). The target is set in the Targets tab and remains fixed."
        )}
      </p>
      <div className="row" style={{ marginBottom: 18 }}>
        <div>
          <label>{t("القطاع", "Sector")}</label>
          <select value={sectorId} onChange={(e) => setSectorId(e.target.value)}>
            {sectors.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {err && <div className="alert alert-error">{err}</div>}
      {msg && <div className="alert alert-success">{msg}</div>}

      <div className="entry-cards">
        {indicators.map((ind, i) => {
          const tgt = targetOf(ind.id);
          const link = indSection(ind.name);
          const av = link ? "" : vals[ind.id] ?? "";
          const r = evaluate(av === "" ? null : Number(av), tgt, bands);
          return (
            <div className="entry-card" key={ind.id}>
              <div className="ec-title">
                <span className="ec-num">KPI {i + 1}</span>
                {ind.name}
              </div>
              {link && (
                <div className="ec-derived">
                  {t(
                    `يُحسب تلقائياً من صفحة «${link.page}» — لا يُدخَل هنا. حدِّث الصفحة يتحدّث المؤشر.`,
                    `Computed from ${link.page} — not entered here.`,
                  )}
                </div>
              )}
              <div className="ec-boxes">
                <div className="ec-box">
                  <label>{t("المستهدف (ثابت)", "Target (fixed)")}</label>
                  <input
                    type="number"
                    value={tgt != null ? String(tgt) : ""}
                    placeholder="—"
                    disabled
                    title={t("يُضبط من تبويب المستهدفات", "Set from the Targets tab")}
                    readOnly
                  />
                </div>
                <div className="ec-box">
                  <label>{t("المنجز (القيمة التراكمية)", "Done (cumulative value)")}</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    placeholder={link ? t("من الصفحة", "from page") : "—"}
                    value={av}
                    disabled={!!link}
                    readOnly={!!link}
                    onChange={(e) => setVal(ind.id, e.target.value)}
                  />
                </div>
              </div>
              <div className="ec-status">
                <span className="badge" style={{ background: r.bg, color: r.color }}>
                  {link
                    ? t("من الصفحة", "From page")
                    : r.achievement != null
                      ? `${Math.round(r.achievement)}% · ${r.label}`
                      : t("لم يُعبّأ", "Not filled")}
                </span>
                {!link && updated[ind.id] && (
                  <span className="muted" style={{ fontSize: 11, marginInlineStart: 8 }}>
                    {t("آخر تحديث:", "Last update:")} {fmtDate(updated[ind.id], lang)}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 18 }}>
        <button className="btn" onClick={save} disabled={loading}>
          {loading ? t("جارٍ الحفظ...", "Saving...") : t("حفظ", "Save")}
        </button>
      </div>
    </div>
  );
}

/* ============ قسم إدخال البيانات (مع تبويبات الإدارة) ============ */
function EntrySection({ me, refData, reload }: { me: Me; refData: RefData; reload: () => void }) {
  const { t } = useT();
  const isAdmin = me.role === "admin";
  const [sub, setSub] = useState<"entry" | "indicators" | "targets" | "thresholds">("entry");
  return (
    <div>
      {isAdmin && (
        <div className="tabs" style={{ marginBottom: 16 }}>
          <button className={`tab ${sub === "entry" ? "active" : ""}`} onClick={() => setSub("entry")}>
            {t("الإدخال", "Entry")}
          </button>
          <button className={`tab ${sub === "indicators" ? "active" : ""}`} onClick={() => setSub("indicators")}>
            {t("المؤشرات", "KPIs")}
          </button>
          <button className={`tab ${sub === "targets" ? "active" : ""}`} onClick={() => setSub("targets")}>
            {t("المستهدفات", "Targets")}
          </button>
          <button className={`tab ${sub === "thresholds" ? "active" : ""}`} onClick={() => setSub("thresholds")}>
            {t("عتبات الحالة", "Status Bands")}
          </button>
        </div>
      )}
      {sub === "entry" && <DataEntry me={me} refData={refData} reload={reload} />}
      {sub === "indicators" && isAdmin && <IndicatorsManager refData={refData} reload={reload} />}
      {sub === "targets" && isAdmin && <TargetsManager refData={refData} reload={reload} />}
      {sub === "thresholds" && isAdmin && <StatusBandsManager refData={refData} reload={reload} />}
    </div>
  );
}

/* ============ المستهدفات (سنوي / ربعي) ============ */
const QUARTER_LABELS = ["Q1", "Q2", "Q3", "Q4"];
function TargetsManager({ refData, reload }: { refData: RefData; reload: () => void }) {
  const { t } = useT();
  const sectors = refData.sectors;
  const indicators = refData.indicators;
  const [mode, setMode] = useState<"annual" | "quarterly">(refData.targetMode);
  // القيم السنوية
  const [aVals, setAVals] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const [k, v] of Object.entries(refData.targets || {})) {
      init[k] = Array.isArray(v) ? String(v.reduce((a, b) => a + (Number(b) || 0), 0)) : String(v);
    }
    return init;
  });
  // القيم الربعية [ر1..ر4]
  const [qVals, setQVals] = useState<Record<string, string[]>>(() => {
    const init: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(refData.targets || {})) {
      init[k] = Array.isArray(v) ? v.map((x) => String(x)) : [String(v), "", "", ""];
    }
    return init;
  });
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  const setA = (key: string, v: string) => setAVals((s) => ({ ...s, [key]: v }));
  const setQ = (key: string, qi: number, v: string) =>
    setQVals((s) => {
      const cur = s[key] ? [...s[key]] : ["", "", "", ""];
      cur[qi] = v;
      return { ...s, [key]: cur };
    });

  async function save() {
    setMsg("");
    setErr("");
    setLoading(true);
    try {
      const targets: Record<string, number | number[]> = {};
      for (const s of sectors)
        for (const ind of indicators) {
          const key = tkey(s.id, ind.id);
          if (mode === "annual") {
            const n = Number(aVals[key]);
            if (aVals[key] && Number.isFinite(n) && n > 0) targets[key] = n;
          } else {
            const arr = (qVals[key] || ["", "", "", ""]).map((x) => Number(x) || 0);
            if (arr.some((x) => x > 0)) targets[key] = arr;
          }
        }
      await apiFetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetMode: mode }),
      });
      const res = await apiFetch("/api/targets", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targets }),
      });
      const d = await res.json();
      if (!res.ok) setErr(d.error || "تعذّر الحفظ");
      else {
        setMsg("تم حفظ المستهدفات ✓");
        reload();
      }
    } finally {
      setLoading(false);
    }
  }

  if (sectors.length === 0 || indicators.length === 0) {
    return (
      <div className="empty">
        {t("يُرجى إضافة القطاعات والمؤشرات أولًا، ثم ضبط المستهدفات.", "Please add sectors and KPIs first, then set targets.")}
      </div>
    );
  }

  return (
    <div className="card">
      <h2 className="section-title">{t("المستهدفات (عدد الجهات لكل قطاع × مؤشر)", "Targets (entities per sector × KPI)")}</h2>
      <p className="muted" style={{ marginTop: -8, marginBottom: 12 }}>
        {t(
          "يُرجى تحديد نوع المستهدف: سنوي (قيمة واحدة للسنة كاملة) أو ربعي (قيمة مستقلة لكل ربع).",
          "Choose the target type: Annual (one value for the whole year) or Quarterly (a separate value per quarter)."
        )}
      </p>
      <div className="mode-toggle" style={{ marginBottom: 14 }}>
        <button className={mode === "annual" ? "on" : ""} onClick={() => setMode("annual")}>
          {t("سنوي", "Annual")}
        </button>
        <button className={mode === "quarterly" ? "on" : ""} onClick={() => setMode("quarterly")}>
          {t("ربعي", "Quarterly")}
        </button>
      </div>
      {err && <div className="alert alert-error">{err}</div>}
      {msg && <div className="alert alert-success">{msg}</div>}

      {mode === "annual" ? (
        <div style={{ overflowX: "auto" }}>
          <table className="matrix">
            <thead>
              <tr>
                <th style={{ textAlign: "right", minWidth: 200 }}>{t("المؤشر", "KPI")}</th>
                {sectors.map((s) => (
                  <th key={s.id}>{s.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {indicators.map((ind, i) => (
                <tr key={ind.id}>
                  <td style={{ textAlign: "right" }}>
                    <span className="muted">KPI {i + 1}</span> · {ind.name}
                  </td>
                  {sectors.map((s) => (
                    <td key={s.id}>
                      <input
                        type="number"
                        min="0"
                        style={{ width: 80, textAlign: "center" }}
                        value={aVals[tkey(s.id, ind.id)] ?? ""}
                        onChange={(e) => setA(tkey(s.id, ind.id), e.target.value)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="q-cards">
          {indicators.map((ind, i) => (
            <div className="card" key={ind.id} style={{ overflowX: "auto", marginBottom: 12 }}>
              <div className="ec-title" style={{ minHeight: "auto", marginBottom: 8 }}>
                <span className="ec-num">KPI {i + 1}</span>
                {ind.name}
              </div>
              <table className="matrix">
                <thead>
                  <tr>
                    <th style={{ textAlign: "right", minWidth: 140 }}>{t("القطاع", "Sector")}</th>
                    {QUARTER_LABELS.map((q) => (
                      <th key={q}>{q}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sectors.map((s) => (
                    <tr key={s.id}>
                      <td style={{ textAlign: "right" }}>{s.name}</td>
                      {QUARTER_LABELS.map((_, qi) => (
                        <td key={qi}>
                          <input
                            type="number"
                            min="0"
                            style={{ width: 64, textAlign: "center" }}
                            value={(qVals[tkey(s.id, ind.id)] || [])[qi] ?? ""}
                            onChange={(e) => setQ(tkey(s.id, ind.id), qi, e.target.value)}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      <div style={{ marginTop: 16 }}>
        <button className="btn" onClick={save} disabled={loading}>
          {loading ? t("جارٍ الحفظ...", "Saving...") : t("حفظ المستهدفات", "Save Targets")}
        </button>
      </div>
    </div>
  );
}

function StatusBandsManager({ refData, reload }: { refData: RefData; reload: () => void }) {
  const { t } = useT();
  const [list, setList] = useState<Band[]>(() =>
    (refData.statuses.length ? refData.statuses : DEFAULT_BANDS).map((b) => ({ ...b }))
  );
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  function upd(i: number, patch: Partial<Band>) {
    setList((s) => s.map((b, idx) => (idx === i ? { ...b, ...patch } : b)));
  }
  function add() {
    const last = list[list.length - 1];
    setList((s) => [...s, { label: "حالة جديدة", color: "#3b82f6", from: last ? last.from + 10 : 0 }]);
  }
  function remove(i: number) {
    setList((s) => s.filter((_, idx) => idx !== i));
  }

  async function save() {
    setMsg("");
    setErr("");
    const statuses = list
      .filter((b) => b.label.trim())
      .map((b) => ({ label: b.label.trim(), color: b.color, from: Number(b.from) || 0 }));
    if (statuses.length === 0) {
      setErr("أضف حالة واحدة على الأقل");
      return;
    }
    const res = await apiFetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ statuses }),
    });
    const d = await res.json();
    if (!res.ok) setErr(d.error || "تعذّر الحفظ");
    else {
      setMsg("تم حفظ الحالات ✓");
      reload();
    }
  }

  const sorted = [...list].sort((a, b) => a.from - b.from);

  return (
    <div className="card">
      <h2 className="section-title">{t("حالات الأداء (الألوان والنِّسَب)", "Performance Statuses (colors & thresholds)")}</h2>
      <p className="muted" style={{ marginTop: -8, marginBottom: 16 }}>
        {t(
          "تُحدَّد لكل حالة تسمية ولون ونسبة البداية. ويُصنَّف كل مؤشر ضمن أعلى حالة تكون نسبة بدايتها مساويةً لنسبة الإنجاز المحقَّقة أو أقل منها.",
          "Each status has a label, color, and starting percentage. Every KPI is classified under the highest status whose starting percentage is less than or equal to the achieved percentage."
        )}
      </p>
      {err && <div className="alert alert-error">{err}</div>}
      {msg && <div className="alert alert-success">{msg}</div>}

      {list.map((b, i) => (
        <div key={i} className="band-row">
          <input
            type="color"
            className="band-color"
            value={/^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color : "#3b82f6"}
            onChange={(e) => upd(i, { color: e.target.value })}
            title={t("اللون", "Color")}
          />
          <input
            className="band-label"
            placeholder={t("اسم الحالة", "Status name")}
            value={b.label}
            onChange={(e) => upd(i, { label: e.target.value })}
          />
          <div className="band-from">
            <span className="muted">{t("من %", "from %")}</span>
            <input
              type="number"
              min="0"
              value={String(b.from)}
              onChange={(e) => upd(i, { from: Number(e.target.value) })}
            />
          </div>
          <button className="btn btn-danger btn-sm" onClick={() => remove(i)}>
            {t("حذف", "Delete")}
          </button>
        </div>
      ))}

      <div style={{ display: "flex", gap: 10, marginTop: 12, flexWrap: "wrap" }}>
        <button className="btn btn-ghost" onClick={add}>
          + {t("إضافة حالة", "Add status")}
        </button>
        <button className="btn" onClick={save}>
          {t("حفظ الحالات", "Save Statuses")}
        </button>
      </div>

      <div className="muted" style={{ marginTop: 14, fontSize: 12 }}>
        {t("معاينة:", "Preview:")}{" "}
        {sorted.map((b, i) => (
          <span
            key={i}
            style={{
              background: tint(b.color),
              color: b.color,
              padding: "3px 10px",
              borderRadius: 8,
              fontWeight: 700,
              marginInlineEnd: 6,
              display: "inline-block",
            }}
          >
            {b.label} ≥ {b.from}%
          </span>
        ))}
      </div>
    </div>
  );
}

/* صفحة «التكاليف والمهام»: خياران على لوحة واحدة — والمحفوظ كله
   هنا، بينما «نظرة عامة» تعرض بنود الشهر وحدها */
function TasksPage({
  meId, isAdmin, indicators, t, canAsg, onlyMine, focusId, focusKind, onFocusDone,
}: {
  meId: string;
  isAdmin: boolean;
  indicators: { id: string; name: string }[];
  t: (ar: string, en: string) => string;
  canAsg: boolean;
  onlyMine: boolean;
  focusId: string | null;
  focusKind: "task" | "assignment";
  onFocusDone: () => void;
}) {
  const [kind, setKind] = useState<"task" | "assignment">(canAsg ? "assignment" : "task");
  /* فتحُ بندٍ بعينه من «آخر التحديثات» يفتح تبويبه لا التبويب الظاهر */
  useEffect(() => {
    if (focusId) setKind(focusKind);
  }, [focusId, focusKind]);
  return (
    <>
      {canAsg && (
        <div className="segs" style={{ marginBottom: 14 }}>
          <button className={`sg ${kind === "assignment" ? "on" : ""}`} onClick={() => setKind("assignment")}>
            {t("التكاليف", "Assignments")}
          </button>
          <button className={`sg ${kind === "task" ? "on" : ""}`} onClick={() => setKind("task")}>
            {t("المهام", "Tasks")}
          </button>
        </div>
      )}
      <Tasks
        key={kind}
        meId={meId}
        isAdmin={isAdmin}
        indicators={indicators}
        t={t}
        kind={kind}
        /* التكاليف واردة للمركز لا مهامَ أشخاص: من يملك صلاحيتها
           يراها كلها. والمهام تبقى لصاحبها ولمن أسندها */
        onlyMine={kind === "task" && onlyMine}
        focusId={focusId && kind === focusKind ? focusId : null}
        onFocusDone={onFocusDone}
      />
    </>
  );
}

function SectorsManager({ refData, reload }: { refData: RefData; reload: () => void }) {
  const { t } = useT();
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  async function add() {
    setErr("");
    const res = await apiFetch("/api/sectors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const d = await res.json();
    if (!res.ok) setErr(d.error || "خطأ");
    else {
      setName("");
      reload();
    }
  }
  async function rename(id: string, current: string) {
    const v = prompt("اسم القطاع الجديد:", current);
    if (v && v.trim()) {
      await apiFetch(`/api/sectors/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: v }),
      });
      reload();
    }
  }
  async function remove(id: string) {
    if (!confirm("حذف القطاع سيحذف قياساته. متابعة؟")) return;
    await apiFetch(`/api/sectors/${id}`, { method: "DELETE" });
    reload();
  }
  return (
    <div className="card">
      <h2 className="section-title">{t("القطاعات", "Sectors")} ({refData.sectors.length}/7)</h2>
      {err && <div className="alert alert-error">{err}</div>}
      <div className="row" style={{ marginBottom: 16 }}>
        <input placeholder={t("اسم القطاع", "Sector name")} value={name} onChange={(e) => setName(e.target.value)} />
        <div style={{ flex: "0 0 auto" }}>
          <button className="btn" onClick={add} disabled={refData.sectors.length >= 7}>
            {t("إضافة قطاع", "Add sector")}
          </button>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th>{t("القطاع", "Sector")}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {refData.sectors.map((s) => (
            <tr key={s.id}>
              <td>{s.name}</td>
              <td>
                <div style={{ display: "flex", gap: 6 }}>
                  <button className="btn btn-ghost btn-sm" onClick={() => rename(s.id, s.name)}>
                    {t("تعديل", "Edit")}
                  </button>
                  <button className="btn btn-danger btn-sm" onClick={() => remove(s.id)}>
                    {t("حذف", "Delete")}
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface EditableInd {
  id: string;
  name: string;
  unit: Unit;
  active: boolean;
}
function IndicatorsManager({ refData, reload }: { refData: RefData; reload: () => void }) {
  const { t } = useT();
  const [list, setList] = useState<EditableInd[]>(
    refData.indicators.map((i) => ({ id: i.id, name: i.name, unit: i.unit, active: i.active }))
  );
  const [msg, setMsg] = useState("");

  function upd(i: number, patch: Partial<EditableInd>) {
    setList((s) => s.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));
  }
  function addInd() {
    setList((s) => [...s, { id: "", name: "", unit: "percent", active: true }]);
  }
  function removeInd(i: number) {
    setList((s) => s.filter((_, idx) => idx !== i));
  }
  async function save() {
    setMsg("");
    const res = await apiFetch("/api/indicators", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ indicators: list.filter((x) => x.name.trim()) }),
    });
    if (res.ok) {
      setMsg("تم حفظ المؤشرات ✓");
      reload();
    }
  }
  return (
    <div className="card">
      <h2 className="section-title">{t("المؤشرات", "KPIs")} ({list.length})</h2>
      <p className="muted" style={{ marginTop: -8, marginBottom: 16 }}>
        {t(
          'يمكن إضافة المؤشرات أو تعديلها أو حذفها. تُختار "عدد" للمؤشرات الرقمية و"نسبة" للمؤشرات المئوية.',
          'You can add, edit, or delete KPIs. Choose "number" for numeric KPIs and "percent" for percentage KPIs.'
        )}
      </p>
      {msg && <div className="alert alert-success">{msg}</div>}
      {list.map((ind, i) => (
        <div key={i} className="field-row">
          <span className="muted" style={{ flex: "0 0 46px" }}>
            KPI {i + 1}
          </span>
          <input placeholder={t("اسم المؤشر", "KPI name")} value={ind.name} onChange={(e) => upd(i, { name: e.target.value })} />
          <select
            value={ind.unit}
            onChange={(e) => upd(i, { unit: e.target.value as Unit })}
            style={{ flex: "0 0 110px" }}
          >
            <option value="percent">{t("نسبة %", "percent %")}</option>
            <option value="number">{t("عدد", "number")}</option>
          </select>
          <label className="checkbox-inline">
            <input type="checkbox" checked={ind.active} onChange={(e) => upd(i, { active: e.target.checked })} />
            {t("مُفعّل", "Active")}
          </label>
          <button className="btn btn-danger btn-sm" style={{ flex: "0 0 auto" }} onClick={() => removeInd(i)}>
            {t("حذف", "Delete")}
          </button>
        </div>
      ))}
      <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
        <button className="btn btn-ghost" onClick={addInd}>
          + {t("إضافة مؤشر", "Add KPI")}
        </button>
        <button className="btn" onClick={save}>
          {t("حفظ المؤشرات", "Save KPIs")}
        </button>
      </div>
    </div>
  );
}


/* ============ اختيار الصلاحيات ============ */
function ScopePicker({
  value,
  onChange,
  t,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  t: (ar: string, en: string) => string;
}) {
  const on = (k: string) => value.includes(k);
  const add = (v: string[], k: string) => (v.includes(k) ? v : [...v, k]);
  const rm = (v: string[], k: string) => v.filter((x) => x !== k);

  /* إطفاء الصفحة يُسقط تعديلها وتوسعتها معها — فلا تبقى صلاحية
     معلّقة على صفحة لا تُفتح */
  function toggleView(r: PageRow) {
    let v = [...value];
    if (on(r.view)) {
      v = rm(v, r.view);
      if (r.edit) v = rm(v, r.edit);
      if (r.extra) v = rm(v, r.extra.key);
    } else v = add(v, r.view);
    onChange(v);
  }
  function setLevel(r: PageRow, edit: boolean) {
    let v = add([...value], r.view);
    v = edit && r.edit ? add(v, r.edit) : r.edit ? rm(v, r.edit) : v;
    onChange(v);
  }
  function toggleExtra(r: PageRow) {
    if (!r.extra) return;
    onChange(on(r.extra.key) ? rm([...value], r.extra.key) : add(add([...value], r.view), r.extra.key));
  }

  const nPages = PAGE_ROWS.flatMap((g) => g.rows).filter((r) => on(r.view)).length;

  return (
    <div className="field" style={{ marginTop: 14 }}>
      <label>
        {t("الصلاحيات", "Permissions")}
        <span className="pm-n">
          {nPages} {t("صفحة", "pages")}
        </span>
      </label>
      <div className="sc-tools">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([...DEFAULT_SCOPES])}>
          {t("الافتراضي", "Default")}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([...ALL_SCOPES])}>
          {t("الكل", "All")}
        </button>
        {/* للاطّلاع الواسع بلا مفاتيح الإدارة: الصفحات والأقسام كلها
            عدا المستخدمين والهيكل وسجل النشاط */}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => onChange(ALL_SCOPES.filter((k) => !ADMIN_ONLY.includes(k)))}
        >
          {t("كل شيء عدا الإعدادات", "All but settings")}
        </button>
        {/* يرى كل شيء ولا يكتب شيئاً — لحسابٍ يراجع المنصة */}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => onChange([...READONLY_SCOPES])}
        >
          {t("اطّلاع فقط", "Read-only")}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([])}>
          {t("مسح", "None")}
        </button>
      </div>

      <div className="pm">
        {PAGE_ROWS.map((g) => (
          <div className="pm-g" key={g.title}>
            <div className="pm-gh">{g.title}</div>
            {g.rows.map((r) => {
              const open = on(r.view);
              const edits = !!r.edit && on(r.edit);
              return (
                <div className={`pm-r ${open ? "on" : ""}`} key={r.view}>
                  <label className="pm-c">
                    <input type="checkbox" checked={open} onChange={() => toggleView(r)} />
                    <span>
                      <b>{r.label}</b>
                      {r.note && <i>{r.note}</i>}
                    </span>
                  </label>

                  {open && r.edit && (
                    <div className="pm-seg" role="group" title={r.editLabel}>
                      <button type="button" className={edits ? "" : "on"} onClick={() => setLevel(r, false)}>
                        {t("مطّلع", "View")}
                      </button>
                      <button type="button" className={edits ? "on" : ""} onClick={() => setLevel(r, true)}>
                        {t("يعدّل", "Edit")}
                      </button>
                    </div>
                  )}

                  {open && r.extra && (
                    <label className="pm-x">
                      <input type="checkbox" checked={on(r.extra.key)} onChange={() => toggleExtra(r)} />
                      {r.extra.label}
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ============ المدراء والصلاحيات ============ */
interface UserRow {
  id: string;
  phone: string;
  username?: string;
  hasPassword?: boolean;
  name: string;
  role: Role;
  active: boolean;
  sectorIds: string[];
  scopes?: string[];
  /** مدير القطاع — يظهر أولاً في الهيكل التنظيمي */
  isLead?: boolean;
  jobTitle?: string;
  /** حسابٌ من خارج الإدارة: يدخل ولا يُعدّ من موظفيها */
  isExternal?: boolean;
}
/** الجوال جاهز للتفعيل: إمّا فارغ (يكتبه صاحبه) أو رقم مكتمل.
    ما بينهما — نصٌّ مثل «لم يُسجَّل» — يمنع التفعيل بلا أن يُفهم سببه. */
function phoneReady(v: string): boolean {
  const t = String(v || "").trim();
  if (!t) return true;
  return t.replace(/[^0-9]/g, "").length >= 9;
}

function UsersManager({ refData }: { refData: RefData }) {
  const { t } = useT();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("manager");
  const [sectorIds, setSectorIds] = useState<string[]>([]);
  const [scopes, setScopes] = useState<string[]>([...DEFAULT_SCOPES]);
  const [isLead, setIsLead] = useState(false);
  const [jobTitle, setJobTitle] = useState("");
  const [isExternal, setIsExternal] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    const d = await apiFetch("/api/users").then((r) => r.json());
    setUsers(d.users || []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  function toggleSector(id: string) {
    setSectorIds((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    const res = await apiFetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone,
        name,
        username,
        password,
        role,
        sectorIds,
        scopes,
        isLead,
        jobTitle,
        isExternal,
      }),
    });
    const d = await res.json();
    if (!res.ok) setErr(d.error || "خطأ");
    else {
      setMsg(`تمت إضافة ${d.user.name} ✓`);
      setPhone("");
      setName("");
      setUsername("");
      setPassword("");
      setRole("manager");
      setSectorIds([]);
      setScopes([...DEFAULT_SCOPES]);
      setIsLead(false);
      setJobTitle("");
      load();
    }
  }

  async function patch(id: string, body: object) {
    setErr("");
    setMsg("");
    const res = await apiFetch(`/api/users/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) setErr(d.error || "تعذّر الحفظ");
    load();
  }

  async function remove(u: UserRow) {
    if (!confirm(`حذف ${u.name}؟`)) return;
    const res = await apiFetch(`/api/users/${u.id}`, { method: "DELETE" });
    const d = await res.json();
    if (!res.ok) alert(d.error || "تعذّر الحذف");
    else load();
  }

  const term = q.trim().toLowerCase();
  const shown = term
    ? users.filter(
        (u) =>
          u.name.toLowerCase().includes(term) ||
          (u.username || "").toLowerCase().includes(term) ||
          u.phone.includes(term)
      )
    : users;

  const sectorNames = (ids: string[]) =>
    ids.map((id) => refData.sectors.find((s) => s.id === id)?.name).filter(Boolean).join("، ") || "—";

  /* الترتيب: مجموعة لكل قطاع، مديره أولاً ثم موظفوه بالأبجدية.
     ومن يتبع أكثر من قطاع يظهر تحت كلٍّ منها — فالقائمة تُقرأ
     كما يُقرأ الهيكل التنظيمي. */
  /* الترتيب: إدارة عمليات الأداء أولاً، ثم مجموعة لكل قطاع بمديره
     أولاً ثم موظفيه بالأبجدية — فتُقرأ كما يُقرأ الهيكل التنظيمي. */
  const groups = useMemo(() => {
    const byName = (a: UserRow, b: UserRow) =>
      Number(!!b.isLead) - Number(!!a.isLead) || a.name.localeCompare(b.name, "ar");
    const head = shown
      .filter((u) => !(u.sectorIds || []).some((id) => refData.sectors.some((s) => s.id === id)))
      .sort(byName);
    const out: { id: string; name: string; rows: UserRow[] }[] = [];
    if (head.length)
      out.push({
        id: "__dept",
        name: t("المدير التنفيذي لإدارة عمليات الأداء", "Executive Director — Performance Operations"),
        rows: head,
      });
    for (const sec of refData.sectors) {
      const rows = shown.filter((u) => (u.sectorIds || []).includes(sec.id)).sort(byName);
      if (rows.length) out.push({ id: sec.id, name: sec.name, rows });
    }
    return out;
  }, [shown, refData.sectors, t]);

  /* الطيّ في متصفح المستخدم وحده — القائمة تطول فيريح إغلاق ما لا يعنيه */
  const [shut, setShut] = useState<string[]>([]);
  const toggleGrp = (id: string) =>
    setShut((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));

  return (
    <div>
      <div className="card" style={{ marginBottom: 24 }}>
        <h2 className="section-title">{t("إضافة مستخدم", "Add User")}</h2>
        <p className="muted" style={{ marginTop: -8, marginBottom: 16 }}>
          {t(
            "يكفي الاسم واسم المستخدم والقطاع — والجوال وكلمة المرور والمسمّى الوظيفي يضعها هو عند أول دخول.",
            "Name, username and sector are enough — the rest is set at first sign-in."
          )}
        </p>
        {err && <div className="alert alert-error">{err}</div>}
        {msg && <div className="alert alert-success">{msg}</div>}
        <form onSubmit={add}>
          <div className="row">
            <div>
              <label>
                {t("رقم الجوال", "Phone number")}{" "}
                <span className="opt">{t("اختياري", "optional")}</span>
              </label>
              <input
                type="tel"
                inputMode="tel"
                placeholder={t("يكتبه هو عند التفعيل", "He types it at activation")}
                value={phone}
                dir="ltr"
                style={{ textAlign: "left" }}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
            <div>
              <label>{t("الاسم", "Name")}</label>
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <label>{t("اسم المستخدم", "Username")}</label>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                dir="ltr"
                style={{ textAlign: "left" }}
                autoComplete="off"
              />
            </div>
            <div style={{ flex: "0 0 170px" }}>
              <label>{t("المنصب", "Position")}</label>
              <select
                value={isLead ? "lead" : "member"}
                onChange={(e) => {
                  const lead = e.target.value === "lead";
                  setIsLead(lead);
                  // مدير القطاع يعدّل مستهدفات قطاعه افتراضياً
                  setScopes((sc) =>
                    lead ? [...new Set([...sc, "targets"])] : sc.filter((x) => x !== "targets")
                  );
                }}
              >
                <option value="member">{t("موظف في القطاع", "Team member")}</option>
                <option value="lead">{t("مدير القطاع", "Sector lead")}</option>
              </select>
            </div>
          </div>
          <div className="field" style={{ marginTop: 12 }}>
            <label>{t("القطاع", "Sector")}</label>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              {refData.sectors.map((s) => (
                <label key={s.id} className="checkbox-inline">
                  <input type="checkbox" checked={sectorIds.includes(s.id)} onChange={() => toggleSector(s.id)} />
                  {s.name}
                </label>
              ))}
            </div>
          </div>

          <div className="field" style={{ marginTop: 10 }}>
            <label className="checkbox-inline">
              <input type="checkbox" checked={isExternal} onChange={(e) => setIsExternal(e.target.checked)} />
              {t("من خارج الإدارة", "External")}
            </label>
            <p className="muted" style={{ margin: "4px 0 0", fontSize: 12 }}>
              {t(
                "يدخل بصلاحياته، ولا يُعدّ من موظفي الإدارة: لا يظهر في الهيكل التنظيمي ولا في قوائم الفريق ولا في ترتيب الاستشاريين.",
                "Signs in, but is not counted as a department employee.",
              )}
            </p>
          </div>

          <ScopePicker value={scopes} onChange={setScopes} t={t} />

          <button className="btn" style={{ marginTop: 12 }}>
            {t("إضافة", "Add")}
          </button>
        </form>
      </div>

      <div className="users-bar">
        <h2 className="section-title" style={{ margin: 0 }}>
          {t("المستخدمون", "Users")} ({shown.length}
          {shown.length !== users.length ? ` / ${users.length}` : ""})
        </h2>
        <input
          className="users-q"
          placeholder={t("بحث بالاسم أو اسم المستخدم…", "Search by name or username…")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <table className="users-tbl">
        <thead>
          <tr>
            <th>{t("الاسم", "Name")}</th>
            <th>{t("اسم المستخدم", "Username")}</th>
            <th>{t("الحساب", "Account")}</th>
            <th>{t("رقم الجوال", "Phone")}</th>
            <th>{t("القطاعات", "Sectors")}</th>
            <th>{t("الصلاحيات", "Permissions")}</th>
            <th>{t("الحالة", "Status")}</th>
            <th></th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.id}>
            <tr className="u-grp">
              <td colSpan={8}>
                <button type="button" onClick={() => toggleGrp(g.id)}>
                  <i className={shut.includes(g.id) ? "" : "open"}>▾</i>
                  {g.name}
                  <span>{g.rows.length}</span>
                </button>
              </td>
            </tr>
            {!shut.includes(g.id) &&
              g.rows.map((u) => (
              <tr key={u.id}>
                <td className="u-name">
                  {u.name}
                  {u.isLead && <span className="u-lead">{t("مدير قطاع", "Lead")}</span>}
                  {u.isExternal && <span className="u-ext">{t("من خارج الإدارة", "External")}</span>}
                  {u.jobTitle && <span className="u-job">{u.jobTitle}</span>}
                </td>
                <td dir="ltr" style={{ textAlign: "right" }} data-l={t("اسم المستخدم", "Username")}>
                  {u.username || <span className="muted">—</span>}
                </td>
                <td data-l={t("الحساب", "Account")}>
                  {u.hasPassword ? (
                    <span className="badge badge-manager">{t("مفعّل", "Active")}</span>
                  ) : (
                    <span className="badge badge-off">{t("بانتظار التفعيل", "Awaiting setup")}</span>
                  )}
                </td>
                <td dir="ltr" style={{ textAlign: "right" }} data-l={t("رقم الجوال", "Phone")}>
                  {u.phone}
                </td>
                <td data-l={t("القطاعات", "Sectors")}>{sectorNames(u.sectorIds)}</td>
                <td data-l={t("الصلاحيات", "Permissions")}>
                  {(u.scopes || []).length === 0 ? (
                    <span className="muted">—</span>
                  ) : (
                    <span className="sc-chips">
                      {(u.scopes || []).map((k) => (
                        <span className="sc-chip" key={k}>
                          {scopeLabel(k)}
                        </span>
                      ))}
                    </span>
                  )}
                </td>
                <td data-l={t("الحالة", "Status")}>
                  {u.active ? (
                    <span className="badge badge-manager">{t("نشط", "Active")}</span>
                  ) : (
                    <span className="badge badge-off">{t("موقوف", "Disabled")}</span>
                  )}
                </td>
                <td>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button className="btn btn-sm" onClick={() => setEditing(u)}>
                      {t("تعديل الصلاحيات", "Edit access")}
                    </button>
                    <button className="btn btn-danger btn-sm" onClick={() => remove(u)}>
                      {t("حذف", "Delete")}
                    </button>
                  </div>
                </td>
              </tr>
              ))}
          </tbody>
        ))}
      </table>

      {editing && (
        <EditUserModal
          user={editing}
          sectors={refData.sectors}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

/* ============ تعديل صلاحيات مستخدم ============ */
function EditUserModal({
  user,
  sectors,
  onClose,
  onSaved,
}: {
  user: UserRow;
  sectors: Sector[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useT();
  const [name, setName] = useState(user.name);
  const [username, setUsername] = useState(user.username || "");
  const [role, setRole] = useState<Role>(user.role);
  const [ids, setIds] = useState<string[]>(user.sectorIds || []);
  const [active, setActive] = useState(user.active);
  const [scopes, setScopes] = useState<string[]>(user.scopes || []);
  const [isLead, setIsLead] = useState(user.isLead === true);
  const [jobTitle, setJobTitle] = useState(user.jobTitle || "");
  const [isExternal, setIsExternal] = useState(user.isExternal === true);
  /* الجوال كان يُكتب عند إنشاء الحساب وحده، فمن نسي كلمته ولا جوال
     له تعذّرت استعادته ولا سبيل لتصحيحه من الواجهة */
  const [phone, setPhone] = useState(user.phone || "");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  function toggle(id: string) {
    setIds((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  async function send(body: object, okMsg: string): Promise<boolean> {
    setBusy(true);
    setErr("");
    setMsg("");
    const res = await apiFetch(`/api/users/${user.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setErr(d.error || t("تعذّر الحفظ", "Could not save"));
      return false;
    }
    setMsg(okMsg);
    return true;
  }

  async function save() {
    const ok = await send(
      {
        name,
        username,
        role,
        sectorIds: ids,
        active,
        scopes,
        isLead,
        jobTitle,
        isExternal,
        phone,
        password: pw || undefined,
      },
      t("حُفظ ✓", "Saved ✓")
    );
    if (ok) onSaved();
  }

  // إعادة التعيين تمسح كلمة المرور فيعود الحساب «بانتظار التفعيل»،
  // ويختار صاحبه كلمة جديدة بنفسه من شاشة الدخول — فلا تمرّ كلمة مرور بأحد غيره.
  async function resetPassword() {
    if (
      !window.confirm(
        t(
          "إعادة تعيين كلمة المرور؟ سيختار صاحب الحساب كلمة جديدة بنفسه عند أول دخول.",
          "Reset the password? The account owner will choose a new one at next sign-in."
        )
      )
    )
      return;
    if (await send({ clearPassword: true }, t("أُعيد التعيين ✓", "Reset ✓"))) onSaved();
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal task-modal" onClick={(e) => e.stopPropagation()}>
        <div className="m-h">
          <h3>
            {t("تعديل الصلاحيات", "Edit access")} — {user.name}
          </h3>
          <button className="mx" onClick={onClose} aria-label="close">
            ✕
          </button>
        </div>
        <div className="m-b">
          {err && <div className="alert alert-error">{err}</div>}
          {msg && <div className="alert alert-success">{msg}</div>}

          <label>{t("الاسم الظاهر في الحساب", "Display name")}</label>
          <input value={name} onChange={(e) => setName(e.target.value)} />

          <label>{t("اسم المستخدم", "Username")}</label>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            dir="ltr"
            style={{ textAlign: "left" }}
            autoComplete="off"
          />

          <label>
            {t("المسمّى الوظيفي", "Job title")} <span className="opt">{t("اختياري", "optional")}</span>
          </label>
          <input
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
            placeholder={t("مثال: أخصائي قياس أداء", "e.g. Performance Analyst")}
          />

          <label className="checkbox-inline" style={{ marginTop: 10 }}>
            <input type="checkbox" checked={isExternal} onChange={(e) => setIsExternal(e.target.checked)} />
            {t("من خارج الإدارة", "External")}
          </label>

          <label>{t("المنصب", "Position")}</label>
          <select
            value={isLead ? "lead" : "member"}
            onChange={(e) => {
              const lead = e.target.value === "lead";
              setIsLead(lead);
              setScopes((sc) =>
                lead ? [...new Set([...sc, "targets"])] : sc.filter((x) => x !== "targets")
              );
            }}
          >
            <option value="member">{t("موظف في القطاع", "Team member")}</option>
            <option value="lead">{t("مدير القطاع", "Sector lead")}</option>
          </select>

          <label>
            {t("الكتابة في قاعدة البيانات", "Database writes")}{" "}
            <span className="opt">{t("نادراً ما تُغيَّر", "rarely changed")}</span>
          </label>
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="manager">{t("يكتب في قطاعاته", "Writes to own sectors")}</option>
            <option value="admin">{t("يكتب في كل القطاعات", "Writes to all sectors")}</option>
          </select>

          <label>{t("القطاع", "Sector")}</label>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 4 }}>
            {sectors.map((sc) => (
              <label key={sc.id} className="checkbox-inline">
                <input type="checkbox" checked={ids.includes(sc.id)} onChange={() => toggle(sc.id)} />
                {sc.name}
              </label>
            ))}
          </div>

          <ScopePicker value={scopes} onChange={setScopes} t={t} />

          <label style={{ marginTop: 14 }}>{t("حالة الحساب", "Account status")}</label>
          <label className="checkbox-inline">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            {t("نشط (يستطيع الدخول)", "Active (can sign in)")}
          </label>

          <label style={{ marginTop: 14 }}>
            {t("رقم الجوال", "Phone")}{" "}
            <span className="opt">
              {t("(به تُستعاد كلمة المرور — آخر أربعة أرقام)", "(used for password recovery)")}
            </span>
          </label>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="05xxxxxxxx"
            dir="ltr"
            style={{ textAlign: "left" }}
            inputMode="tel"
          />
          {!phone.trim() && (
            <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
              {t(
                "بلا جوال مسجَّل لا تعمل «نسيت كلمة المرور» لهذا الحساب.",
                "Without a phone, password recovery will not work for this account.",
              )}
            </div>
          )}

          <label style={{ marginTop: 14 }}>
            {t("كلمة المرور", "Password")}{" "}
            <span className="opt">
              {user.hasPassword
                ? t("(مفعّلة — اتركها فارغة لتبقى كما هي)", "(set — leave blank to keep)")
                : t("(بانتظار التفعيل — يختارها صاحب الحساب)", "(awaiting setup — the owner chooses it)")}
            </span>
          </label>
          <input
            type="password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            placeholder={t("اتركها فارغة إن لم ترد تغييرها", "Leave blank to keep")}
            dir="ltr"
            style={{ textAlign: "left" }}
            autoComplete="new-password"
          />
          {user.hasPassword && (
            <button
              className="btn btn-ghost btn-sm"
              style={{ marginTop: 10, alignSelf: "flex-start" }}
              onClick={resetPassword}
              disabled={busy}
            >
              {t("إعادة تعيين كلمة المرور", "Reset password")}
            </button>
          )}
        </div>
        <div className="m-f">
          <button className="btn" onClick={save} disabled={busy}>
            {busy ? t("جارٍ الحفظ...", "Saving...") : t("حفظ", "Save")}
          </button>
          <button className="btn btn-ghost" onClick={onClose}>
            {t("إغلاق", "Close")}
          </button>
        </div>
      </div>
    </div>
  );
}
