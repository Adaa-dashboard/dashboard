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

-- ٣) رقم «جودة الملاحظات» للمنصة كلها كما تحسبه الصفحة لحساب
--    مدير الإدارة (نطاقه «المنصة كلها» لا جهاته) — ولماذا يختلف
--    عن الرقم لو طابقت كل الأسماء
with q as (
  select data->>'entity' as nm,
         (data->>'total')::numeric as n,
         (data->>'pct')::numeric   as p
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
  select nm, n, p, (public.perf_norm_name(nm) in (select k from reg)) as hit from q
)
select round(sum(n * p) filter (where hit)
             / nullif(sum(n) filter (where hit), 0))  as "ما تعرضه الصفحة ٪",
       round(sum(n * p) / nullif(sum(n), 0))          as "لو طابقت كل الأسماء ٪",
       count(*) filter (where not hit)                as "أسماء لم تطابق",
       sum(n) filter (where not hit)                  as "عناصرها"
  from m;

-- ٤) جهات موظفٍ بعينه ورقمه لو كان نطاقه «جهاته» — غيّري الاسم
with me as (
  select id from public.perf_users
   where public.perf_norm_name(display_name) = public.perf_norm_name('سلطانه العرجاني')
), mine as (
  select distinct e.name
    from public.perf_contacts c
    join public.perf_entities e on e.id = c.entity_id and e.active
   where c.side = 'نحن' and c.user_id in (select id from me)
), q as (
  select data->>'entity' as nm,
         (data->>'total')::numeric as n,
         (data->>'pct')::numeric   as p
    from public.perf_items
   where section = 'notesq' and data->>'row' = 'ent'
     and data->>'quarter' like '%الثالث%'
)
select q.nm as "الجهة", q.n as "عناصرها", q.p as "أداؤها ٪"
  from q join mine m on public.perf_norm_name(m.name) = public.perf_norm_name(q.nm)
 order by q.n desc;
