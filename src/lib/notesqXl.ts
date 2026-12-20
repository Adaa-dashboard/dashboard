"use client";

/* ============================================================
   ملف تقييم ملاحظات الأداء — صيغةُ المصدر المعتمدة
   ------------------------------------------------------------
   الملف الذي تعمل عليه الإدارة ورقتان مُستخرَجتان من PivotTable:

   ١) **«التزام الجهات»** — صفٌّ لكل جهة:
        A اسم الجهة · B متوسط «النسبة» (كسرٌ 0..1) · C عدد عناصرها
      وآخرها `Grand Total`. وهو عينُ ما تعرضه الصفحة في تبويب
      «الجهات»: نسبة الجهة متوسطُ نِسَب عناصرها.

   ٢) **«نسب التزام القطاعات»** — لكل قطاع صفٌّ بعدد عناصره، تحته
      ثلاثة صفوف بتوزيع التقييم النهائي:
        ممتثل · بحاجة إلى تحسين · غير ممتثل
      ونسبةُ التزام القطاع = **ممتثل ÷ عدد عناصره** — تحقّقٌ من
      الملف نفسه: 53/68 = 77.9% · 169/321 = 52.6% · 64/71 = 90.1%
      · 119/128 = 93.0%، وهي أرقام العرض الربعي حرفياً. فلا تُقرأ
      النسبة من خلية جانبية بل تُحسب، فلا يكسرها تحريكُ خلية.

   وفي أسفلها كتلةُ الإجمالي: الممتثلة · غير الممتثلة · الإجمالي ·
   نسبة الالتزام — 405 · 183 · 588 · 68.9% ⇒ **69%**.

   **القراءة والكتابة من هنا وحدهما**، فما يُنزَّل من الصفحة يُرفع
   إليها كما هو بلا تحويل.
   ============================================================ */

import type { CellOut, SheetOut } from "./sheet";
import { nqNrm } from "./notesq";

export const NQX_S1 = "التزام الجهات";
export const NQX_S2 = "نسب التزام القطاعات";
/** التقييم النهائي بترتيبه في الملف */
export const NQX_OK = "ممتثل";
export const NQX_IMP = "بحاجة إلى تحسين";
export const NQX_BAD = "غير ممتثل";

export type NqxEnt = {
  name: string;
  pct: number;
  total: number;
  /** قطاع الجهة — عمودٌ رابع في الورقة، عليه الفلتر */
  sector?: string;
};
export type NqxSec = {
  /** الاسم كما في الملف: «قطاع البنية التحتية» — يُكتب كما وصل */
  name: string;
  /** الاسم القصير في الخلية الجانبية، بإملائه كما كتبته الإدارة */
  short?: string;
  total: number; ok: number; imp: number; bad: number; pct: number;
};
export type NqxBook = { ents: NqxEnt[]; secs: NqxSec[]; n: number; ok: number; pct: number };

const txt = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const num = (v: unknown) => {
  const n = Number(txt(v).replace(/[٪%,\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
/** الاسم كما في الملف («قطاع البنية التحتية») ← اسم المنصة */
const bare = (s: string) =>
  nqNrm(s).replace(/^(ال)?قطاع\s*/, "").replace(/^ال/, "").trim();

/* ---------------- الكتابة ---------------- */
/**
 * يبني الورقتين بالقيم نفسها وبترتيبها — فما يُنزَّل يُفتح في إكسل
 * كما اعتادته الإدارة، ويُرفع إلى الصفحة بلا تعديل.
 * النِسَب تُكتب كسوراً (0..1) كما في الملف الأصلي لا مئويةً.
 */
export function nqxBuild(b: NqxBook): SheetOut[] {
  const hd = (v: string): CellOut => ({ v, s: "hd" });
  const ar = (x: string, y: string) => x.localeCompare(y, "ar");

  /* **الترتيب أبجديٌّ كما يرتّبه PivotTable** لا بالنسبة ولا
     بالعدد — فالملف المنزَّل يُقارَن بالأصل سطراً بسطر */
  /* **عمودُ القطاع رابعاً وعليه الفلتر** — بطلب صاحبة المنصة:
     تُختار منه جهةٌ واحدةٌ فتظهر جهاتُ ذلك القطاع وحدها. وفلترُ
     PivotTable في B1 لا يُكتب بلا بنية جدولٍ محوري، فالفلتر
     العامل هو فلتر العمود. والأعمدة الثلاثة الأولى في مواضعها */
  const ents: CellOut[][] = [
    ["القطاع", "(All)"],
    [],
    [hd("Row Labels"), hd("Average of النسبة "), hd("Count of اسم الجهة"), hd("القطاع")],
    ...[...b.ents].sort((x, y) => ar(x.name, y.name))
      .map((e): CellOut[] => [e.name, e.pct / 100, e.total, e.sector || ""]),
  ];
  if (b.ents.length) ents.push(["Grand Total", b.n ? b.ok / b.n : 0, b.n]);

  /* ورقة القطاعات: كتلةٌ من أربعة صفوف لكل قطاع — صفُّه ثم
     «بحاجة إلى تحسين» و«غير ممتثل» و«ممتثل» بهذا الترتيب.
     والخليتان الجانبيتان في العمود D: الاسم القصير في ثاني صفوف
     الكتلة ونسبتُه في ثالثها — موضعُهما في الملف الأصل حرفياً */
  const secs: CellOut[][] = [[], [], [hd("Row Labels"), hd("Count of التقييم النهائي")]];
  for (const x of [...b.secs].sort((p1, p2) => ar(p1.name, p2.name))) {
    const short = x.short || x.name.replace(/^(ال)?قطاع\s*/, "").trim();
    secs.push([x.name, x.total]);
    secs.push([NQX_IMP, x.imp, "", short]);
    secs.push([NQX_BAD, x.bad, "", x.total ? x.ok / x.total : 0]);
    secs.push([NQX_OK, x.ok]);
  }
  secs.push(["Grand Total", b.n]);
  secs.push([], [], [], []);
  secs.push([
    hd("اجمالي العناصر الممتثلة "), hd("الغير ممتثلة "), hd("اجمالي العناصر "), "", "",
    hd("نسبة الالتزام "),
  ]);
  secs.push([b.ok, b.n - b.ok, b.n, "", "", b.n ? b.ok / b.n : 0]);

  /* فلتر إكسل عادي على صفّ العناوين — بديلُ فلتر PivotTable الذي
     لا يُكتب بلا بنية جدولٍ محوري. الفرز والتصفية يعملان منه */
  const f1 = `A3:D${3 + b.ents.length + (b.ents.length ? 1 : 0)}`;
  const f2 = `A3:B${3 + b.secs.length * 4 + 1}`;
  return [
    { name: NQX_S1, rows: ents, cols: [46, 18, 18, 24], rtl: true, filter: f1 },
    { name: NQX_S2, rows: secs, cols: [28, 22, 4, 20, 4, 16], rtl: true, filter: f2 },
  ];
}

/* ---------------- القراءة ---------------- */
type Sheet = { name: string; rows: string[][] };
/**
 * يقرأ الورقتين. `null` إن لم يكن الملف بهذه الصيغة — فيُترك
 * للمستورد العام بدل أن يُفسَّر ملفٌ آخر تفسيراً خاطئاً.
 * ويُقبل الملف بورقة الجهات وحدها أو بورقة القطاعات وحدها.
 */
export function nqxParse(sheets: Sheet[], knownSectors: string[] = []): NqxBook | null {
  const ents: NqxEnt[] = [];
  const secs: NqxSec[] = [];
  let gN = 0;
  let gOk = 0;

  const known = new Set(knownSectors.map(bare));
  for (const sh of sheets) {
    const rows = sh.rows || [];
    /* ورقة الجهات: صفُّ عناوينٍ فيه «Average» */
    const hi = rows.findIndex((r) => r.some((c) => /average/i.test(txt(c))));
    if (hi >= 0) {
      for (const r of rows.slice(hi + 1)) {
        const nm = txt(r[0]).trim();
        if (!nm) continue;
        if (/grand\s*total/i.test(nm)) {
          gN = num(r[2]);
          gOk = (num(r[1]) <= 1 ? num(r[1]) : num(r[1]) / 100) * gN;
          continue;
        }
        const raw = num(r[1]);
        const pct = Math.round((raw <= 1 ? raw * 100 : raw));
        const total = Math.round(num(r[2]));
        if (!total && !pct) continue;
        const sec = txt(r[3]).trim();
        ents.push({ name: nm, pct, total, ...(sec ? { sector: sec } : {}) });
      }
      continue;
    }
    /* ورقة القطاعات: صفُّ قطاعٍ ثم صفوف التقييم النهائي تحته */
    let cur: NqxSec | null = null;
    for (const r of rows) {
      const nm = txt(r[0]).trim();
      if (!nm) continue;
      const k = nqNrm(nm);
      if (k === nqNrm(NQX_OK) || k === nqNrm(NQX_IMP) || k === nqNrm(NQX_BAD)) {
        if (!cur) continue;
        const v = Math.round(num(r[1]));
        if (k === nqNrm(NQX_OK)) cur.ok = v;
        else if (k === nqNrm(NQX_IMP)) {
          cur.imp = v;
          /* الاسم القصير من الخلية الجانبية بإملائه — فيعود كما كان */
          const sh = txt(r[3]).trim();
          if (sh && !/^[\d.,%\s]+$/.test(sh)) cur.short = sh;
        } else cur.bad = v;
        continue;
      }
      if (/grand\s*total/i.test(nm)) { cur = null; continue; }
      const total = Math.round(num(r[1]));
      if (!total) { cur = null; continue; }
      /* صفُّ قطاع: اسمٌ معروف، أو مسبوقٌ بكلمة «قطاع» */
      if (!known.has(bare(nm)) && !/قطاع/.test(nm)) { cur = null; continue; }
      /* **الاسم كما في الملف** — يُكتب كما وصل عند التنزيل */
      cur = { name: nm, total, ok: 0, imp: 0, bad: 0, pct: 0 };
      secs.push(cur);
    }
  }
  for (const s of secs) s.pct = s.total ? Math.round((s.ok / s.total) * 100) : 0;
  if (!ents.length && !secs.length) return null;
  /* الإجماليّ من القطاعات إن لم يحمله صفُّ Grand Total */
  if (!gN && secs.length) {
    gN = secs.reduce((a, s) => a + s.total, 0);
    gOk = secs.reduce((a, s) => a + s.ok, 0);
  }
  return { ents, secs, n: gN, ok: gOk, pct: gN ? Math.round((gOk / gN) * 100) : 0 };
}
