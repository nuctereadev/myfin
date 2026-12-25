"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type CSSProperties,
} from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  BellRing,
  CalendarCheck,
  Check,
  Copy,
  Flame,
  MoreHorizontal,
  Pencil,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Target,
  Trash2,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/providers/ToastProvider";
import { useDataAdapter } from "@/lib/adapter/context";
import {
  TASK_KIND_LABELS,
  TASK_PRIORITIES,
  TASK_PRIORITY_META,
  TASK_RECURRENCE_LABELS,
  TASK_VIEWS,
  matchesTaskView,
  taskDaysUntil,
  type TaskPriority,
  type TaskView,
} from "@/lib/task-defs";
import { fa, formatJalali, formatJalaliLong, todayInput } from "@/lib/format";
import type { TaskBoardData, TaskDto } from "@/lib/types";
import { TaskForm } from "./TaskForm";

const NOTIFY_STORE = "myfin:tasks:reminders";
const SEEN_STORE = "myfin:tasks:notified";

type SortKey = "smart" | "due" | "priority" | "newest";
type GroupTone = "default" | "bad" | "ok" | "muted";

interface TaskGroup {
  key: string;
  label: string;
  tone: GroupTone;
  tasks: TaskDto[];
}

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "smart", label: "هوشمند" },
  { value: "due", label: "نزدیک‌ترین موعد" },
  { value: "priority", label: "اولویت" },
  { value: "newest", label: "جدیدترین" },
];

const PRIORITY_RANK: Record<TaskPriority, number> = {
  URGENT: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

const EMPTY_TEXT: Record<TaskView, { title: string; description: string }> = {
  today: {
    title: "برای امروز کاری نمانده",
    description:
      "کارهای امروز و عقب‌افتاده‌ها اینجا جمع می‌شوند. یک تسک اضافه کن تا شروع کنیم.",
  },
  upcoming: {
    title: "کار پیش‌رویی ثبت نشده",
    description: "کارهایی که موعدشان در روزهای آینده است اینجا نمایش داده می‌شوند.",
  },
  overdue: {
    title: "هیچ کاری عقب نیفتاده",
    description: "اگر کاری از موعدش بگذرد، با هشدار در این بخش ظاهر می‌شود.",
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
  if (task.recurrence !== "NONE") {
    return TASK_RECURRENCE_LABELS[task.recurrence];
  }
  if (!task.dueDate) return "بدون تاریخ";
  const days = task.daysUntil ?? taskDaysUntil(task.dueDate) ?? 0;
  if (days < 0) return `${fa(Math.abs(days))} روز گذشته`;
  if (days === 0) return "امروز";
  if (days === 1) return "فردا";
  if (days <= 7) return `${fa(days)} روز دیگر`;
  return formatJalali(task.dueDate);
}

function dueTitle(task: TaskDto): string {
  if (!task.dueDate) return "بدون تاریخ";
  return `${formatJalaliLong(task.dueDate)}${task.dueTime ? ` • ${task.dueTime}` : ""}`;
}

function dueTimestamp(task: TaskDto): number {
  return task.dueDate ? new Date(task.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
}

function sortTasks(tasks: TaskDto[], sort: SortKey): TaskDto[] {
  const copy = [...tasks];
  if (sort === "priority") {
    copy.sort(
      (a, b) =>
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
        dueTimestamp(a) - dueTimestamp(b),
    );
  } else if (sort === "due") {
    copy.sort(
      (a, b) =>
        dueTimestamp(a) - dueTimestamp(b) ||
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
    );
  } else if (sort === "newest") {
    copy.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }
  return copy;
}

function countForView(tasks: TaskDto[]): Record<TaskView, number> {
  return {
    today: tasks.filter(
      (task) => !task.done && (task.bucket === "today" || task.bucket === "overdue"),
    ).length,
    upcoming: tasks.filter(
      (task) => task.bucket === "upcoming" || task.bucket === "later",
    ).length,
    overdue: tasks.filter((task) => task.bucket === "overdue").length,
    goals: tasks.filter((task) => task.kind === "GOAL").length,
    done: tasks.filter((task) => task.done).length,
    all: tasks.length,
  };
}

function groupTasks(tasks: TaskDto[], view: TaskView): TaskGroup[] {
  const make = (
    key: string,
    label: string,
    tone: GroupTone,
    items: TaskDto[],
  ): TaskGroup => ({ key, label, tone, tasks: items });

  if (view === "today") {
    return [
      make(
        "overdue",
        "عقب‌افتاده",
        "bad",
        tasks.filter((task) => !task.done && task.bucket === "overdue"),
      ),
      make(
        "today",
        "برای امروز",
        "default",
        tasks.filter((task) => !task.done && task.bucket === "today"),
      ),
      make(
        "done",
        "امروز انجام شد",
        "ok",
        tasks.filter((task) => task.done),
      ),
    ].filter((group) => group.tasks.length > 0);
  }

  if (view === "upcoming") {
    return [
      make(
        "upcoming",
        "این هفته",
        "default",
        tasks.filter((task) => task.bucket === "upcoming"),
      ),
      make(
        "later",
        "بعدتر",
        "muted",
        tasks.filter((task) => task.bucket === "later"),
      ),
    ].filter((group) => group.tasks.length > 0);
  }

  if (view === "goals") {
    const completed = tasks.filter(
      (task) => task.done || (task.progress?.percent ?? 0) >= 100,
    );
    const active = tasks.filter(
      (task) => !task.done && (task.progress?.percent ?? 0) < 100,
    );
    return [
      make("active", "در جریان", "default", active),
      make("done", "کامل‌شده", "ok", completed),
    ].filter((group) => group.tasks.length > 0);
  }

  if (view === "done") {
    return [make("done", "آرشیو انجام‌شده", "ok", tasks)];
  }

  if (view === "overdue") {
    return [make("overdue", "عقب‌افتاده", "bad", tasks)];
  }

  return [
    make(
      "overdue",
      "عقب‌افتاده",
      "bad",
      tasks.filter((task) => task.bucket === "overdue"),
    ),
    make(
      "today",
      "امروز",
      "default",
      tasks.filter((task) => task.bucket === "today"),
    ),
    make(
      "upcoming",
      "این هفته",
      "default",
      tasks.filter((task) => task.bucket === "upcoming"),
    ),
    make(
      "later",
      "بعدتر",
      "muted",
      tasks.filter((task) => task.bucket === "later"),
    ),
    make(
      "done",
      "انجام‌شده",
      "ok",
      tasks.filter((task) => task.bucket === "done"),
    ),
  ].filter((group) => group.tasks.length > 0);
}

export function TaskBoard({ data }: { data: TaskBoardData }) {
  const { toast } = useToast();
  const adapter = useDataAdapter();
  const [, startTransition] = useTransition();
  const searchRef = useRef<HTMLInputElement>(null);

  const [view, setView] = useState<TaskView>("today");
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [priorities, setPriorities] = useState<TaskPriority[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [sort, setSort] = useState<SortKey>("smart");
  const [composerOpen, setComposerOpen] = useState(false);
  const [editing, setEditing] = useState<TaskDto | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [quickTitle, setQuickTitle] = useState("");
  const [quickPending, setQuickPending] = useState(false);
  const [remindersOn, setRemindersOn] = useState(false);
  const [reminderSupported, setReminderSupported] = useState(true);

  const counts = useMemo(() => countForView(data.tasks), [data.tasks]);
  const activeFilterCount =
    priorities.length + tags.length + (sort === "smart" ? 0 : 1);

  const tagOptions = useMemo(() => {
    const map = new Map<string, number>();
    for (const task of data.tasks) {
      for (const tag of task.tags ?? []) {
        map.set(tag, (map.get(tag) ?? 0) + 1);
      }
    }
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([tag]) => tag);
  }, [data.tasks]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const result = data.tasks.filter((task) => {
      // Keep work completed today visible in the today view so it can be undone
      // without hunting through the archive tab.
      if (!matchesTaskView(view, task) && !(view === "today" && task.doneToday)) {
        return false;
      }
      if (priorities.length > 0 && !priorities.includes(task.priority)) {
        return false;
      }
      if (tags.length > 0 && !tags.some((tag) => (task.tags ?? []).includes(tag))) {
        return false;
      }
      if (needle) {
        const haystack = [task.title, task.description ?? "", ...(task.tags ?? [])]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });
    return sortTasks(result, sort);
  }, [data.tasks, view, query, priorities, tags, sort]);

  const groups = useMemo(() => groupTasks(filtered, view), [filtered, view]);
  const detail = useMemo(
    () => data.tasks.find((task) => task.id === detailId) ?? null,
    [data.tasks, detailId],
  );

  const visibleViews = useMemo(
    () => TASK_VIEWS.filter((item) => item.key !== "overdue" || counts.overdue > 0),
    [counts.overdue],
  );

  const stats = data.stats;
  const todayTotal = stats.today + stats.doneToday;
  const todayPercent =
    todayTotal === 0 ? 0 : Math.round((stats.doneToday / todayTotal) * 100);
  const maxHistory = Math.max(1, ...data.history.map((day) => day.count));

  const quickDue =
    view === "upcoming"
      ? todayInput(new Date(Date.now() + 86_400_000))
      : todayInput();
  const quickPlaceholder =
    view === "upcoming" ? "یک کار برای فردا…" : "یک کار جدید برای امروز…";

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
        if (task.done) continue;
        const dueSoon =
          task.daysUntil !== null &&
          task.daysUntil >= 0 &&
          task.daysUntil <= task.reminderDays;
        if (task.bucket !== "today" && task.bucket !== "overdue" && !dueSoon) {
          continue;
        }

        const marker = `${task.id}:${data.todayKey}`;
        if (seen[marker]) continue;

        if (task.dueTime && (task.daysUntil ?? 0) === 0) {
          const [hour, minute] = task.dueTime.split(":").map(Number);
          const dueAt = new Date(now);
          dueAt.setHours(hour ?? 9, minute ?? 0, 0, 0);
          if (now < dueAt) continue;
        }

        const when =
          task.daysUntil !== null && task.daysUntil > 0
            ? ` • ${fa(task.daysUntil)} روز تا موعد`
            : "";
        new Notification("MyFin · یادآوری تسک", {
          body: `${task.title}${when}`,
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

  /* ----- close sheets, lock the page and support Escape ----- */
  useEffect(() => {
    if (!detail && !composerOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setDetailId(null);
      setComposerOpen(false);
      setEditing(null);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
    };
  }, [detail, composerOpen]);

  /* ----- small keyboard shortcuts: n = new, / = search ----- */
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
      ) {
        return;
      }
      if (event.key === "n" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        setEditing(null);
        setComposerOpen(true);
      }
      if (event.key === "/") {
        event.preventDefault();
        setSearchOpen(true);
        window.requestAnimationFrame(() => searchRef.current?.focus());
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (view === "overdue" && counts.overdue === 0) setView("today");
  }, [view, counts.overdue]);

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
      const result = await adapter.tasks.toggle(task.id);
      if (!result.ok) {
        toast(result.error, "error");
      } else {
        adapter.refresh();
        if (task.kind === "GOAL") {
          toast(
            result.data?.done ? "پیشرفت امروز ثبت شد ✓" : "پیشرفت امروز لغو شد",
            "success",
          );
        } else {
          toast(
            result.data?.done ? "انجام شد ✓" : "به حالت انجام‌نشده برگشت",
            "success",
          );
        }
      }
      setBusyId(null);
    });
  }

  function remove(task: TaskDto) {
    if (
      !window.confirm(
        `تسک «${task.title}» و همه سوابق انجام آن حذف شود؟`,
      )
    ) {
      return;
    }
    setBusyId(task.id);
    startTransition(async () => {
      const result = await adapter.tasks.remove(task.id);
      if (result.ok) {
        toast("تسک حذف شد");
        setDetailId(null);
        adapter.refresh();
      } else {
        toast(result.error, "error");
      }
      setBusyId(null);
    });
  }

  function duplicate(task: TaskDto) {
    setBusyId(task.id);
    startTransition(async () => {
      const result = await adapter.tasks.duplicate(task.id);
      if (result.ok) {
        toast("یک نسخه از تسک ساخته شد");
        setDetailId(null);
        adapter.refresh();
      } else {
        toast(result.error, "error");
      }
      setBusyId(null);
    });
  }

  function snooze(task: TaskDto, days: number) {
    setBusyId(task.id);
    startTransition(async () => {
      const result = await adapter.tasks.reschedule(task.id, days);
      if (result.ok) {
        toast(
          days === 1
            ? "به فردا موکول شد"
            : days === 3
              ? "به ۳ روز بعد موکول شد"
              : "به هفته بعد موکول شد",
        );
        setDetailId(null);
        adapter.refresh();
      } else {
        toast(result.error, "error");
      }
      setBusyId(null);
    });
  }

  function quickAdd(event: React.FormEvent) {
    event.preventDefault();
    const title = quickTitle.trim();
    if (!title || quickPending) return;
    setQuickPending(true);
    startTransition(async () => {
      const result = await adapter.tasks.create({
        title,
        kind: "TASK",
        priority: "MEDIUM",
        dueDate: quickDue,
      });
      if (result.ok) {
        setQuickTitle("");
        toast("تسک اضافه شد");
        adapter.refresh();
      } else {
        toast(result.error, "error");
      }
      setQuickPending(false);
    });
  }

  function openComposer(task?: TaskDto) {
    setDetailId(null);
    setEditing(task ?? null);
    setComposerOpen(true);
  }

  function closeComposer() {
    setEditing(null);
    setComposerOpen(false);
  }

  function togglePriority(priority: TaskPriority) {
    setPriorities((current) =>
      current.includes(priority)
        ? current.filter((item) => item !== priority)
        : [...current, priority],
    );
  }

  function toggleTag(tag: string) {
    setTags((current) =>
      current.includes(tag)
        ? current.filter((item) => item !== tag)
        : [...current, tag],
    );
  }

  function clearFilters() {
    setPriorities([]);
    setTags([]);
    setSort("smart");
  }

  function clearAll() {
    clearFilters();
    setQuery("");
  }

  const heroTitle =
    stats.total === 0
      ? "امروز را با یک کار کوچک شروع کن"
      : todayTotal > 0 && stats.doneToday >= todayTotal
        ? "امروز را کامل کردی"
        : stats.today > 0
          ? `${fa(stats.today)} کار برای امروز مانده`
          : "برای امروز کاری نمانده";

  const heroSubtitle =
    stats.total === 0
      ? "اولین تسک را اضافه کن؛ می‌توانی برایش یادآور هم بگذاری."
      : stats.overdue > 0
        ? "اول عقب‌افتاده‌ها را جمع کن؛ بعد سراغ کارهای امروز برو."
        : stats.today === 0
          ? "یک کار جدید اضافه کن یا سری به اهدافت بزن."
          : "کارهای مهم را تیک بزن و بقیه را به روزهای بعد موکول کن.";

  const quickAddVisible =
    view !== "goals" && view !== "done" && view !== "overdue";
  const composerGoal = editing ? editing.kind === "GOAL" : view === "goals";
  const composerTitle = composerGoal
    ? editing
      ? "ویرایش هدف"
      : "هدف جدید"
    : editing
      ? "ویرایش تسک"
      : "تسک جدید";

  return (
    <div className="tk">
      <PageHeader
        title="تسک‌ها و یادآورها"
        subtitle={
          stats.total === 0
            ? "کارهای روزانه و اهداف این ماه را ساده و مرتب نگه دار"
            : `${fa(stats.today)} کار برای امروز • ${fa(stats.doneToday)} انجام‌شده امروز`
        }
        actions={
          <button
            type="button"
            className="btn tk-new-btn"
            onClick={() => openComposer()}
            aria-label={view === "goals" ? "هدف جدید" : "تسک جدید"}
          >
            <Plus />
            <span>{view === "goals" ? "هدف جدید" : "تسک جدید"}</span>
          </button>
        }
      />

      <section className="tk-hero" aria-label="خلاصه امروز">
        <div
          className="tk-ring"
          style={{ "--v": `${todayPercent}%` } as CSSProperties}
          role="img"
          aria-label={
            todayTotal > 0
              ? `${stats.doneToday} از ${todayTotal} کار امروز انجام شده`
              : "برای امروز کاری ثبت نشده"
          }
        >
          <div>
            {todayTotal > 0 ? (
              <>
                <b>{fa(stats.doneToday)}</b>
                <small>از {fa(todayTotal)}</small>
              </>
            ) : (
              <>
                <b>—</b>
                <small>امروز</small>
              </>
            )}
          </div>
        </div>

        <div className="tk-hero-text">
          <div className="tk-hero-date">
            {formatJalaliLong(data.todayISO)}
          </div>
          <h2>{heroTitle}</h2>
          <p>{heroSubtitle}</p>
          <div className="tk-hero-chips">
            {stats.overdue > 0 ? (
              <span className="tk-chip bad">
                <AlertTriangle />
                {fa(stats.overdue)} عقب‌افتاده
              </span>
            ) : null}
            {stats.streak > 0 ? (
              <span className="tk-chip fire">
                <Flame />
                {fa(stats.streak)} روز پیوسته
              </span>
            ) : null}
            {stats.goals > 0 ? (
              <span className="tk-chip">
                <Target />
                {fa(stats.goalsDone)} از {fa(stats.goals)} هدف
              </span>
            ) : null}
          </div>
        </div>

        {stats.total > 0 ? (
          <div className="tk-spark" aria-hidden="true">
            <div className="tk-spark-bars">
              {data.history.map((day) => (
                <span
                  key={day.key}
                  className={`${day.count > 0 ? "has" : ""}${day.isToday ? " on" : ""}`}
                  title={`${fa(day.label)} — ${fa(day.count)} انجام`}
                >
                  <i
                    style={{
                      height: `${Math.max(10, (day.count / maxHistory) * 100)}%`,
                    }}
                  />
                </span>
              ))}
            </div>
            <small>۱۴ روز اخیر</small>
          </div>
        ) : null}
      </section>

      {quickAddVisible ? (
        <form className="tk-quickadd" onSubmit={quickAdd}>
          <Plus className="tk-quickadd-ic" />
          <input
            value={quickTitle}
            onChange={(event) => setQuickTitle(event.target.value)}
            placeholder={quickPlaceholder}
            aria-label="افزودن سریع تسک"
            autoComplete="off"
          />
          <button
            type="submit"
            className="tk-quickadd-btn"
            aria-label="افزودن تسک"
            disabled={quickPending || !quickTitle.trim()}
          >
            {quickPending ? <span className="spinner" /> : <ArrowLeft />}
          </button>
        </form>
      ) : null}

      <div className="tk-toolbar">
        <div className="tk-tabs" role="tablist" aria-label="نمای تسک‌ها">
          {visibleViews.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={view === item.key}
              className={view === item.key ? "on" : undefined}
              onClick={() => setView(item.key)}
            >
              <span>{item.label}</span>
              <b>{fa(counts[item.key])}</b>
            </button>
          ))}
        </div>

        <div className="tk-tools">
          <button
            type="button"
            className={`tk-iconbtn tk-search-toggle${searchOpen ? " on" : ""}`}
            onClick={() => {
              const next = !searchOpen;
              setSearchOpen(next);
              if (!next) {
                setQuery("");
                return;
              }
              window.requestAnimationFrame(() => searchRef.current?.focus());
            }}
            aria-label="جست‌وجو"
            aria-expanded={searchOpen}
          >
            <Search />
          </button>
          <button
            type="button"
            className={`tk-iconbtn${filtersOpen || activeFilterCount > 0 ? " on" : ""}`}
            onClick={() => setFiltersOpen((current) => !current)}
            aria-label="فیلترها"
            aria-expanded={filtersOpen}
          >
            <SlidersHorizontal />
            {activeFilterCount > 0 ? (
              <span className="tk-badge">{fa(activeFilterCount)}</span>
            ) : null}
          </button>
          <button
            type="button"
            className={`tk-iconbtn${remindersOn ? " on" : ""}`}
            onClick={toggleReminders}
            disabled={!reminderSupported}
            title={
              reminderSupported
                ? remindersOn
                  ? "یادآوری مرورگر روشن است"
                  : "یادآوری مرورگر خاموش است"
                : "مرورگر از اعلان پشتیبانی نمی‌کند"
            }
            aria-label="یادآوری مرورگر"
            aria-pressed={remindersOn}
          >
            {remindersOn ? <BellRing /> : <Bell />}
          </button>
        </div>
      </div>

      <div className={`tk-searchrow${searchOpen ? " open" : ""}`}>
        <div className="search">
          <Search />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="جست‌وجو در عنوان، توضیح یا برچسب"
            aria-label="جست‌وجو در تسک‌ها"
          />
          {query ? (
            <button
              type="button"
              className="tk-search-clear"
              onClick={() => setQuery("")}
              aria-label="پاک کردن جست‌وجو"
            >
              <X />
            </button>
          ) : null}
        </div>
      </div>

      {filtersOpen ? (
        <div className="tk-filters">
          <div className="tk-filter-block">
            <span className="tk-filter-label">اولویت</span>
            <div className="tk-chips">
              {TASK_PRIORITIES.map((priority) => {
                const meta = TASK_PRIORITY_META[priority];
                const on = priorities.includes(priority);
                return (
                  <button
                    key={priority}
                    type="button"
                    className={`tk-chip-filter${on ? " on" : ""}`}
                    style={{ "--c": meta.color } as CSSProperties}
                    onClick={() => togglePriority(priority)}
                    aria-pressed={on}
                  >
                    <i />
                    {meta.label}
                  </button>
                );
              })}
            </div>
          </div>

          {tagOptions.length > 0 ? (
            <div className="tk-filter-block">
              <span className="tk-filter-label">برچسب‌ها</span>
              <div className="tk-chips">
                {tagOptions.map((tag) => {
                  const on = tags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      className={`tk-chip-filter${on ? " on" : ""}`}
                      onClick={() => toggleTag(tag)}
                      aria-pressed={on}
                    >
                      #{tag}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="tk-filter-foot">
            <label className="tk-sort">
              <span>مرتب‌سازی</span>
              <select
                value={sort}
                onChange={(event) => setSort(event.target.value as SortKey)}
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn ghost sm"
              onClick={clearFilters}
              disabled={activeFilterCount === 0}
            >
              پاک کردن فیلترها
            </button>
          </div>
        </div>
      ) : null}

      {filtered.length === 0 ? (
        <div className="tk-empty">
          {data.tasks.length === 0 ? (
            <EmptyState
              icon="ListChecks"
              title={EMPTY_TEXT[view].title}
              description={EMPTY_TEXT[view].description}
              action={
                <button type="button" className="btn" onClick={() => openComposer()}>
                  <Plus />
                  {view === "goals" ? "افزودن اولین هدف" : "افزودن اولین تسک"}
                </button>
              }
            />
          ) : (
            <EmptyState
              icon="Search"
              title="چیزی پیدا نشد"
              description="عبارت جست‌وجو یا فیلترها را تغییر بده تا تسک‌های بیشتری ببینی."
              action={
                <button type="button" className="btn ghost" onClick={clearAll}>
                  پاک کردن جست‌وجو و فیلترها
                </button>
              }
            />
          )}
        </div>
      ) : (
        <div className="tk-groups">
          {groups.map((group) => (
            <section className="tk-group" key={group.key}>
              <header className={`tk-group-head ${group.tone}`}>
                <span>{group.label}</span>
                <small>{fa(group.tasks.length)}</small>
              </header>
              <ul className="tk-list">
                {group.tasks.map((task) => {
                  const priority =
                    TASK_PRIORITY_META[task.priority] ?? TASK_PRIORITY_META.MEDIUM;
                  const late = task.bucket === "overdue" && !task.done;
                  const goal = task.kind === "GOAL";
                  const checked = goal
                    ? task.doneToday
                    : task.doneToday || task.done;
                  return (
                    <li
                      key={task.id}
                      className={`tk-item${task.done ? " is-done" : ""}${
                        late ? " is-late" : ""
                      }`}
                      style={
                        {
                          "--c": task.color ?? priority.color,
                        } as CSSProperties
                      }
                    >
                      <button
                        type="button"
                        className={`tk-check${checked ? " on" : ""}`}
                        onClick={() => toggle(task)}
                        disabled={busyId === task.id}
                        aria-label={
                          goal
                            ? task.doneToday
                              ? `لغو پیشرفت امروز «${task.title}»`
                              : `ثبت پیشرفت امروز «${task.title}»`
                            : task.done
                              ? `برگرداندن «${task.title}» به انجام‌نشده`
                              : `انجام «${task.title}»`
                        }
                        aria-pressed={checked}
                      >
                        <Check />
                      </button>

                      <button
                        type="button"
                        className="tk-item-main"
                        onClick={() => setDetailId(task.id)}
                        aria-label={`جزئیات «${task.title}»`}
                      >
                        <span className="tk-item-top">
                          <span className="tk-item-title">{task.title}</span>
                          {task.priority === "URGENT" ||
                          task.priority === "HIGH" ? (
                            <span
                              className={`tk-pri ${priority.tone}`}
                              style={{ "--c": priority.color } as CSSProperties}
                            >
                              {priority.label}
                            </span>
                          ) : null}
                        </span>

                        <span className="tk-item-meta">
                          <span
                            className={`tk-due${late ? " late" : ""}`}
                            title={dueTitle(task)}
                          >
                            <CalendarCheck />
                            {dueLabel(task)}
                          </span>
                          {task.recurrence !== "NONE" ? (
                            <span className="tk-mini">
                              <Repeat />
                              {TASK_RECURRENCE_LABELS[task.recurrence]}
                            </span>
                          ) : null}
                          {task.streak && task.streak > 1 ? (
                            <span className="tk-mini fire">
                              <Flame />
                              {fa(task.streak)}
                            </span>
                          ) : null}
                          {(task.tags ?? []).slice(0, 2).map((tag) => (
                            <span className="tk-mini" key={tag}>
                              #{tag}
                            </span>
                          ))}
                          {(task.tags ?? []).length > 2 ? (
                            <span className="tk-mini">
                              +{fa((task.tags ?? []).length - 2)}
                            </span>
                          ) : null}
                        </span>

                        {task.progress ? (
                          <span className="tk-goal-line">
                            <span className="bar">
                              <i
                                style={
                                  {
                                    "--w": `${task.progress.percent}%`,
                                  } as CSSProperties
                                }
                              />
                            </span>
                            <small>
                              {fa(task.progress.done)}/{fa(task.progress.target)}
                            </small>
                          </span>
                        ) : null}
                      </button>

                      <button
                        type="button"
                        className="tact tk-more"
                        onClick={() => setDetailId(task.id)}
                        aria-label={`گزینه‌های «${task.title}»`}
                      >
                        <MoreHorizontal />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {detail ? (
        <div
          className="tk-overlay"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDetailId(null);
          }}
        >
          <section
            className="tk-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={detail.title}
          >
            <header className="tk-sheet-head">
              <span
                className="tk-color-dot"
                style={{
                  background:
                    detail.color ??
                    (TASK_PRIORITY_META[detail.priority] ?? TASK_PRIORITY_META.MEDIUM)
                      .color,
                }}
              />
              <div className="tk-sheet-title">
                <h3>{detail.title}</h3>
                <div className="tk-sheet-pills">
                  <span className={`pill ${(TASK_PRIORITY_META[detail.priority] ?? TASK_PRIORITY_META.MEDIUM).tone}`}>
                    {(TASK_PRIORITY_META[detail.priority] ?? TASK_PRIORITY_META.MEDIUM).label}
                  </span>
                  {detail.kind === "GOAL" ? (
                    <span className="pill p">
                      <Target size={11} /> {TASK_KIND_LABELS.GOAL}
                    </span>
                  ) : null}
                  {detail.recurrence !== "NONE" ? (
                    <span className="pill">
                      <Repeat size={11} />
                      {TASK_RECURRENCE_LABELS[detail.recurrence]}
                    </span>
                  ) : null}
                  {detail.done ? (
                    <span className="pill g">
                      {detail.kind === "GOAL" ? "هدف کامل شد" : "انجام‌شده"}
                    </span>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                className="tact"
                onClick={() => setDetailId(null)}
                aria-label="بستن"
              >
                <X />
              </button>
            </header>

            <div className="tk-sheet-body">
              {detail.description ? (
                <p className="tk-sheet-desc">{detail.description}</p>
              ) : null}

              {detail.progress ? (
                <div className="tk-sheet-goal">
                  <div className="spread">
                    <b>پیشرفت این ماه</b>
                    <small>
                      {fa(detail.progress.done)} از {fa(detail.progress.target)}
                    </small>
                  </div>
                  <div className="bar">
                    <i
                      style={
                        {
                          "--w": `${detail.progress.percent}%`,
                        } as CSSProperties
                      }
                    />
                  </div>
                  <small className="muted">
                    {fa(detail.progress.percent)}٪ کامل شده
                  </small>
                </div>
              ) : null}

              <dl className="tk-facts">
                <div>
                  <dt>موعد</dt>
                  <dd>{dueTitle(detail)}</dd>
                </div>
                <div>
                  <dt>یادآوری</dt>
                  <dd>
                    {detail.reminderDays > 0
                      ? `${fa(detail.reminderDays)} روز قبل`
                      : "روز موعد"}
                  </dd>
                </div>
                <div>
                  <dt>ساخته‌شده</dt>
                  <dd>{formatJalali(detail.createdAt)}</dd>
                </div>
                <div>
                  <dt>تعداد انجام</dt>
                  <dd>{fa(detail.completionCount)} بار</dd>
                </div>
                <div>
                  <dt>آخرین انجام</dt>
                  <dd>
                    {detail.lastCompletedAt
                      ? formatJalali(detail.lastCompletedAt)
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt>اولویت</dt>
                  <dd>{(TASK_PRIORITY_META[detail.priority] ?? TASK_PRIORITY_META.MEDIUM).label}</dd>
                </div>
              </dl>

              {detail.tags.length > 0 ? (
                <div className="tk-sheet-tags">
                  {detail.tags.map((tag) => (
                    <span className="tk-tag" key={tag}>
                      #{tag}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>

            <footer className="tk-sheet-foot">
              <button
                type="button"
                className="btn"
                onClick={() => toggle(detail)}
                disabled={busyId === detail.id}
              >
                {busyId === detail.id ? (
                  <span className="spinner" />
                ) : detail.kind === "GOAL" ? (
                  detail.doneToday ? (
                    <RotateCcw />
                  ) : (
                    <Check />
                  )
                ) : detail.done ? (
                  <RotateCcw />
                ) : (
                  <Check />
                )}
                {detail.kind === "GOAL"
                  ? detail.doneToday
                    ? "لغو پیشرفت امروز"
                    : "ثبت پیشرفت امروز"
                  : detail.done
                    ? "برگرداندن به انجام‌نشده"
                    : "انجام شد"}
              </button>

              {!detail.done && detail.recurrence === "NONE" ? (
                <div className="tk-snooze">
                  <span>موکول کن به</span>
                  {[
                    { days: 1, label: "فردا" },
                    { days: 3, label: "۳ روز بعد" },
                    { days: 7, label: "هفته بعد" },
                  ].map((option) => (
                    <button
                      key={option.days}
                      type="button"
                      onClick={() => snooze(detail, option.days)}
                      disabled={busyId === detail.id}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="tk-sheet-links">
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => openComposer(detail)}
                >
                  <Pencil /> ویرایش
                </button>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => duplicate(detail)}
                  disabled={busyId === detail.id}
                >
                  <Copy /> کپی
                </button>
                <button
                  type="button"
                  className="btn ghost sm tk-danger-text"
                  onClick={() => remove(detail)}
                >
                  <Trash2 /> حذف
                </button>
              </div>
            </footer>
          </section>
        </div>
      ) : null}

      {composerOpen ? (
        <div
          className="tk-overlay"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeComposer();
          }}
        >
          <section
            className="tk-sheet tk-sheet-form"
            role="dialog"
            aria-modal="true"
            aria-label={composerTitle}
          >
            <header className="tk-sheet-head">
              <div className="tk-sheet-title">
                <h3>{composerTitle}</h3>
                <small className="muted">
                  {composerGoal
                    ? "تعداد دفعات هدف را مشخص کن؛ بقیهٔ گزینه‌ها اختیاری‌اند."
                    : "عنوان را وارد کن؛ بقیهٔ گزینه‌ها اختیاری‌اند."}
                </small>
              </div>
              <button
                type="button"
                className="tact"
                onClick={closeComposer}
                aria-label="بستن"
              >
                <X />
              </button>
            </header>
            <div className="tk-sheet-body">
              <TaskForm
                initial={editing}
                defaultKind={view === "goals" ? "GOAL" : "TASK"}
                onDone={closeComposer}
                onCancel={closeComposer}
              />
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
