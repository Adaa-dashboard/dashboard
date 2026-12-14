-- ============================================================
--  سجلّ الجهات مفتوحٌ لكل من دخل المنصة
--  ------------------------------------------------------------
--  بطلب صاحبة المنصة: «خلها مفتوحة بعدين نقفلها». فكل حسابٍ نشط
--  يعدّل أي جهة وأي نقطة تواصل، ويضيف جهةً جديدة، **ويحذف**.
--
--  ⚠️ الحذف يُسقط معه كل نقاط تواصل الجهة ولا تراجع عنه، وصار
--     متاحاً للجميع. ومتى أردتِ إعادة الإحكام: شغّلي
--     `supabase/perf-entities-lock.sql` — يعيد الحال إلى:
--     التعديل لمن يتولّى الجهة، والإنشاء والحذف لصاحب صلاحية
--     «تحرير الجهات» وحده.
--
--  والقراءة كما هي: لكل من دخل.
--  idempotent وليس فيه حذف بيانات.
-- ============================================================

drop policy if exists "perf_ent_write" on public.perf_entities;
drop policy if exists "perf_ent_upd"   on public.perf_entities;
drop policy if exists "perf_ent_ins"   on public.perf_entities;
drop policy if exists "perf_ent_del"   on public.perf_entities;
create policy "perf_ent_write" on public.perf_entities
  for all to authenticated
  using (public.perf_signed_in()) with check (public.perf_signed_in());

drop policy if exists "perf_con_write" on public.perf_contacts;
create policy "perf_con_write" on public.perf_contacts
  for all to authenticated
  using (public.perf_signed_in()) with check (public.perf_signed_in());

-- وحارس النقل مرفوعٌ أصلاً — يُرفع هنا كذلك إن لم يكن
drop trigger  if exists perf_contacts_guard_t on public.perf_contacts;
drop function if exists public.perf_contacts_guard();

-- ---------- المراجعة ----------
select c.relname as "الجدول", p.polname as "السياسة",
       case p.polcmd when 'r' then 'قراءة' when 'a' then 'إضافة'
                     when 'w' then 'تعديل' when 'd' then 'حذف' else 'الكل' end as "النوع",
       pg_get_expr(p.polqual, p.polrelid) as "الشرط"
  from pg_policy p join pg_class c on c.oid = p.polrelid
 where c.relname in ('perf_entities', 'perf_contacts')
 order by 1, 2;
