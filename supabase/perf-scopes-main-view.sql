-- ============================================================
--  اطّلاعٌ للجميع على صفحات «العناوين الأساسية»
--  ------------------------------------------------------------
--  كل حساب نشط يرى الصفحات السبع:
--    جلسات مراجعة الأداء · الاستراتيجيات الوطنية · الاستراتيجية
--    المؤسسية · المخرجات الوطنية · أعمال قياس تجربة المستفيد ·
--    المشاريع الاستراتيجية · جودة ملاحظات الأداء
--
--  **اطّلاعٌ فقط**: صلاحيات التحرير (`…:edit`) لا تُمسّ، فمن كان
--  يحرّر قسمه يبقى، ومن لم يكن لا يصير. ولا تُسحب صلاحية من أحد:
--  الإضافة فقط، فالملف آمن التكرار ولا يمسّ بياناً.
--
--  يُشغَّل مرة واحدة من SQL Editor.
-- ============================================================

update public.perf_users
   set scopes = (
     select array(select distinct unnest(
       coalesce(scopes, '{}') ||
       array['sessions','natstrat','inststrat','outputs','cx','projects','notesq']
     ))
   )
 where active;

-- ---------- المراجعة بعد التشغيل ----------
-- المتوقَّع: «نعم» في الأعمدة السبعة لكل حساب نشط
select display_name                     as "الاسم",
       ('sessions'  = any(scopes))      as "الجلسات",
       ('natstrat'  = any(scopes))      as "الوطنية",
       ('inststrat' = any(scopes))      as "المؤسسية",
       ('outputs'   = any(scopes))      as "المخرجات",
       ('cx'        = any(scopes))      as "تجربة المستفيد",
       ('projects'  = any(scopes))      as "المشاريع",
       ('notesq'    = any(scopes))      as "ملاحظات الأداء"
  from public.perf_users
 where active
 order by display_name;

-- وحسابٌ واحدٍ ينقصه شيء؟ هذا يكشفه (المتوقَّع: لا صفوف)
select display_name as "الاسم",
       array(select unnest(array['sessions','natstrat','inststrat','outputs',
                                 'cx','projects','notesq'])
             except select unnest(coalesce(scopes,'{}'))) as "الناقص"
  from public.perf_users
 where active
   and not (array['sessions','natstrat','inststrat','outputs','cx','projects','notesq']
            <@ coalesce(scopes,'{}'));
