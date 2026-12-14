-- ============================================================
--  إعادة إحكام سجلّ الجهات — عكسُ `perf-entities-open.sql`
--  ------------------------------------------------------------
--  يُشغَّل متى أُريد إغلاق ما فُتح:
--    · تعديل الجهة ونقاط تواصلها ⇐ من يتولّاها، أو صاحب صلاحية
--      «تحرير الجهات»
--    · إنشاء جهةٍ في السجلّ وحذفُها ⇐ صاحب الصلاحية وحده
--
--  ونقل الجهة إلى زميل **يبقى مفتوحاً** لمن يتولّاها — لم يكن
--  جزءاً مما أُغلق، وحارسُه القديم لا يُعاد.
--
--  idempotent وليس فيه حذف بيانات.
-- ============================================================

drop policy if exists "perf_ent_write" on public.perf_entities;
drop policy if exists "perf_ent_upd"   on public.perf_entities;
drop policy if exists "perf_ent_ins"   on public.perf_entities;
drop policy if exists "perf_ent_del"   on public.perf_entities;

create policy "perf_ent_upd" on public.perf_entities
  for update to authenticated
  using      (public.perf_has_scope('entities:edit') or public.perf_owns_entity(id))
  with check (public.perf_has_scope('entities:edit') or public.perf_owns_entity(id));

create policy "perf_ent_ins" on public.perf_entities
  for insert to authenticated
  with check (public.perf_has_scope('entities:edit'));

create policy "perf_ent_del" on public.perf_entities
  for delete to authenticated
  using (public.perf_has_scope('entities:edit'));

drop policy if exists "perf_con_write" on public.perf_contacts;
create policy "perf_con_write" on public.perf_contacts
  for all to authenticated
  using      (public.perf_has_scope('entities:edit') or public.perf_owns_entity(entity_id))
  with check (public.perf_has_scope('entities:edit') or public.perf_owns_entity(entity_id));

-- ---------- المراجعة ----------
select c.relname as "الجدول", p.polname as "السياسة",
       case p.polcmd when 'r' then 'قراءة' when 'a' then 'إضافة'
                     when 'w' then 'تعديل' when 'd' then 'حذف' else 'الكل' end as "النوع",
       pg_get_expr(p.polqual, p.polrelid) as "الشرط"
  from pg_policy p join pg_class c on c.oid = p.polrelid
 where c.relname in ('perf_entities', 'perf_contacts')
 order by 1, 2;
