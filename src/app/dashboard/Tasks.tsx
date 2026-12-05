"use client";

import { apiFetch } from "@/lib/api";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IconReply } from "./icons";
import { publishUndo } from "@/lib/undoBus";

type State = "ok" | "risk" | "hold" | "done";
type Priority = "high" | "mid" | "low";

type Kind = "task" | "assignment";
type Reply = { id: string; text: string; byName: string; at: string };
type Update = { id: string; text: string; byName: string; at: string; replies?: Reply[] };
type Task = {
  id: string;
  title: string;
  description?: string;
  assigneeId: string;
  priority: Priority;
  dueDate: string;
  indicatorId?: string;
  state: State;
  kind: Kind;
  updates: Update[];
  createdById: string;
  createdAt: string;
  /** تاريخ ورود التكليف — إن غاب فتاريخ الإدخال */
  assignedAt?: string;
  completedAt?: string;
};
type Person = { id: string; name: string; role: string };
type Indicator = { id: string; name: string };

const STATE_COLOR: Record<State | "late", string> = {
  ok: "#1a9d5c",
  risk: "#e0971a",
  /* المعلَّقة رصاصية: موقوفة بانتظار غيرها، فلا هي متأخرة ولا على المسار */
  hold: "#8b96a0",
  done: "#8a9a95",
  late: "#d34a4a",
};

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}
function daysBetween(a: string, b: string) {
  return Math.round((new Date(a).getTime() - new Date(b).getTime()) / 86400000);
}
function arDays(n: number) {
  if (n === 1) return "يوم";
  if (n === 2) return "يومان";
  if (n <= 10) return `${n} أيام`;
  return `${n} يومًا`;
}

/** العمود الذي يقع فيه البند: مكتمل · معلَّق · متأخر · هذا الأسبوع · البقية.
    التكاليف بلا عمود «هذا الأسبوع»، فما يقع فيه يذهب للعمود الأول
    وإلا اختفى من اللوحة تماماً. */
function columnOf(t: Task, withWeek = true): "done" | "hold" | "late" | "week" | "main" {
  if (t.state === "done") return "done";
  /* المعلَّق قبل حساب التأخير: موعده مضى لأنه موقوف، لا لأن أحداً تأخّر عنه */
  if (t.state === "hold") return "hold";
  /* بلا موعدٍ محدد: لا يتأخّر ولا يُستحقّ هذا الأسبوع — يبقى في
     العمود العام حتى يُحدَّد له موعد */
  if (!t.dueDate) return "main";
  const d = daysBetween(t.dueDate, todayISO());
  if (d < 0) return "late";
  if (withWeek && d <= 7) return "week";
  return "main";
}

/** بند هذا الشهر: موعده في الشهر الجاري، أو مضى موعده ولم يُغلق —
    فالمتأخر شأن اليوم لا شأن الشهر الماضي، ولا يختفي من «نظرة عامة» */
function thisMonth(t: Task): boolean {
  const d = String(t.dueDate || "");
  if (d.slice(0, 7) === todayISO().slice(0, 7)) return true;
  return t.state !== "done" && t.state !== "hold" && !!d && d < todayISO();
}

function leftText(t: Task): string {
  if (t.state === "done") return "اكتملت";
  if (t.state === "hold") return "معلَّقة";
  if (!t.dueDate) return "بلا موعد محدد";
  const d = daysBetween(t.dueDate, todayISO());
  if (d < 0) return `متأخرة ${arDays(-d)}`;
  if (d === 0) return "تنتهي اليوم";
  return `باقٍ ${arDays(d)}`;
}

/* اللوحة نفسها تخدم نوعين: المهام الداخلية البسيطة، والتكاليف الواردة
   من الديوان أو جهة أعلى. الفرق في التسمية والمكان لا في الآلية. */
export default function Tasks({
  meId,
  isAdmin,
  indicators,
  t,
  kind = "task",
  limit = 0,
  monthOnly = false,
  onlyMine = false,
  focusId,
  onFocusDone,
}: {
  meId: string;
  isAdmin: boolean;
  indicators: Indicator[];
  t: (ar: string, en: string) => string;
  kind?: Kind;
  /** أعلى عدد بطاقات في كل عمود قبل «عرض الكل» — 0 = بلا حدّ */
  limit?: number;
  /** «نظرة عامة»: هذا الشهر وحده — والبقية في صفحة التكاليف والمهام */
  monthOnly?: boolean;
  /** يرى ما أُسند إليه أو ما أنشأه وحده — ما لم يُمنح «كل المهام» */
  onlyMine?: boolean;
  /** فتح بند بعينه مباشرة (قادم من زر «عرض» في آخر التحديثات) */
  focusId?: string | null;
  onFocusDone?: () => void;
}) {
  const asg = kind === "assignment";
  /* **المهمة الشخصية لا تُشارَك**: يراها صاحبها ومن أسندها فقط،
     مهما كانت صلاحية المُطّلع — فصلاحية «كل المهام» (`tasks:all`)
     كانت تُظهر مهام كل موظف في صفحة المهام. والتكاليف تبقى مشتركة
     فهي واردةٌ للمركز لا مهامُ أشخاص. (الحماية الحقيقية في RLS) */
  const mineOnly = onlyMine || !asg;
  const L = {
    one: asg ? t("تكليف", "Assignment") : t("مهمة", "Task"),
    many: asg ? t("التكاليف", "Assignments") : t("المهام", "Tasks"),
    add: asg ? t("تكليف جديد", "New assignment") : t("مهمة جديدة", "New task"),
    none: asg ? t("لا توجد تكاليف بعد", "No assignments yet") : t("لا توجد مهام بعد", "No tasks yet"),
    hint: asg
      ? t("تُسجَّل التكاليف الواردة وتُسند لمن يتابعها.", "Log the first assignment.")
      : t("تُنشأ المهام وتُسند لمن ينفّذها.", "Create the first task and assign it."),
  };
  const [tasks, setTasks] = useState<Task[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [onlyDone, setOnlyDone] = useState(false);
  const [open, setOpen] = useState<Task | null>(null);
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState("");
  const [showAll, setShowAll] = useState(false);
  const busId = useRef(`tasks:${kind}:${Math.random().toString(36).slice(2)}`).current;
  useEffect(() => () => publishUndo(busId, null), [busId]);

  const load = useCallback(async () => {
    const r = await apiFetch("/api/tasks").then((x) => x.json());
    const all: Task[] = r.tasks || [];
    setTasks(
      all
        .filter((x) => (x.kind === "assignment" ? "assignment" : "task") === kind)
        .filter((x) => !mineOnly || x.assigneeId === meId || x.createdById === meId)
    );
    setPeople(r.people || []);
    setLoaded(true);
  }, [kind, mineOnly, meId]);

  useEffect(() => {
    load();
  }, [load]);

  // فتح البند المطلوب من «آخر التحديثات» متى ما وصلت البيانات
  useEffect(() => {
    if (!focusId || !loaded) return;
    const hit = tasks.find((x) => x.id === focusId);
    if (hit) setOpen(hit);
    onFocusDone?.();
  }, [focusId, loaded, tasks, onFocusDone]);

  /* صفوفٌ تجريبية أضافها من جرّب المنصة قبل أن يُزال زرّ الإضافة —
     تُعرف بمعرّفها `tsk-demo-` ويبقى لها زرّ حذفٍ وحده */
  const hasDemo = tasks.some((x) => x.id.startsWith("tsk-demo-"));
  const [demoBusy, setDemoBusy] = useState(false);

  async function clearDemo() {
    if (!confirm(t("حذف التكاليف التجريبية؟", "Delete demo assignments?"))) return;
    setDemoBusy(true);
    const r = await apiFetch("/api/tasks/demo?kind=assignment", { method: "DELETE" }).then((x) => x.json());
    setDemoBusy(false);
    if (r.error) {
      setErr(r.error);
      return;
    }
    load();
  }

  const nameOf = useCallback(
    (id: string) => people.find((p) => p.id === id)?.name || "—",
    [people]
  );

  /* «نظرة عامة» تعرض بنود الشهر، والصفحة تعرض كل شيء — والمحفوظ
     واحد لا يُمسّ: الفرق في العرض لا في البيانات */
  const scoped = useMemo(() => (monthOnly ? tasks.filter(thisMonth) : tasks), [tasks, monthOnly]);

  const cols = useMemo(() => {
    const src = onlyDone ? scoped.filter((x) => x.state === "done") : scoped;
    const g: Record<string, Task[]> = { main: [], week: [], late: [], hold: [], done: [] };
    for (const x of src) g[columnOf(x, !asg)].push(x);
    g.main.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    /* ما لا موعد له يذهب لآخر العمود: الترتيب بالموعد، والفارغ
       يسبق كل تاريخ في المقارنة النصية لو تُرك كما هو */
    const byDue = (a: Task, b: Task) =>
      (a.dueDate || "9999-12-31").localeCompare(b.dueDate || "9999-12-31");
    g.week.sort(byDue);
    g.late.sort(byDue);
    g.hold.sort(byDue);
    g.done.sort((a, b) => (b.completedAt || "").localeCompare(a.completedAt || ""));
    return g;
  }, [scoped, onlyDone, asg]);

  async function saveReply(task: Task, updateId: string, text: string) {
    const r = await apiFetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ replyTo: updateId, text }),
    }).then((x) => x.json());
    if (r.error) {
      setErr(r.error);
      return;
    }
    const fresh = await apiFetch("/api/tasks").then((x) => x.json());
    const all: Task[] = fresh.tasks || [];
    setTasks(
      all
        .filter((x) => (x.kind === "assignment" ? "assignment" : "task") === kind)
        .filter((x) => !mineOnly || x.assigneeId === meId || x.createdById === meId)
    );
    setOpen(all.find((x) => x.id === task.id) || null);
  }

  /* الحذف نهائي ولا تراجع فيه، فيسبقه تأكيد باسم البند.
     الصلاحية الحقيقية في RLS: من سجّل البند أو مدير الإدارة. */
  async function removeTask(task: Task) {
    const q = asg
      ? t(`حذف التكليف «${task.title}» نهائياً؟`, `Delete assignment "${task.title}"?`)
      : t(`حذف المهمة «${task.title}» نهائياً؟`, `Delete task "${task.title}"?`);
    if (!confirm(q)) return;
    setErr("");
    const r = await apiFetch(`/api/tasks/${task.id}`, { method: "DELETE" }).then((x) => x.json());
    if (r.error) {
      setErr(r.error);
      return;
    }
    setOpen(null);
    load();
    /* البند محفوظ عندنا كما كان، فسهم التراجع يعيده بمعرّفه
       وتحديثاته — لا نسخة جديدة منه */
    publishUndo(busId, {
      kind: "delete",
      label: task.title,
      run: async () => {
        const back = await apiFetch("/api/tasks/restore", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ task }),
        }).then((x) => x.json());
        publishUndo(busId, null);
        if (back.error) {
          setErr(back.error);
          return back.error as string;
        }
        load();
        return null;
      },
    });
  }

  async function saveState(task: Task, state: State, text: string) {
    const r = await apiFetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state, text }),
    }).then((x) => x.json());
    if (r.error) {
      setErr(r.error);
      return;
    }
    setOpen(null);
    load();
  }

  const ALL_COLS: {
    key: "main" | "week" | "late" | "hold" | "done";
    title: string;
    hint: string;
    color: string;
  }[] = [
    { key: "main", title: L.many, hint: t("الأحدث أولاً", "Newest first"), color: "#016b5f" },
    {
      key: "week",
      title: t("المتوقع تسليمها هذا الأسبوع", "Due this week"),
      hint: t("خلال 7 أيام", "Within 7 days"),
      color: "#e0971a",
    },
    { key: "late", title: t("المتأخرة", "Overdue"), hint: t("تجاوزت موعدها", "Past due"), color: "#d34a4a" },
    /* بلا سطر شرح — بطلب المستخدمة */
    { key: "hold", title: t("المعلقة", "On hold"), hint: "", color: STATE_COLOR.hold },
    { key: "done", title: t("المكتملة", "Completed"), hint: t("أُغلقت", "Closed"), color: "#5aaba2" },
  ];
  // التكاليف ترد من جهة أعلى ومواعيدها معلومة، فعمود «هذا الأسبوع» زائد فيها
  const COLS = asg ? ALL_COLS.filter((c) => c.key !== "week") : ALL_COLS;

  return (
    <div>
      <div className="toolbar">
        <div className="chips">
          <button className={`chip ${!onlyDone ? "on" : ""}`} onClick={() => setOnlyDone(false)}>
            {t("الكل", "All")} · {scoped.length}
          </button>
          <button className={`chip ${onlyDone ? "on" : ""}`} onClick={() => setOnlyDone(true)}>
            {t("المكتملة", "Completed")} · {scoped.filter((x) => x.state === "done").length}
          </button>
        </div>
        <div style={{ flex: 1 }} />
        {/* زرّ إضافة المثال التجريبي أُزيل من المنصة بطلب صاحبتها —
            ويبقى الحذف لمن أضاف قبل الإزالة فلا تبقى صفوفٌ لا
            سبيل إلى كنسها */}
        {asg && hasDemo && (
          <button className="btn btn-ghost btn-sm" disabled={demoBusy} onClick={clearDemo}>
            {t("حذف البيانات التجريبية", "Remove demo data")}
          </button>
        )}
        <button className="btn btn-sm" onClick={() => setCreating(true)}>
          ＋ {L.add}
        </button>
      </div>

      {err && <div className="alert alert-error">{err}</div>}

      {monthOnly && loaded && tasks.length > scoped.length && (
        <div className="tb-scope">
          {t(
            `تُعرض بنود هذا الشهر — ${scoped.length} من ${tasks.length}. البقية في صفحة «التكاليف والمهام».`,
            `Showing this month — ${scoped.length} of ${tasks.length}.`,
          )}
        </div>
      )}

      {!loaded ? (
        <div className="empty">{t("جارٍ التحميل...", "Loading...")}</div>
      ) : scoped.length === 0 ? (
        <div className="soon">
          <b>{monthOnly && tasks.length ? t("لا شيء في هذا الشهر", "Nothing this month") : L.none}</b>
          {monthOnly && tasks.length
            ? t(`${tasks.length} بنداً في صفحة «التكاليف والمهام».`, `${tasks.length} in the tasks page.`)
            : L.hint}
        </div>
      ) : (
        <div className="tboard" style={{ ["--tcols" as string]: COLS.length }}>
          {COLS.map((c) => (
            <div className="tcol" key={c.key}>
              <div className="tcol-h">
                <i className="gd" style={{ background: c.color }} />
                {c.title}
                <b className="cnt">{cols[c.key].length}</b>
              </div>
              {/* مسافة بديلة للعمود بلا شرح، فتبقى رؤوس الأعمدة على سطر واحد */}
              <div className="tcol-s">{c.hint || "\u00a0"}</div>
              {(limit && !showAll ? cols[c.key].slice(0, limit) : cols[c.key]).map((x) => {
                const col0 = columnOf(x, !asg);
                const late = col0 === "late";
                const col = late ? STATE_COLOR.late : STATE_COLOR[x.state];
                return (
                  <button
                    key={x.id}
                    className={`tk ${asg ? "sm" : ""} ${x.assigneeId === meId ? "mine" : ""}`}
                    onClick={() => setOpen(x)}
                  >
                    <span className="tk-t">{x.title}</span>
                    <span className="tk-m">
                      <span className="av s">{(nameOf(x.assigneeId) || "?").trim().charAt(0)}</span>
                      {nameOf(x.assigneeId)}
                      <span className={`pr ${x.priority === "high" ? "hi" : x.priority === "low" ? "lo" : ""}`}>
                        {x.priority === "high"
                          ? t("عالية", "High")
                          : x.priority === "low"
                            ? t("منخفضة", "Low")
                            : t("متوسطة", "Medium")}
                      </span>
                      {x.assigneeId === meId && <span className="mineflag">{t("مسندة لك", "Yours")}</span>}
                    </span>
                    <span className="tk-f">
                      {x.dueDate && <span className="dt ltr">{x.dueDate}</span>}
                      <span className="lf">{leftText(x)}</span>
                      <span className="stt">
                        <i style={{ background: col }} />
                        {late
                          ? t("متأخرة", "Overdue")
                          : x.state === "done"
                            ? t("مكتملة", "Done")
                            : x.state === "hold"
                              ? t("معلقة", "On hold")
                              : x.state === "risk"
                                ? t("فيها تحدٍ", "At risk")
                                : t("على المسار", "On track")}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {limit > 0 && scoped.length > 0 && (
        (() => {
          const hidden = (["main", "week", "late", "hold", "done"] as const)
            .filter((k) => COLS.some((c) => c.key === k))
            .reduce((n, k) => n + Math.max(0, cols[k].length - limit), 0);
          if (!hidden && !showAll) return null;
          return (
            <div className="tb-more" onClick={() => setShowAll(!showAll)}>
              {showAll
                ? t("عرض أقل ▴", "Show less ▴")
                : t(`عرض الكل (${hidden} أخرى) ▾`, `Show all (${hidden} more) ▾`)}
            </div>
          );
        })()
      )}

      {open && (
        <TaskDetail
          task={open}
          who={nameOf(open.assigneeId)}
          indicatorName={indicators.find((i) => i.id === open.indicatorId)?.name}
          canEdit={isAdmin || open.assigneeId === meId || open.createdById === meId}
          canDelete={isAdmin || open.createdById === meId}
          onClose={() => setOpen(null)}
          onSave={saveState}
          onReply={saveReply}
          onDelete={removeTask}
          t={t}
        />
      )}

      {creating && (
        <NewTask
          kind={kind}
          people={people}
          indicators={indicators}
          onClose={() => setCreating(false)}
          onDone={() => {
            setCreating(false);
            load();
          }}
          t={t}
        />
      )}
    </div>
  );
}

/* ============ تفاصيل المهمة ============ */
function TaskDetail({
  task,
  who,
  indicatorName,
  canEdit,
  canDelete,
  onClose,
  onSave,
  onReply,
  onDelete,
  t,
}: {
  task: Task;
  who: string;
  indicatorName?: string;
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
  onSave: (task: Task, state: State, text: string) => void;
  onReply: (task: Task, updateId: string, text: string) => void;
  onDelete: (task: Task) => void;
  t: (ar: string, en: string) => string;
}) {
  const [state, setState] = useState<State>(task.state);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const late = columnOf(task) === "late";

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal task-modal" onClick={(e) => e.stopPropagation()}>
        <div className="m-h">
          <h3>{task.title}</h3>
          <button className="mx" onClick={onClose} aria-label="close">
            ✕
          </button>
        </div>
        <div className="m-b">
          <div className="dmeta">
            <span>
              <span className="av s">{(who || "?").trim().charAt(0)}</span>
              {who}
            </span>
            <span className={`pr ${task.priority === "high" ? "hi" : task.priority === "low" ? "lo" : ""}`}>
              {task.priority === "high"
                ? t("عالية", "High")
                : task.priority === "low"
                  ? t("منخفضة", "Low")
                  : t("متوسطة", "Medium")}
            </span>
            {task.dueDate && <span className="ltr">📅 {task.dueDate}</span>}
            <span style={{ fontWeight: 700, color: late ? "#b13636" : "var(--ink-2)" }}>{leftText(task)}</span>
          </div>
          {task.description && <div className="dind">{task.description}</div>}
          <div className="dind">
            ◎ {indicatorName ? t(`مرتبطة بـ «${indicatorName}»`, indicatorName) : t("غير مرتبطة بمؤشر", "No linked KPI")}
          </div>

          {canEdit && (
            <>
              <label>{t("الحالة", "Status")}</label>
              <div className="segs">
                {(["ok", "risk", "hold", "done"] as State[]).map((s) => (
                  <button key={s} className={`sg ${state === s ? "on" : ""}`} onClick={() => setState(s)}>
                    {s === "ok"
                      ? t("على المسار", "On track")
                      : s === "risk"
                        ? t("فيها تحدٍ", "At risk")
                        : s === "hold"
                          ? t("معلقة", "On hold")
                          : t("مكتملة", "Done")}
                  </button>
                ))}
              </div>
            </>
          )}

          <label>{t("التحديثات", "Updates")}</label>
          {task.updates.length === 0 ? (
            <div className="empty" style={{ padding: 14 }}>
              {t("لا توجد تحديثات بعد.", "No updates yet.")}
            </div>
          ) : (
            <div className="upl">
              {[...task.updates].reverse().map((u) => (
                <div className="ui" key={u.id}>
                  <span className="av s">{(u.byName || "?").trim().charAt(0)}</span>
                  <div>
                    <b>{u.byName}</b>
                    <span className="dt ltr">{u.at.slice(0, 16).replace("T", " ")}</span>
                    <p>{u.text}</p>

                    {(u.replies || []).map((r) => (
                      <div className="rp" key={r.id}>
                        <span className="av s">{(r.byName || "?").trim().charAt(0)}</span>
                        <div>
                          <b>{r.byName}</b>
                          <span className="dt ltr">{r.at.slice(0, 16).replace("T", " ")}</span>
                          <p>{r.text}</p>
                        </div>
                      </div>
                    ))}

                    {replyTo === u.id ? (
                      <div className="rp-box">
                        <textarea
                          rows={2}
                          autoFocus
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder={t("الرد…", "Write your reply…")}
                        />
                        <div className="rp-act">
                          <button
                            className="btn btn-ghost btn-sm"
                            onClick={() => {
                              setReplyTo(null);
                              setReplyText("");
                            }}
                          >
                            {t("إلغاء", "Cancel")}
                          </button>
                          <button
                            className="btn btn-sm"
                            disabled={!replyText.trim()}
                            onClick={() => {
                              onReply(task, u.id, replyText.trim());
                              setReplyTo(null);
                              setReplyText("");
                            }}
                          >
                            {t("إرسال", "Send")}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button className="rp-btn" onClick={() => setReplyTo(u.id)}>
                        <IconReply /> {t("رد", "Reply")}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {canEdit && (
            <>
              <label>{t("إضافة تحديث", "Add update")}</label>
              <textarea
                rows={3}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={t("ما استجدّ…", "What changed?")}
              />
            </>
          )}
        </div>
        <div className="m-f">
          {canDelete && (
            <button className="btn btn-del btn-sm" onClick={() => onDelete(task)}>
              {t("حذف", "Delete")}
            </button>
          )}
          <div style={{ flex: 1 }} />
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            {t("إغلاق", "Close")}
          </button>
          {canEdit && (
            <button className="btn btn-sm" onClick={() => onSave(task, state, text)}>
              {t("حفظ التحديث", "Save update")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ============ بند جديد: مهمة أو تكليف ============ */
function NewTask({
  kind,
  people,
  indicators,
  onClose,
  onDone,
  t,
}: {
  kind: Kind;
  people: Person[];
  indicators: Indicator[];
  onClose: () => void;
  onDone: () => void;
  t: (ar: string, en: string) => string;
}) {
  const asg = kind === "assignment";
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assigneeId, setAssigneeId] = useState(people[0]?.id || "");
  const [dueDate, setDueDate] = useState(todayISO());
  /* تكليفٌ بلا موعدٍ محدد — بطلب صاحبة المنصة: كثيرٌ من التكاليف
     يَرِد بلا تاريخ انتهاء، وإلزامُ تاريخٍ يجعله متأخراً بلا ذنب */
  const [noDue, setNoDue] = useState(false);
  /* تاريخ ورود التكليف — غير تاريخ إدخاله المنصة. تكليفٌ قديم
     يُدخَل اليوم ليس «جديداً»، فهذا التاريخ هو ما يحكم */
  const [assignedAt, setAssignedAt] = useState(todayISO());
  const [priority, setPriority] = useState<Priority>("mid");
  const [indicatorId, setIndicatorId] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setErr("");
    const r = await apiFetch("/api/tasks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title, description, assigneeId, dueDate: noDue ? null : dueDate,
        priority, indicatorId, kind,
        assignedAt: asg ? assignedAt : "",
      }),
    }).then((x) => x.json());
    setBusy(false);
    if (r.error) {
      setErr(r.error);
      return;
    }
    onDone();
  }

  const who = people.find((p) => p.id === assigneeId)?.name || "";

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal task-modal" onClick={(e) => e.stopPropagation()}>
        <div className="m-h">
          <h3>{asg ? t("تكليف جديد", "New assignment") : t("مهمة جديدة", "New task")}</h3>
          <button className="mx" onClick={onClose} aria-label="close">
            ✕
          </button>
        </div>
        <div className="m-b">
          {err && <div className="alert alert-error">{err}</div>}

          <label>{asg ? t("عنوان التكليف", "Title") : t("عنوان المهمة", "Title")}</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} />

          <label>
            {t("الوصف", "Description")} <span className="opt">{t("اختياري", "optional")}</span>
          </label>
          <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />

          <div className="m2">
            <div>
              <label>{t("المسؤول", "Assignee")}</label>
              <select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label>{t("تاريخ النهاية", "Due date")}</label>
              <input
                type="date"
                value={noDue ? "" : dueDate}
                disabled={noDue}
                onChange={(e) => setDueDate(e.target.value)}
              />
              <label className="tk-nodue">
                <input type="checkbox" checked={noDue} onChange={(e) => setNoDue(e.target.checked)} />
                {t("بلا تاريخ نهاية محدد", "No due date")}
              </label>
            </div>
          </div>

          {asg && (
            <>
              <label>
                {t("تاريخ ورود التكليف", "Assigned on")}{" "}
                <span className="opt">{t("غير تاريخ الإدخال", "not the entry date")}</span>
              </label>
              <input type="date" value={assignedAt} onChange={(e) => setAssignedAt(e.target.value)} />
            </>
          )}

          <label>{t("الأهمية", "Priority")}</label>
          <div className="segs">
            <button className={`sg ${priority === "high" ? "on hi" : ""}`} onClick={() => setPriority("high")}>
              {t("عالية", "High")}
            </button>
            <button className={`sg ${priority === "mid" ? "on" : ""}`} onClick={() => setPriority("mid")}>
              {t("متوسطة", "Medium")}
            </button>
            <button className={`sg ${priority === "low" ? "on" : ""}`} onClick={() => setPriority("low")}>
              {t("منخفضة", "Low")}
            </button>
          </div>

          <label>
            {asg ? t("مرتبط بمؤشر", "Linked KPI") : t("مرتبطة بمؤشر", "Linked KPI")}{" "}
            <span className="opt">{t("اختياري", "optional")}</span>
          </label>
          <select value={indicatorId} onChange={(e) => setIndicatorId(e.target.value)}>
            <option value="">{t("بلا ربط", "None")}</option>
            {indicators.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>

          {who && (
            <div className="note-i">
              🔔{" "}
              {t(
                `يصل إشعار لـ ${who} فور الإنشاء، ويظهر ${asg ? "التكليف" : "المهمة"} عنده.`,
                `${who} will be notified.`
              )}
            </div>
          )}
        </div>
        <div className="m-f">
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            {t("إلغاء", "Cancel")}
          </button>
          <button className="btn btn-sm" onClick={submit} disabled={busy || !title.trim() || !assigneeId}>
            {asg ? t("تسجيل التكليف", "Create assignment") : t("إنشاء المهمة", "Create task")}
          </button>
        </div>
      </div>
    </div>
  );
}
