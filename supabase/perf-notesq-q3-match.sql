-- ============================================================
--  فحص مطابقة أسماء جهات الربع الثالث بسجلّ الجهات
--  ------------------------------------------------------------
--  رقم جودة الملاحظات في محفظة كل استشاري يُحسب بمطابقة **اسم
--  الجهة** في صفوف الربع بأسماء سجلّ الجهات (والأسماء البديلة).
--  فاسمٌ في ملف الربع لا نظير له في السجلّ لا يُحتسب لأحد.
--
--  قراءةٌ فقط — لا يغيّر شيئاً.
-- ============================================================

-- ١) أسماء في ملف الربع بلا نظير في سجلّ الجهات (المتوقَّع: لا صفوف)
with e as (
  select data->>'entity' as nm,
         (data->>'total')::int as n,
         (data->>'pct')::int   as p,
         data->>'sector'       as sec
    from public.perf_items
   where section = 'notesq' and data->>'row' = 'ent'
     and data->>'quarter' like '%الثالث%'
), reg as (
  select public.perf_norm_name(name) as k from public.perf_entities where active
  union
  select public.perf_norm_name(a)
    from public.perf_entities, unnest(coalesce(aliases, '{}'::text[])) as a
   where active
)
select nm as "اسم الجهة في ملف الربع", sec as "القطاع",
       n as "عدد عناصرها", p as "أداؤها ٪"
  from e
 where public.perf_norm_name(nm) not in (select k from reg)
 order by n desc, nm;

-- ٢) الخلاصة: كم جهةً طابقت وكم لم تطابق، وكم عنصراً يضيع بذلك
with e as (
  select data->>'entity' as nm, (data->>'total')::int as n
    from public.perf_items
   where section = 'notesq' and data->>'row' = 'ent'
     and data->>'quarter' like '%الثالث%'
), reg as (
  select public.perf_norm_name(name) as k from public.perf_entities where active
  union
  select public.perf_norm_name(a)
    from public.perf_entities, unnest(coalesce(aliases, '{}'::text[])) as a
   where active
), m as (
  select nm, n, (public.perf_norm_name(nm) in (select k from reg)) as hit from e
)
select count(*)                              as "جهات الربع",
       count(*) filter (where hit)           as "طابقت السجلّ",
       count(*) filter (where not hit)       as "لم تطابق",
       sum(n)                                as "كل العناصر",
       sum(n) filter (where not hit)         as "عناصر لا تُحتسب لأحد"
  from m;
