/* ============================================================
   جودة ملاحظات الأداء — المنطق الخالص
   ------------------------------------------------------------
   «مراجعة ملاحظات الأداء» دورةٌ ربعية: تُقيَّم ملاحظاتُ كل عنصرٍ
   متعثر (مؤشر أو مبادرة) على أربعة معايير، ومنها تُشتقّ نسبةُ
   الجهة والقطاع والإدارة.

   **النسبة الكلية ليست متوسط المعايير** — وهذا أهمّ ما في الملف:
   معايير الربع الثاني كانت 90 · 96 · 98 · 91 ومتوسطها 94%، بينما
   النسبة المعلنة 79%. لأن العنصر لا يُحتسب ملتزماً إلا إن استوفى
   **المعايير الأربعة كلَّها**، فحاصل ضربها لا جمعُها
   (0.90×0.96×0.98×0.91 ≈ 0.77) هو ما يقارب 79%.

   و**الترجيح بعدد العناصر لا بعدد الجهات**: تحقّقٌ من أرقام العرض
   نفسه — (69×93 + 114×90 + 69×83 + 306×70) ÷ 558 = 78.5 ≈ 79%.
   فجهةٌ لها عنصرٌ واحد لا توازن جهةً لها مئة.

   ------------------------------------------------------------
   والصفّ يأتي على صورتين، فالملف قد يكون هذا أو ذاك:

     · **صفُّ عنصر** — فيه `c1..c4` علاماتُ المعايير الأربعة.
       وزنُه واحد، ويُحتسب ملتزماً إن استوفى الأربعة.
     · **صفُّ جهة** — فيه `total` عددُ عناصرها و`ok` (أو `pct`)
       ما التزم منها. وزنُه عدد عناصره.

   فأيّهما وصل عمل، ويصحّ خلطهما في الربع الواحد.
   ============================================================ */

export type Rec = Record<string, unknown>;
export type NQRow = { data: Rec };

/** المعايير الأربعة بترتيبها المعتمد */
export const NQ_CRITERIA = [
  "وصف التحدي",
  "تصنيف التحدي",
  "الإجراء التصحيحي",
  "تاريخ الإجراء التصحيحي",
];
export const NQ_CKEYS = ["c1", "c2", "c3", "c4"];
/** نسبة كل معيار في صفّ الجهة — حين لا تكون العلامات مفصَّلة */
export const NQ_PKEYS = ["p1", "p2", "p3", "p4"];

/** النطاقات الثلاثة كما في العرض المعتمد */
export type NQBand = { min: number; label: string; tone: "ok" | "wt" | "no" };
export const NQ_BANDS: NQBand[] = [
  { min: 90, label: "عالٍ", tone: "ok" },
  { min: 70, label: "متوسط", tone: "wt" },
  { min: 0, label: "منخفض", tone: "no" },
];
export const nqBand = (pct: number): NQBand =>
  NQ_BANDS.find((b) => pct >= b.min) || NQ_BANDS[NQ_BANDS.length - 1];

const txt = (v: unknown) => (v === null || v === undefined ? "" : String(v));
export const nqNrm = (v: unknown) =>
  txt(v)
    .replace(/[ً-ْـ]/g, "")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[\s/\\_-]+/g, " ")
    .trim();

/** رقمٌ من خلية — الأرقام الهندية وعلامة ٪ والفواصل تُقبل */
export function nqNum(v: unknown): number {
  const s = txt(v)
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[٪%,\s]/g, "");
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/* علامة المعيار: ما يُقبل «نعم» وما يُقبل «لا» — ويُترك ما سواهما
   مجهولاً فلا يُحسب التزاماً بالخطأ */
const YES = new Set(["نعم", "1", "✅", "✔", "✓", "☑", "صح", "y", "yes", "true", "مطابق", "ملتزم"]);
const NO = new Set(["", "لا", "0", "—", "-", "–", "n", "no", "false", "غير مطابق", "غير ملتزم"]);
/** `1` مستوفٍ · `0` غير مستوفٍ · `-1` قيمةٌ لا تُفهم */
export function nqCheck(v: unknown): 1 | 0 | -1 {
  const s = nqNrm(v).toLowerCase();
  if (YES.has(s)) return 1;
  if (NO.has(s)) return 0;
  return -1;
}

/* ---------------- نوع الصفّ ---------------- */
/** صفُّ ملاحظةٍ من المقيِّمين — لا يدخل أي حساب */
export const nqIsObs = (r: NQRow) => txt(r.data.row) === "obs";
/**
 * صفُّ جهةٍ بالنسبة المنشورة في العرض — **مقياسٌ آخر**.
 * ------------------------------------------------------------
 * عمودُ نسبة الجهة في العرض الربعي يقيس **متوسط المعايير الأربعة**
 * لتلك الجهة، لا نسبةَ العناصر المستوفية للأربعة كلِّها. والدليل
 * من أرقام الربع الثاني نفسها:
 *   · المرجَّح بعدد العناصر لنِسَب الجهات الـ101 = 94%، وهو عينُ
 *     متوسط المعايير (90+96+98+91)÷4 = 93.75.
 *   · ونسبة الإدارة المعلنة 79% = المستوفية للأربعة كلِّها.
 *   · و«83%» في العرض = الجهات التي بلغت 90% فأكثر = 84/101.
 *
 * فلو دخل هذا الصفّ في المجاميع لانقلب الإجمالي من 79% إلى 94%.
 * لذلك **يُعرض في جدول الجهات ولا يدخل أيَّ مجموع** — بطلب صاحبة
 * المنصة أن يبقى الجدول «نفس اللي بالعرض».
 */
export const nqIsEnt = (r: NQRow) => txt(r.data.row) === "ent";
/**
 * صفُّ نِسَب المعايير الأربعة للإدارة كلها (`row: "crit"`).
 * ------------------------------------------------------------
 * حين لا تُتاح المعايير مفصَّلةً لكل قطاع — كما في عرض الربع
 * الثالث: نسبة الالتزام لكل قطاع معلومة، والمعايير الأربعة معلنةٌ
 * للإدارة جملةً — يُكتب صفٌّ واحد فيه `p1..p4` و`total` وزناً.
 * **ولا يدخل مجاميع العناصر** وإلا عُدَّت العناصر مرّتين.
 */
export const nqIsCrit = (r: NQRow) => txt(r.data.row) === "crit";
/** صفُّ توزيع العناصر المتعثرة (`row: "br"`) — مؤشرات ومبادرات */
export const nqIsBr = (r: NQRow) => txt(r.data.row) === "br";
/** صفُّ نصٍّ: تحدٍّ أو درسٌ أو خطوةٌ قادمة (`row: "txt"`) */
export const nqIsTxt = (r: NQRow) => txt(r.data.row) === "txt";
/**
 * صفُّ **مسار تقارير الأجهزة** (`row: "rep"`) — مقياسٌ ثانٍ مستقل.
 * ------------------------------------------------------------
 * العرض الربعي شِقّان: التزام **العناصر المتعثرة** بمعايير ملاحظات
 * الأداء (هو ما تحسبه بقية هذا الملف)، والتزام **الأداء العام في
 * تقارير الأجهزة** بمعاييره الأربعة. الثاني نسبةٌ منشورةٌ وحدها
 * بمعاييرها، فلا عناصر تُجمع فيه، ولذلك **لا يدخل أي مجموع**.
 */
export const nqIsRep = (r: NQRow) => txt(r.data.row) === "rep";
/** صفٌّ لا يدخل الحساب: ملاحظةٌ أو جهةٌ بالمقياس المنشور أو صفُّ
    معاييرَ أو توزيعٍ أو نصٍّ أو مسارِ التقارير */
const nqSkip = (r: NQRow) =>
  nqIsObs(r) || nqIsEnt(r) || nqIsCrit(r) || nqIsBr(r) || nqIsTxt(r) || nqIsRep(r);
/** صفُّ عنصر: فيه علامةُ معيارٍ واحدٍ على الأقل */
export const nqIsItem = (r: NQRow) =>
  !nqSkip(r) && NQ_CKEYS.some((k) => nqCheck(r.data[k]) >= 0 && txt(r.data[k]) !== "");

/** وزن الصفّ = عدد العناصر التي يمثّلها */
export function nqWeight(r: NQRow): number {
  if (nqSkip(r)) return 0;
  if (nqIsItem(r)) return 1;
  return nqNum(r.data.total);
}

/** ما التزم من عناصر الصفّ */
export function nqOk(r: NQRow): number {
  if (nqSkip(r)) return 0;
  if (nqIsItem(r)) {
    /* **الأربعة كلُّها**: معيارٌ واحد غير مستوفٍ يُسقط العنصر.
       والمجهول (`-1`) يُعدّ غير مستوفٍ فلا تُرفع النسبة بلا سند. */
    return NQ_CKEYS.every((k) => nqCheck(r.data[k]) === 1) ? 1 : 0;
  }
  const tot = nqNum(r.data.total);
  if (txt(r.data.ok) !== "") return Math.min(nqNum(r.data.ok), tot);
  /* **لا يُقرَّب هنا**: صفٌّ يقول «93% من 69» يعني 64.17 عنصراً،
     وتقريبُه في كل صفٍّ يُراكم الخطأ حتى يقلب النسبة الكلية
     (أرقام الربع الثاني تعطي 78% بدل 79%). التقريب عند العرض وحده. */
  if (txt(r.data.pct) !== "") return Math.min((nqNum(r.data.pct) / 100) * tot, tot);
  return 0;
}

/** ما استوفى المعيار رقم `i` (0..3) من عناصر الصفّ */
export function nqOkOf(r: NQRow, i: number): number {
  if (nqSkip(r)) return 0;
  if (nqIsItem(r)) return nqCheck(r.data[NQ_CKEYS[i]]) === 1 ? 1 : 0;
  const tot = nqNum(r.data.total);
  const p = r.data[NQ_PKEYS[i]];
  if (txt(p) !== "") return Math.min((nqNum(p) / 100) * tot, tot);
  /* صفُّ جهةٍ بلا تفصيلٍ للمعايير: لا يُنسب إليه معيارٌ بعينه */
  return -1;
}

export type NQStat = { n: number; ok: number; pct: number };
const stat = (n: number, ok: number): NQStat => ({
  n,
  ok,
  pct: n > 0 ? Math.round((ok / n) * 100) : 0,
});

/** مجاميع صفوف — `pct` صفرٌ بلا بيانات */
export function nqTally(rows: NQRow[]): NQStat {
  let n = 0;
  let ok = 0;
  for (const r of rows) {
    n += nqWeight(r);
    ok += nqOk(r);
  }
  return stat(n, ok);
}

/** نسبة كل معيارٍ من المعايير الأربعة — تتجاهل ما لا تفصيل فيه.
    وصفُّ `crit` يُقرأ منه المعيار بوزنه هو، فهو موضوعٌ لهذا وحده. */
export function nqCriteria(rows: NQRow[]): { name: string; stat: NQStat | null }[] {
  const crits = rows.filter(nqIsCrit);
  return NQ_CRITERIA.map((name, i) => {
    let n = 0;
    let ok = 0;
    for (const r of crits) {
      const p = r.data[NQ_PKEYS[i]];
      if (txt(p) === "") continue;
      const w = Math.max(1, nqNum(r.data.total));
      n += w;
      ok += Math.min((nqNum(p) / 100) * w, w);
    }
    for (const r of rows) {
      const got = nqOkOf(r, i);
      if (got < 0) continue;
      n += nqWeight(r);
      ok += got;
    }
    return { name, stat: n > 0 ? stat(n, ok) : null };
  });
}

/* ---------------- توزيع العناصر المتعثرة ---------------- */
export type NQPart = { label: string; n: number; tone: "wt" | "no" | "na" };
export type NQBreak = { grp: string; name: string; total: number; parts: NQPart[] };
/**
 * توزيع ما قُيِّم من عناصر: المؤشرات والمبادرات وأجزاء كلٍّ منها.
 * يُقرأ من صفوف `row: "br"`، ولكل صفٍّ `grp` («kpi» أو «init»)
 * و`label` و`n` و`tone`. والمجموعُ من الصفوف نفسها لا يُكتب.
 */
export function nqBreak(rows: NQRow[]): NQBreak[] {
  const NAMES: Record<string, string> = { kpi: "المؤشرات", init: "المبادرات" };
  const m = new Map<string, NQBreak>();
  for (const r of rows) {
    if (!nqIsBr(r)) continue;
    const g = txt(r.data.grp).trim() || "kpi";
    const e = m.get(g) || { grp: g, name: NAMES[g] || g, total: 0, parts: [] };
    const tn = txt(r.data.tone).trim();
    const label = txt(r.data.label).trim();
    /* **الجزء نفسه من عدة أرباع يُجمع لا يُكرَّر**: داخل الربع
       الواحد الأسماء فريدة فلا يتغيّر شيء، وفي عرض «الكل» تصير
       أجزاءً أربعةً مجموعةً لا اثني عشر صفّاً مكرراً */
    const was = e.parts.find((x) => nqNrm(x.label) === nqNrm(label));
    if (was) was.n += nqNum(r.data.n);
    else
      e.parts.push({
        label,
        n: nqNum(r.data.n),
        tone: tn === "no" ? "no" : tn === "na" ? "na" : "wt",
      });
    e.total += nqNum(r.data.n);
    m.set(g, e);
  }
  /* المؤشرات أولاً ثم المبادرات — ترتيب العرض المعتمد */
  return [...m.values()].sort((a, b) => (a.grp === "kpi" ? -1 : b.grp === "kpi" ? 1 : 0));
}

/* ---------------- مسار تقارير الأجهزة ---------------- */
export type NQRep = {
  pct: number;
  delta: number | null;
  title: string;
  items: { label: string; pct: number }[];
};
/**
 * نسبة التقارير الممتثلة لمعايير جودة الملاحظات ومعاييرها الأربعة.
 * تُقرأ من صفٍّ واحد `row: "rep"` فيه `pct` و`delta` و`items`.
 * `null` إن لم يُرفع الصفّ — فلا يظهر الصندوق أصلاً.
 */
export function nqReport(rows: NQRow[]): NQRep | null {
  const r = rows.find(nqIsRep);
  if (!r) return null;
  const raw = Array.isArray(r.data.items) ? (r.data.items as Rec[]) : [];
  /* الفرق قد يكون سالباً، و`nqNum` ترفض السالب — فيُقرأ مباشرةً */
  const d = Number(txt(r.data.delta).replace(/[٪%\s]/g, ""));
  return {
    pct: Math.round(nqNum(r.data.pct)),
    delta: txt(r.data.delta) !== "" && Number.isFinite(d) ? d : null,
    title: txt(r.data.title).trim(),
    items: raw
      .map((x) => ({ label: txt(x.label).trim(), pct: Math.round(nqNum(x.pct)) }))
      .filter((x) => !!x.label),
  };
}

/* ---------------- الدروس المستفادة والخطوات القادمة ---------------- */
/** نصوصُ مجموعةٍ بعينها («challenge» أو «next») بترتيب إدخالها */
export function nqTexts(rows: NQRow[], grp: string): string[] {
  return rows
    .filter((r) => nqIsTxt(r) && txt(r.data.grp).trim() === grp)
    .map((r) => txt(r.data.text).trim())
    .filter(Boolean);
}

/** تجميعٌ على عمود — القطاع أو الجهة */
export function nqGroup(rows: NQRow[], key: string): { name: string; stat: NQStat }[] {
  const m = new Map<string, { name: string; rows: NQRow[] }>();
  for (const r of rows) {
    if (nqSkip(r)) continue;
    const nm = txt(r.data[key]).trim();
    if (!nm) continue;
    const k = nqNrm(nm);
    const e = m.get(k) || { name: nm, rows: [] };
    e.rows.push(r);
    m.set(k, e);
  }
  return [...m.values()]
    .map((e) => ({ name: e.name, stat: nqTally(e.rows) }))
    .sort((a, b) => b.stat.pct - a.stat.pct || b.stat.n - a.stat.n);
}

/* ---------------- الأرباع ---------------- */
const Q_WORDS = ["الأول", "الثاني", "الثالث", "الرابع"];
/** ترتيبُ ربعٍ مكتوبٍ نصّاً («الربع الثاني 2025») — للفرز والمقارنة */
export function nqQOrder(q: string): number {
  const s = nqNrm(q);
  const y = Number((s.match(/\d{4}/) || [])[0] || 0);
  let n = Q_WORDS.findIndex((w) => s.includes(nqNrm(w))) + 1;
  if (!n) n = Number((s.match(/\bq\s*([1-4])\b/i) || [])[1] || 0);
  return y * 10 + n;
}

/**
 * اسم الربع تحت عمود المخطَّط: **`Q1`** — بطلب صاحبة المنصة،
 * أوجزُ من «الأول» وأعرفُ في تقارير الأداء. والاسم الكامل
 * («الربع الأول 2026») يتراكب مع جاره فلا يصلح تحت العمود،
 * وهو في تلميح العمود. و`withYear` تُلحق السنة حين تتعدّد سنوات
 * المعروض. وما لا يُفهم ترتيبه يبقى كما هو.
 */
export function nqQShort(q: string, withYear = false): string {
  const o = nqQOrder(q);
  const n = o % 10;
  if (!n) return q;
  const y = Math.floor(o / 10);
  return withYear && y ? `Q${n} ${y}` : `Q${n}`;
}

/**
 * صفوف **آخر سنةٍ** في البيانات، ومعها رقم السنة.
 * ------------------------------------------------------------
 * أرقام الاستشاريين والقطاعات **سنويةٌ لا ربعية** — بطلب صاحبة
 * المنصة: الهدف سنويٌّ، وجهةٌ التزمت في ثلاثة أرباع لا يصحّ أن
 * يُقاس صاحبها بآخر ربعٍ وحده. والسنة أحدثُ سنةٍ في الصفوف، فلا
 * تختلط 2027 بـ2026 حين تُرفع.
 */
export function nqOfYear(rows: NQRow[]): { year: number; rows: NQRow[] } {
  const yearOf = (r: NQRow) => Math.floor(nqQOrder(txt(r.data.quarter)) / 10);
  let y = 0;
  for (const r of rows) {
    const yy = yearOf(r);
    if (yy > y) y = yy;
  }
  if (!y) return { year: 0, rows };
  return { year: y, rows: rows.filter((r) => yearOf(r) === y) };
}

/** صفوف ربعٍ بعينه */
export const nqOfQuarter = (rows: NQRow[], q: string): NQRow[] =>
  rows.filter((r) => nqNrm(r.data.quarter) === nqNrm(q));

/**
 * كل ربعٍ ونسبتُه، بترتيبه الزمني — ومعه فرقُه عن سابقه.
 *
 * **قائمة الأرباع من كل صفٍّ يحمل ربعاً**، ولو لم يكن فيه ما يُعدّ
 * (صفُّ جهةٍ منشورة أو ملاحظةُ مقيِّم). وإلا اختفى الربع كلُّه من
 * الشرائح فتبدو الصفحة فارغةً وفيها بيانات — وهو ما وقع حين
 * أُدرجت صفوف الجهات قبل صفوف القطاعات.
 */
export function nqQuarters(rows: NQRow[]): { q: string; stat: NQStat; delta: number | null }[] {
  const m = new Map<string, string>();
  for (const r of rows) {
    const nm = txt(r.data.quarter).trim();
    if (nm) m.set(nqNrm(nm), nm);
  }
  const g = [...m.values()]
    .sort((a, b) => nqQOrder(a) - nqQOrder(b))
    .map((q) => ({ q, stat: nqTally(nqOfQuarter(rows, q)) }));
  return g.map((x, i) => ({
    ...x,
    delta: i === 0 ? null : x.stat.pct - g[i - 1].stat.pct,
  }));
}

/* ---------------- أبرز المشاهدات ---------------- */
export type NQObs = { criterion: string; text: string; pct: number };

/**
 * ملاحظات المقيمين لكل معيار.
 * تُشتقّ من أسباب صفوف العناصر (`r1..r4`) إن وُجدت، وإلا تُقرأ من
 * صفوف الملاحظات المُدخَلة يدوياً (`row: "obs"`). والنسبة نسبةُ
 * تكرار السبب **داخل معياره** لا من كل العناصر.
 */
export function nqObs(rows: NQRow[]): { name: string; list: NQObs[] }[] {
  const RK = ["r1", "r2", "r3", "r4"];
  return NQ_CRITERIA.map((name, i) => {
    const cnt = new Map<string, { text: string; n: number }>();
    let tot = 0;
    for (const r of rows) {
      if (nqIsObs(r) || !nqIsItem(r)) continue;
      const why = txt(r.data[RK[i]]).trim();
      if (!why) continue;
      const k = nqNrm(why);
      const e = cnt.get(k) || { text: why, n: 0 };
      e.n += 1;
      tot += 1;
      cnt.set(k, e);
    }
    if (tot > 0) {
      const list = [...cnt.values()]
        .map((e) => ({ criterion: name, text: e.text, pct: Math.round((e.n / tot) * 100) }))
        .sort((a, b) => b.pct - a.pct);
      return { name, list };
    }
    /* لا أسباب في البيانات ⇒ الملاحظات المكتوبة يدوياً */
    const manual = rows
      .filter((r) => nqIsObs(r) && nqNrm(r.data.criterion) === nqNrm(name))
      .map((r) => ({ criterion: name, text: txt(r.data.text), pct: nqNum(r.data.pct) }))
      .sort((a, b) => b.pct - a.pct);
    return { name, list: manual };
  });
}

/* ---------------- جدول الجهات ---------------- */
/**
 * الجهات كما تُعرض في الصفحة.
 * متى وُجدت صفوف `ent` في الربع عُرضت بنسبها المنشورة — «نفس اللي
 * بالعرض». وإلا اشتُقّت من الصفوف العادية بمقياس الأربعة كلِّها.
 */
export type NQEnt = { name: string; sector: string; stat: NQStat; published: boolean };
export function nqEntities(rows: NQRow[]): NQEnt[] {
  const ent = rows.filter(nqIsEnt);
  if (ent.length) {
    return ent
      .map((r) => {
        const n = nqNum(r.data.total);
        const pct = Math.round(nqNum(r.data.pct));
        /* **قطاع الجهة من صفّها متى كُتب فيه** — ملف التقييم يحمله،
           فلا يُنتظر سجلّ الجهات ولا تُخطئ المطابقة بالاسم */
        return {
          name: txt(r.data.entity).trim(),
          sector: txt(r.data.sector).trim(),
          stat: { n, ok: (pct / 100) * n, pct },
          published: true,
        };
      })
      .filter((x) => !!x.name)
      .sort((a, b) => b.stat.pct - a.stat.pct || b.stat.n - a.stat.n);
  }
  return nqGroup(rows, "entity").map((x) => ({ ...x, sector: "", published: false }));
}

/* ---------------- ما يخصّ موظفاً بعينه ---------------- */
/** سطرُ جهةٍ في تفصيل رقم الموظف */
export type NQMine = { name: string; n: number; pct: number; has: boolean };
/**
 * تفصيلُ رقم الموظف جهةً جهة — ليتحقّق بنفسه ممّا احتُسب له.
 * ------------------------------------------------------------
 * تُدرَج **كل جهاته**، ومنها ما لا صفَّ له في هذه السنة: يظهر
 * `has: false` فيعرف أنها لم تدخل الحساب (لا أنها حُسبت صفراً).
 * ونسبةُ الجهة مرجَّحةٌ بعدد عناصرها عبر أرباع السنة، كما يجمعها
 * `nqForEntities` تماماً — فمجموع السطور هو الرقم المعروض.
 */
export function nqMine(rows: NQRow[], names: Iterable<string>): NQMine[] {
  const want = [...names].map((x) => txt(x).trim()).filter(Boolean);
  if (!want.length) return [];
  const pub = nqEntities(rows);
  const out: NQMine[] = [];
  for (const nm of want) {
    const k = nqNrm(nm);
    if (out.some((x) => nqNrm(x.name) === k)) continue;
    const hits = pub.filter((x) => nqNrm(x.name) === k);
    const n = hits.reduce((a, x) => a + x.stat.n, 0);
    const ok = hits.reduce((a, x) => a + x.stat.ok, 0);
    if (!hits.length) out.push({ name: nm, n: 0, pct: 0, has: false });
    else if (n > 0) out.push({ name: nm, n, pct: Math.round((ok / n) * 100), has: true });
    else
      /* عرضٌ بلا أعداد (كعرض الربع الأول): المتوسط البسيط */
      out.push({
        name: nm,
        n: 0,
        pct: Math.round(hits.reduce((a, x) => a + x.stat.pct, 0) / hits.length),
        has: true,
      });
  }
  /* المحتسَبة أولاً بالأكبر عدداً، ثم ما لم يُحتسب */
  return out.sort(
    (a, b) => Number(b.has) - Number(a.has) || b.n - a.n || b.pct - a.pct ||
      a.name.localeCompare(b.name, "ar"),
  );
}


/**
 * نسبة الموظف = مجاميع **جهاته** — لا عمود استشاريٍّ في الملف.
 * فالمنصة تعرف من يتولّى كل جهة من سجلّ الجهات، ولا يُكتب اسمٌ
 * مرّتين ولا يختلف إملاؤه.
 * @returns `null` إن لم تكن لجهاته صفوفٌ في هذا الربع
 */
export function nqForEntities(rows: NQRow[], names: Iterable<string>): NQStat | null {
  const mine = new Set([...names].map((x) => nqNrm(x)).filter(Boolean));
  if (!mine.size) return null;
  /* صفوف الجهات المنشورة أولاً — هي المقياس الذي يُعرض لكل جهة،
     فنسبةُ الموظف تُقرأ بنفسه لا بمقياسٍ آخر */
  const pub = nqEntities(rows).filter((x) => mine.has(nqNrm(x.name)));
  if (pub.length) {
    const n = pub.reduce((a, x) => a + x.stat.n, 0);
    const ok = pub.reduce((a, x) => a + x.stat.ok, 0);
    if (n > 0) return { n, ok, pct: Math.round((ok / n) * 100) };
    /* **عرضٌ لا ينشر عدد عناصر كل جهة** (كعرض الربع الأول): الوزن
       بالعدد مستحيل، فالمتوسط البسيط لنِسَبها — لا صفرٌ يُقرأ
       التزاماً معدوماً */
    const pct = Math.round(pub.reduce((a, x) => a + x.stat.pct, 0) / pub.length);
    return { n: 0, ok: 0, pct };
  }
  const sub = rows.filter((r) => !nqSkip(r) && mine.has(nqNrm(r.data.entity)));
  if (!sub.length) return null;
  return nqTally(sub);
}

/* ---------------- عناوين ملف الرفع ---------------- */
/** عنوان عمودٍ ← مفتاح الحقل. يُطابق صيغتَي الملف معاً */
export function nqKeyOf(head: string): string {
  const h = nqNrm(head).toLowerCase();
  if (!h) return "";
  /* **السبب قبل اسم المعيار**: «سبب عدم مطابقة وصف التحدي» يحوي
     اسم معياره، فلو فُحص المعيار أولاً لوقع السبب في خانة العلامة */
  if (h.includes("سبب") || h.includes("ملاحظه المقيم") || h.includes("ملاحظات المقيم")) {
    if (h.includes("تصنيف")) return "r2";
    if (h.includes("تاريخ")) return "r4";
    if (h.includes("اجراء")) return "r3";
    return "r1";
  }
  /* المعايير الأربعة — أسماؤها تحوي كلماتٍ عامة كـ«تاريخ» فتُفحص
     مزدوجةً لا مفردة */
  if (h.includes("وصف") && h.includes("تحدي")) return "c1";
  if (h.includes("تصنيف") && h.includes("تحدي")) return "c2";
  if (h.includes("تاريخ") && h.includes("اجراء")) return "c4";
  if (h.includes("اجراء") && h.includes("تصحيح")) return "c3";
  if (h.includes("ربع") || h.includes("فتره")) return "quarter";
  if (h.includes("قطاع")) return "sector";
  if (h.includes("جهه") || h.includes("جهاز")) return "entity";
  if (h.includes("نسبه") && h.includes("التزام")) return "pct";
  if (h.includes("ملتزم") || h.includes("مطابق") || h.includes("مستوف")) return "ok";
  if (h.includes("عدد") || h.includes("العناصر")) return "total";
  if (h.includes("نوع")) return "kind";
  if (h.includes("اسم") || h.includes("المؤشر") || h.includes("المبادره")) return "name";
  return "";
}
