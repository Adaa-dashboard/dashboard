-- ============================================================
--  من يتولّى الجهة يحدّثها كاملةً — بلا صلاحية «تحرير الجهات»
--  ------------------------------------------------------------
--  كان الاستشاري يعدّل نقاط تواصل جهته ولا يعدّل **اسمها** ولا
--  **ينقلها** لزميل، فتظهر له «تعديل اسم الجهة لصاحب صلاحية
--  تحرير الجهات». وأقرب الناس إلى صحّة بيانات الجهة من يتولّاها.
--
--  ما يفتحه هذا الملف لمن يتولّى الجهة:
--    · تعديل **اسم الجهة** وقطاعها وتصنيفها
--    · **نقلها** إلى زميل (تغيير حساب نقطة المركز)، وإضافة بديلٍ
--      من المركز عليها
--
--  وما يبقى بصلاحية «تحرير الجهات» وحدها:
--    · **إنشاء** جهة في السجلّ و**حذفها** منه
--    · أي جهةٍ ليس نقطةَ تواصلها — سياسة `perf_con_write` تمنع
--      حتى إضافة نقطةٍ عليها، فلا يستولي أحدٌ على جهة غيره
--
--  idempotent وليس فيه حذف بيانات.
-- ============================================================

-- ١) الجهة نفسها: التعديل لمن يتولّاها، والإنشاء والحذف للصلاحية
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

-- ٢) نقل الجهة إلى زميل: يُرفع الحارس الذي كان يمنعه
--    (الاستيلاء على جهة غيرك يبقى ممنوعاً بسياسة `perf_con_write`:
--     من لا يتولّى الجهة لا يُدرج عليها نقطةً أصلاً)
drop trigger  if exists perf_contacts_guard_t on public.perf_contacts;
drop function if exists public.perf_contacts_guard();

-- ---------- المراجعة ----------
select polname as "السياسة",
       case polcmd when 'r' then 'قراءة' when 'a' then 'إضافة'
                   when 'w' then 'تعديل' when 'd' then 'حذف' else 'الكل' end as "النوع",
       pg_get_expr(polqual, polrelid)      as "الشرط",
       pg_get_expr(polwithcheck, polrelid) as "شرط الكتابة"
  from pg_policy where polrelid = 'public.perf_entities'::regclass
 order by polname;

select count(*) as "حارس النقل (المتوقَّع 0)"
  from pg_trigger
 where tgrelid = 'public.perf_contacts'::regclass
   and tgname = 'perf_contacts_guard_t';
