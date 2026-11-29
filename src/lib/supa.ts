"use client";

import { createClient, SupabaseClient } from "@supabase/supabase-js";

/* مفتاح النشر وعنوان المشروع ليسا سرّاً: يظهران لأي أحد يفتح اللوحة،
   تماماً كما في لوحة متابعة المشروع. الحماية الحقيقية في سياسات RLS
   داخل قاعدة البيانات، لا في إخفاء المفتاح. */
export const SB_URL = "https://kzmlrwsvvnbnumwjfrwq.supabase.co";
export const SB_KEY = "sb_publishable_nwT0c1Eg4Z8i7bZCklx6DQ_KmrhlzwX";

let client: SupabaseClient | null = null;
export function sb(): SupabaseClient {
  if (!client) {
    client = createClient(SB_URL, SB_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: "adaa-perf-auth" },
    });
  }
  return client;
}

/** جلسة مجهولة تُنشأ مرة واحدة لكل جهاز — هي حامل هوية الدخول. */
export async function ensureAnon(): Promise<void> {
  const s = sb();
  const { data } = await s.auth.getSession();
  if (!data.session) await s.auth.signInAnonymously();
}

export type Me = {
  id: string;
  name: string;
  username: string;
  role: "admin" | "manager";
  sectorIds: string[];
};

/** من أنا؟ يُقرأ من جدول الجلسات — لا يُصدَّق ما في المتصفح. */
export async function whoAmI(): Promise<Me | null> {
  const s = sb();
  const { data: sess } = await s.auth.getSession();
  if (!sess.session) return null;
  const { data, error } = await s
    .from("perf_sessions")
    .select("app_user_id, username, display_name, role, sector_ids")
    .maybeSingle();
  if (error || !data) return null;
  return {
    id: String(data.app_user_id),
    name: data.display_name,
    username: data.username,
    role: data.role,
    sectorIds: data.sector_ids || [],
  };
}

/** اسمٌ مختصرٌ للجهاز من ترويسة المتصفح — «Windows · Chrome».
    لا يُجمع منه ما يُعرّف الشخص: نظامُه ومتصفّحه لا غير، وهو ما
    يُفرّق جهازاً عن جهاز في قائمة «من يدخل بحسابي». */
export function deviceName(): string {
  if (typeof navigator === "undefined") return "";
  const ua = navigator.userAgent || "";
  const os =
    /iPhone/.test(ua) ? "iPhone"
    : /iPad/.test(ua) ? "iPad"
    : /Android/.test(ua) ? "Android"
    : /Macintosh|Mac OS/.test(ua) ? "Mac"
    : /Windows/.test(ua) ? "Windows"
    : /Linux/.test(ua) ? "Linux"
    : "جهاز";
  const br =
    /Edg\//.test(ua) ? "Edge"
    : /OPR\/|Opera/.test(ua) ? "Opera"
    : /Chrome\//.test(ua) ? "Chrome"
    : /Firefox\//.test(ua) ? "Firefox"
    : /Safari\//.test(ua) ? "Safari"
    : "متصفح";
  return `${os} · ${br}`;
}

/** تسجيل الجهاز وآخر نشاطٍ له — تُستدعى عند كل فتحٍ للوحة وبعد
    الدخول. تُبتلع أخطاؤها: لو لم يُنصَّب ملف `perf-devices.sql`
    بعد لم تتعطّل اللوحة لأجل سطرٍ في سجلّ الأجهزة. */
export async function touchDevice(): Promise<void> {
  try {
    await sb().rpc("perf_touch", { p_agent: deviceName() });
  } catch {
    /* لا شيء */
  }
}

export async function signOut(): Promise<void> {
  /* الصفُّ في `perf_sessions` يُحذف أولاً، وإلا بقي الجهاز ظاهراً
     في قائمة الأجهزة الداخلة وهو خارج */
  try {
    await sb().rpc("perf_logout");
  } catch {
    /* لا شيء */
  }
  await sb().auth.signOut();
}
