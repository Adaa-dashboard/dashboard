"use client";

/* ============================================================
   فتحُ بطاقة جهةٍ على لوحة تحريرها من خارج الصفحة
   ------------------------------------------------------------
   تنبيهُ «جهة تحتاج مراجعة بياناتها» يفتح «محفظتي»، وكان المستخدم
   يبحث عن الجهة بين جهاته ثم يضغط قلمها. الآن يحمل التنبيه اسمَ
   الجهة، فتُفتح بطاقتُها محرَّرةً مباشرةً.

   ناقلٌ صغير في الذاكرة لا حالةٌ عامة: الصفحة قد لا تكون مركَّبة
   وقت النشر، فيبقى الطلب الأخير مخزَّناً دقيقةً واحدة تلتقطه عند
   تركيبها — وبعدها يسقط فلا يفتح نفسه مرّةً ثانية بلا سبب.
   ============================================================ */
type Fn = (entity: string) => void;
const subs = new Set<Fn>();
let last: { entity: string; at: number } | null = null;
const TTL = 60_000;

export function publishEntEdit(entity: string) {
  const nm = String(entity || "").trim();
  if (!nm) return;
  last = { entity: nm, at: Date.now() };
  for (const f of subs) {
    try {
      f(nm);
    } catch {
      /* مشتركٌ تعطّل لا يمنع غيره */
    }
  }
}

/** يُرجع دالة إلغاء الاشتراك، ويسلّم الطلب المعلّق إن كان حديثاً */
export function subscribeEntEdit(fn: Fn): () => void {
  subs.add(fn);
  if (last && Date.now() - last.at < TTL) {
    const nm = last.entity;
    last = null;
    queueMicrotask(() => fn(nm));
  }
  return () => {
    subs.delete(fn);
  };
}
