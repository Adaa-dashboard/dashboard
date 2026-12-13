-- ============================================================
--  جودة ملاحظات الأداء — توزيع ما قُيِّم في **الربع الثاني 2026م**
--  ------------------------------------------------------------
--  558 عنصراً متعثراً: 229 مؤشراً و329 مبادرة، بأجزاء كلٍّ منهما.
--  (الربع الثالث أُدخل في `perf-notesq-q3-2026.sql`.)
--
--  اسم الربع **يُقرأ من صفوفه الموجودة** لا يُكتب هنا: لو كُتب
--  «الربع الثاني 2026» وكان المخزَّن «الربع الثاني 2026م» لظهر
--  ربعان في الشريط بدل واحد.
--
--  يُشغَّل مرة واحدة من SQL Editor · idempotent.
-- ============================================================

with q as (
  select data->>'quarter' as q
    from public.perf_items
   where section = 'notesq'
     and data->>'quarter' like '%الثاني%'
     and data->>'quarter' like '%2026%'
   group by 1
   order by count(*) desc
   limit 1
)
insert into public.perf_items (section, id, ord, data)
select 'notesq', v.id, v.ord,
       jsonb_build_object(
         'quarter', (select q from q),
         'row',   'br',
         'grp',   v.grp,
         'label', v.label,
         'n',     v.n,
         'tone',  v.tone
       )
  from (values
    ('nq-q2-2026-br-k1', 30, 'kpi',  'مؤشر محقق جزئياً للمستهدف',            71,  'wt'),
    ('nq-q2-2026-br-k2', 31, 'kpi',  'مؤشر غير محقق للمستهدف',               45,  'no'),
    ('nq-q2-2026-br-k3', 32, 'kpi',  'مؤشر لم تُسلَّم له قيمة فعلية/مستهدفة', 113, 'na'),
    ('nq-q2-2026-br-i1', 33, 'init', 'مبادرة متأخرة عن المسار',              54,  'wt'),
    ('nq-q2-2026-br-i2', 34, 'init', 'مبادرة متأخرة جداً عن المسار',          275, 'no')
  ) as v(id, ord, grp, label, n, tone)
 where exists (select 1 from q)
on conflict (section, id) do update
  set data = excluded.data, ord = excluded.ord, updated_at = now();

-- ---------- التحقّق ----------
-- المتوقَّع: صفٌّ للربع الثاني فيه 5 صفوف توزيع مجموعها 558،
-- والربع الثالث 6 صفوف مجموعها 588.
select data->>'quarter'                       as "الربع",
       count(*)                               as "صفوف التوزيع",
       sum((data->>'n')::int)                 as "مجموع العناصر"
  from public.perf_items
 where section = 'notesq' and data->>'row' = 'br'
 group by 1
 order by 1;

-- وإن لم يُدرَج شيء فاسم الربع مختلف — هذه قائمة الأرباع كما هي:
select data->>'quarter' as "الربع", count(*) as "عدد الصفوف"
  from public.perf_items
 where section = 'notesq' and coalesce(data->>'quarter','') <> ''
 group by 1
 order by 1;
