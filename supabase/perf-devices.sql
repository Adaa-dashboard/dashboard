-- ============================================================
--  الأجهزة الداخلة — من يدخل بأي حساب، ومن أي جهاز، ومتى
--  ------------------------------------------------------------
--  لكل متصفحٍ جلسةٌ مجهولة واحدة في `perf_sessions`، فالصفُّ الواحد
--  = جهازٌ داخلٌ بحساب. كان الجدول لا يحفظ شيئاً عن الجهاز ولا عن
--  آخر نشاطٍ له، فتعذّر أن يُعرف: كم جهازاً يدخل بحسابي؟
--
--  يُشغَّل من SQL Editor مرةً واحدة · idempotent · لا يحذف بيانات
--  (إلا الجلسات المهجورة التي مضى عليها ٦٠ يوماً بلا نشاط، في آخره).
-- ============================================================

-- ------------------------------------------------------------
--  ١) أعمدة الجهاز وزمنه
-- ------------------------------------------------------------
alter table public.perf_sessions
  add column if not exists agent      text,
  add column if not exists first_seen timestamptz not null default now(),
  add column if not exists last_seen  timestamptz not null default now();

-- الصفوف القديمة: أقدم ما نعرفه عنها وقتُ منحها
update public.perf_sessions
   set first_seen = granted_at, last_seen = granted_at
 where first_seen > granted_at;

-- ------------------------------------------------------------
--  ٢) تسجيل الجهاز وآخر نشاط — يستدعيها العميل عند كل فتح
--     اسم الجهاز يصل من المتصفح («Windows · Chrome»)، ولا يُمسح
--     المسجَّل إن جاء فارغاً.
-- ------------------------------------------------------------
create or replace function public.perf_touch(p_agent text default null)
returns void language sql security definer set search_path = public as $$
  update public.perf_sessions
     set last_seen = now(),
         agent = coalesce(nullif(btrim(p_agent), ''), agent)
   where user_id = auth.uid();
$$;
revoke all on function public.perf_touch(text) from public, anon;
grant execute on function public.perf_touch(text) to authenticated;

-- ------------------------------------------------------------
--  ٣) الخروج يُنهي الجلسة فعلاً
--     كان الخروج يمسح جلسة المتصفح وحدها ويبقي الصفَّ هنا، فتبدو
--     أجهزةٌ داخلةً وهي خارجة.
-- ------------------------------------------------------------
create or replace function public.perf_logout()
returns void language sql security definer set search_path = public as $$
  delete from public.perf_sessions where user_id = auth.uid();
$$;
revoke all on function public.perf_logout() from public, anon;
grant execute on function public.perf_logout() to authenticated;

-- ------------------------------------------------------------
--  ٤) أجهزتي أنا — لكل مستخدمٍ أن يرى من يدخل بحسابه
-- ------------------------------------------------------------
create or replace function public.perf_my_devices()
returns table (id uuid, agent text, first_seen timestamptz,
               last_seen timestamptz, is_current boolean)
language sql stable security definer set search_path = public as $$
  select s.user_id, s.agent, s.first_seen, s.last_seen, s.user_id = auth.uid()
    from public.perf_sessions s
   where s.app_user_id = (
     select app_user_id from public.perf_sessions where user_id = auth.uid()
   )
   order by s.last_seen desc;
$$;
revoke all on function public.perf_my_devices() from public, anon;
grant execute on function public.perf_my_devices() to authenticated;

-- ------------------------------------------------------------
--  ٥) كل الأجهزة — لصاحب صلاحية «سجل النشاط» (audit) وحده
-- ------------------------------------------------------------
create or replace function public.perf_devices_all()
returns table (id uuid, username text, name text, role text, agent text,
               first_seen timestamptz, last_seen timestamptz, is_current boolean)
language sql stable security definer set search_path = public as $$
  select s.user_id, s.username, s.display_name, s.role, s.agent,
         s.first_seen, s.last_seen, s.user_id = auth.uid()
    from public.perf_sessions s
   where public.perf_has_scope('audit')
   order by s.last_seen desc;
$$;
revoke all on function public.perf_devices_all() from public, anon;
grant execute on function public.perf_devices_all() to authenticated;

-- ------------------------------------------------------------
--  ٦) إخراج جهاز — جلستي أنا، أو أيُّ جلسة لصاحب «audit»
--     حذفُ الصفّ يُسقط كل صلاحيات ذلك المتصفح فوراً: سياسات RLS
--     كلها تسأل `perf_sessions` عن هويّته، فلا يقرأ ولا يكتب.
-- ------------------------------------------------------------
create or replace function public.perf_device_end(p_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_mine bigint; v_ok boolean;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select app_user_id into v_mine
    from public.perf_sessions where user_id = auth.uid();
  select (public.perf_has_scope('audit') or s.app_user_id = v_mine) into v_ok
    from public.perf_sessions s where s.user_id = p_id;
  if not coalesce(v_ok, false) then return false; end if;
  delete from public.perf_sessions where user_id = p_id;
  return true;
end;
$$;
revoke all on function public.perf_device_end(uuid) from public, anon;
grant execute on function public.perf_device_end(uuid) to authenticated;

-- ------------------------------------------------------------
--  ٧) الجلسات المهجورة — ستون يوماً بلا نشاط
--     تُشغَّل هنا مرةً، وتُعاد متى شئتِ من SQL Editor.
-- ------------------------------------------------------------
create or replace function public.perf_devices_prune(p_days int default 60)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from public.perf_sessions
   where last_seen < now() - make_interval(days => greatest(7, p_days));
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.perf_devices_prune(int) from public, anon, authenticated;

select public.perf_devices_prune(60) as "جلسات مهجورة حُذفت";

-- ------------------------------------------------------------
--  للتحقّق بعد التشغيل: من يدخل بأي حساب الآن
-- ------------------------------------------------------------
-- select username as "الحساب", count(*) as "أجهزة",
--        max(last_seen) as "آخر نشاط"
--   from public.perf_sessions group by username order by 2 desc;
