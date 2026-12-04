"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import {
  AlertTriangle,
  Bell,
  BellRing,
  CalendarCheck,
  Check,
  CheckCircle2,
  Flame,
  ListChecks,
  Pencil,
  Plus,
  Repeat,
  Search,
  Target,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { useModal } from "@/components/modals/ModalProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { deleteTask, toggleTask } from "@/lib/task-actions";
import {
  TASK_KIND_LABELS,
  TASK_PRIORITY_META,
  TASK_RECURRENCE_LABELS,
  TASK_VIEWS,
  matchesTaskView,
  taskDaysUntil,
  type TaskView,
} from "@/lib/task-defs";
import { fa, formatJalali } from "@/lib/format";
import type { TaskBoardData, TaskDto } from "@/lib/tasks";
import { TaskForm } from "./TaskForm";

const NOTIFY_STORE = "myfin:tasks:reminders";
const SEEN_STORE = "myfin:tasks:notified";

const EMPTY_TEXT: Record<TaskView, { title: string; description: string }> = {
  today: {
    title: "برای امروز کاری نمانده",
    description: "کارهای امروز و عقب‌افتاده‌ها اینجا جمع می‌شوند. یک تسک اضافه کن تا شروع کنیم.",
  },
  upcoming: {
    title: "کار پیش‌رویی ثبت نشده",
    description: "کارهایی که تاریخشان در هفته‌های آینده است اینجا نمایش داده می‌شوند.",
  },
  overdue: {
    title: "هیچ کاری عقب نیفتاده",
    description: "اگر کاری از موعدش بگذرد، با هشدار در این تب ظاهر می‌شود.",
  },
  goals: {
    title: "هنوز هدف ماهانه‌ای نساخته‌ای",
    description: "هدف ماه را با تعداد دفعات مشخص کن و هر روز پیشرفتش را ثبت کن.",
  },
  done: {
    title: "کار انجام‌شده‌ای نداری",
    description: "با زدن دایره کنار هر تسک، انجام‌شده‌ها اینجا آرشیو می‌شوند.",
  },
  all: {
    title: "هنوز تسکی نداری",
    description: "اولین کار روزانه‌ات را اضافه کن؛ می‌توانی آن را روزانه یا ماهانه هم بگذاری.",
  },
};

function dueLabel(task: TaskDto): string {
  if (!task.dueDate) {
    return task.recurrence === "NONE" ? "بدون تاریخ" : "هر روز";
  }
  const days = task.daysUntil ?? taskDaysUntil(task.dueDate) ?? 0;
  if (task.recurrence !== "NONE") {
    return `${TASK_RECURRENCE_LABELS[task.recurrence]} • ${formatJalali(task.dueDate)}`;
  }
  if (days < 0) return `${fa(Math.abs(days))} روز از موعد گذشته`;
  if (days === 0) return "امروز";
  if (days === 1) return "فردا";
  return `${fa(days)} روز دیگر`;
}

function goalStateLabel(task: TaskDto): string | null {
  if (task.kind !== "GOAL" || !task.progress) return null;
  if (task.progress.percent >= 100) return "هدف این ماه کامل شد";
  return `${fa(task.progress.done)} از ${fa(task.progress.target)} بار این ماه`;
}

export function TaskBoard({ data }: { data: TaskBoardData }) {
  const { toast } = useToast();
  const { open } = useModal();
  const [, startTransition] = useTransition();
  const [view, setView] = useState<TaskView>("today");
  const [query, setQuery] = useState("");
  const [composerOpen, setComposerOpen] = useState(data.tasks.length === 0);
  const [editing, setEditing] = useState<TaskDto | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [remindersOn, setRemindersOn] = useState(false);
  const [reminderSupported, setReminderSupported] = useState(true);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return data.tasks.filter((task) => {
      // Keep work completed today visible in the today view so it can be undone
      // without hunting through the archive tab.
      if (!matchesTaskView(view, task) && !(view === "today" && task.doneToday)) {
        return false;
      }
      if (!needle) return true;
      return [task.title, task.description ?? "", ...task.tags]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [data.tasks, view, query]);

  /* ----- browser reminders (opt-in, tab must stay open) ----- */
  useEffect(() => {
    if (typeof window === "undefined") return;
    setReminderSupported("Notification" in window);
    setRemindersOn(
      localStorage.getItem(NOTIFY_STORE) === "1" &&
        "Notification" in window &&
        Notification.permission === "granted",
    );
  }, []);

  useEffect(() => {
    if (!remindersOn) return;

    function check() {
      const now = new Date();
      let seen: Record<string, boolean> = {};
      try {
        seen = JSON.parse(localStorage.getItem(SEEN_STORE) ?? "{}") as Record<
          string,
          boolean
        >;
      } catch {
        seen = {};
      }

      for (const task of data.tasks) {
        if (task.done || (task.bucket !== "today" && task.bucket !== "overdue")) continue;
        const marker = `${task.id}:${data.todayKey}`;
        if (seen[marker]) continue;
        if (task.dueTime) {
          const [hour, minute] = task.dueTime.split(":").map(Number);
          const dueAt = new Date(now);
          dueAt.setHours(hour ?? 9, minute ?? 0, 0, 0);
          if (now < dueAt) continue;
        }
        new Notification("MyFin · یادآوری تسک", {
          body: task.title,
          tag: marker,
        });
        seen[marker] = true;
      }

      try {
        localStorage.setItem(SEEN_STORE, JSON.stringify(seen));
      } catch {
        /* storage full or disabled — reminders still work for this visit */
      }
    }

    check();
    const timer = window.setInterval(check, 60_000);
    return () => window.clearInterval(timer);
  }, [remindersOn, data.tasks, data.todayKey]);

  async function toggleReminders() {
    if (typeof window === "undefined") return;
    if (!("Notification" in window)) {
      toast("مرورگر شما از اعلان پشتیبانی نمی‌کند", "error");
      return;
    }
    if (Notification.permission === "denied") {
      toast("اجازه اعلان در مرورگر رد شده است؛ از تنظیمات مرورگر اجازه بدهید", "error");
      return;
    }
    if (!remindersOn && Notification.permission !== "granted") {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast("اجازه اعلان داده نشد", "error");
        return;
      }
    }
    const next = !remindersOn;
    setRemindersOn(next);
    localStorage.setItem(NOTIFY_STORE, next ? "1" : "0");
    toast(next ? "یادآوری مرورگر فعال شد" : "یادآوری مرورگر خاموش شد", "success");
  }

  function toggle(task: TaskDto) {
    setBusyId(task.id);
    startTransition(async () => {
      const result = await toggleTask(task.id);
      if (!result.ok) {
        toast(result.error, "error");
      } else {
        toast(
          result.data?.done ? "انجام شد ✓" : "به حالت انجام‌نشده برگشت",
          "success",
        );
      }
      setBusyId(null);
    });
  }

  function remove(task: TaskDto) {
    open({
      kind: "delete",
      data: {
        title: "حذف تسک",
        message: `تسک «${task.title}» و همه سوابق انجام آن حذف شود؟`,
        run: () => deleteTask(task.id),
      },
    });
  }

  function startEdit(task: TaskDto) {
    setEditing(task);
    setComposerOpen(true);
  }

  function closeForm() {
    setEditing(null);
    setComposerOpen(false);
  }

  const stats = data.stats;
  const maxHistory = Math.max(1, ...data.history.map((day) => day.count));

  return (
    <div>
      <PageHeader
        title="تسک‌ها و یادآورها"
        subtitle={
          stats.total === 0
            ? "کارهای روزانه و اهداف این ماه را اینجا بساز"
            : `${fa(stats.today)} کار برای امروز • ${fa(stats.doneToday)} انجام‌شده امروز`
        }
        actions={
          <button
            type="button"
            className="btn"
            onClick={() => {
              setEditing(null);
              setComposerOpen(true);
            }}
          >
            <Plus />
            تسک جدید
          </button>
        }
      />

      {stats.overdue > 0 ? (
        <div className="alert" style={{ marginBottom: 14 }}>
          <AlertTriangle />
          <span>
            {fa(stats.overdue)} کار از موعد گذشته است. با تب «عقب‌افتاده» ببین و
            انجامشان بده.
          </span>
        </div>
      ) : null}

      <div className="tn-stats">
        <div className="tn-stat">
          <span className="tn-stat-ic today">
            <CalendarCheck />
          </span>
          <b>{fa(stats.today)}</b>
          <small>کار امروز</small>
        </div>
        <div className="tn-stat">
          <span className="tn-stat-ic overdue">
            <AlertTriangle />
          </span>
          <b>{fa(stats.overdue)}</b>
          <small>عقب‌افتاده</small>
        </div>
        <div className="tn-stat">
          <span className="tn-stat-ic done">
            <CheckCircle2 />
          </span>
          <b>{fa(stats.doneToday)}</b>
          <small>انجام‌شده امروز</small>
        </div>
        <div className="tn-stat">
          <span className="tn-stat-ic goal">
            <Target />
          </span>
          <b>
            {fa(stats.goalsDone)}/{fa(stats.goals)}
          </b>
          <small>هدف کامل‌شده این ماه</small>
        </div>
        <div className="tn-stat">
          <span className="tn-stat-ic streak">
            <Flame />
          </span>
          <b>{fa(stats.streak)}</b>
          <small>روز پیوسته</small>
        </div>
      </div>

      {stats.total > 0 ? (
        <section className="card flat tn-heatwrap" aria-label="فعالیت دو هفته اخیر">
          <div className="tn-heat-head">
            <b>ریتم دو هفته اخیر</b>
            <small className="muted">
              {fa(data.history.reduce((acc, day) => acc + day.count, 0))} ثبت در ۱۴
              روز
            </small>
          </div>
          <div className="tn-heat">
            {data.history.map((day) => (
              <span
                key={day.key}
                className={`tn-heat-bar${day.isToday ? " on" : ""}${
                  day.count > 0 ? " has" : ""
                }`}
                title={`${fa(day.label)} — ${fa(day.count)} انجام`}
              >
                <i style={{ height: `${Math.max(8, (day.count / maxHistory) * 100)}%` }} />
              </span>
            ))}
          </div>
        </section>
      ) : null}

      {composerOpen ? (
        <section className="card tn-composer">
          <div className="spread" style={{ marginBottom: 10 }}>
            <b>{editing ? "ویرایش تسک" : "تسک جدید"}</b>
            <button type="button" className="tact" onClick={closeForm} aria-label="بستن">
              ×
            </button>
          </div>
          <TaskForm initial={editing} onDone={closeForm} onCancel={closeForm} />
        </section>
      ) : null}

      <div className="tn-toolbar">
        <div className="tabs tn-tabs">
          {TASK_VIEWS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={view === item.key ? "on" : undefined}
              onClick={() => setView(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <label className="tn-search">
          <Search size={15} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="جست‌وجو در تسک‌ها و برچسب‌ها"
            aria-label="جست‌وجو در تسک‌ها"
          />
        </label>

        <button
          type="button"
          className={`btn sm ${remindersOn ? "" : "ghost"}`}
          onClick={toggleReminders}
          disabled={!reminderSupported}
          title={
            reminderSupported
              ? "یادآوری مرورگر برای کارهای امروز"
              : "مرورگر از اعلان پشتیبانی نمی‌کند"
          }
        >
          {remindersOn ? <BellRing size={15} /> : <Bell size={15} />}
          {remindersOn ? "یادآوری روشن" : "یادآوری مرورگر"}
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="card flat">
          <EmptyState
            icon="ListChecks"
            title={EMPTY_TEXT[view].title}
            description={EMPTY_TEXT[view].description}
            action={
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setEditing(null);
                  setComposerOpen(true);
                }}
              >
                <Plus />
                افزودن تسک
              </button>
            }
          />
        </div>
      ) : (
        <ul className="tn-list">
          {filtered.map((task) => {
            const priority = TASK_PRIORITY_META[task.priority];
            const isGoal = task.kind === "GOAL";
            return (
              <li
                key={task.id}
                className={`tn-item${task.done ? " done" : ""}`}
                style={{ ["--c" as string]: task.color ?? priority.color }}
              >
                <button
                  type="button"
                  className={`tn-check${task.doneToday || task.done ? " on" : ""}`}
                  onClick={() => toggle(task)}
                  disabled={busyId === task.id}
                  aria-label={
                    task.done
                      ? `برگرداندن «${task.title}» به انجام‌نشده`
                      : `انجام «${task.title}»`
                  }
                  aria-pressed={task.doneToday || task.done}
                >
                  <Check />
                </button>

                <div className="tn-body">
                  <div className="tn-title-row">
                    <b className="tn-title">{task.title}</b>
                    {task.priority !== "MEDIUM" && task.priority !== "LOW" ? (
                      <span className={`pill ${priority.tone}`}>{priority.label}</span>
                    ) : null}
                    {isGoal ? (
                      <span className="pill p">
                        <Target size={11} /> {TASK_KIND_LABELS.GOAL}
                      </span>
                    ) : null}
                    {task.recurrence !== "NONE" ? (
                      <span className="pill">
                        <Repeat size={11} /> {TASK_RECURRENCE_LABELS[task.recurrence]}
                      </span>
                    ) : null}
                  </div>

                  {task.description ? (
                    <p className="tn-desc">{task.description}</p>
                  ) : null}

                  {task.progress ? (
                    <div className="tn-goal">
                      <div className="bar">
                        <i style={{ ["--w" as string]: `${task.progress.percent}%` }} />
                      </div>
                      <div className="spread tn-goal-meta">
                        <small className="muted">{goalStateLabel(task)}</small>
                        <small className="muted">{fa(task.progress.percent)}٪</small>
                      </div>
                    </div>
                  ) : null}

                  <div className="tn-meta">
                    <span className={`tn-due${task.bucket === "overdue" ? " late" : ""}`}>
                      <CalendarCheck size={13} />
                      {dueLabel(task)}
                      {task.dueTime ? (
                        <em dir="ltr" style={{ fontStyle: "normal" }}>
                          {task.dueTime}
                        </em>
                      ) : null}
                    </span>
                    {task.reminderDays > 0 ? (
                      <span className="tn-tag">
                        <Bell size={12} />
                        {fa(task.reminderDays)} روز قبل
                      </span>
                    ) : null}
                    {task.streak && task.streak > 1 ? (
                      <span className="tn-tag streak">
                        <Flame size={12} />
                        {fa(task.streak)} روز پیوسته
                      </span>
                    ) : null}
                    {task.tags.map((tag) => (
                      <span className="tn-tag" key={tag}>
                        #{tag}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="tn-actions">
                  <button
                    type="button"
                    className="tact"
                    title="ویرایش تسک"
                    aria-label="ویرایش تسک"
                    onClick={() => startEdit(task)}
                  >
                    <Pencil />
                  </button>
                  <button
                    type="button"
                    className="tact del"
                    title="حذف تسک"
                    aria-label="حذف تسک"
                    onClick={() => remove(task)}
                  >
                    <Trash2 />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <p className="tn-note">
        <ListChecks size={14} />
        یادآوری مرورگر تا وقتی این صفحه باز باشد کار می‌کند؛ اعلان‌های سررسید هم
        در زنگ بالا نمایش داده می‌شوند. برای خاموش‌کردن کل ماژول به تنظیمات
        بروید.
      </p>
    </div>
  );
}
