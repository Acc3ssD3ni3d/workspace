"use client";

/* ==========================================================================
   1. IMPORTS
   ========================================================================== */
import { useEffect, useMemo, useRef, useState } from "react";
import { Trash2, UserCog, Video } from "lucide-react";
import { api } from "@/lib/client";
import Modal from "@/components/Modal";
import { hasHolidayData, holidaysByDate, type Holiday } from "@/lib/holidays";

/* ==========================================================================
   2. HELPERS AND TYPES
   ========================================================================== */
const pad = (n: number) => String(n).padStart(2, "0");
const local = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dayKey = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const timeText = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const shortDate = (key: string) => new Date(key + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });

type Tab = "personal" | "org";
type Visibility = "everyone" | "selected" | "private";
type Person = { _id: string; name: string; email: string };
type Editor = { _id: string; name: string; email: string; role: string; orgCalendarEditor: boolean };

/* One line in the list under the calendar: either a holiday or an event */
type ListRow = { key: string; date: string; order: number; time: number; holiday?: Holiday; event?: any };

const HOLIDAY_STYLE: Record<Holiday["type"], string> = {
  public: "border-l-2 border-orange-500 bg-orange-50 text-orange-800",
  festival: "border-l-2 border-slate-300 bg-slate-100 text-slate-600",
  observance: "border-l-2 border-slate-200 bg-white text-slate-500",
};

const eventLabel = (e: any) => (e.kind === "meeting" ? "Meeting" : e.scope === "personal" ? "Personal" : "Organisation");
const EVENT_BADGE: Record<string, string> = {
  Meeting: "bg-purple-50 text-purple-600",
  Personal: "bg-slate-100 text-slate-700",
  Organisation: "bg-violet-100 text-violet-800",
};

/* ==========================================================================
   3. PAGE
   ========================================================================== */
export default function CalendarPage() {
  const [tab, setTab] = useState<Tab>("personal");
  const [m, setM] = useState(0), [ev, setEv] = useState<any[]>([]), [f, setF] = useState<any>(null), [err, setErr] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [canEditOrg, setCanEditOrg] = useState(false);
  const [people, setPeople] = useState<Person[]>([]);
  const [showHolidays, setShowHolidays] = useState(true);
  const [editorsOpen, setEditorsOpen] = useState(false);

  /* delete confirmation (used by the list below the calendar and by the form) */
  const [delTarget, setDelTarget] = useState<any>(null);
  const [deleting, setDeleting] = useState(false);
  const [delErr, setDelErr] = useState("");

  /* ---------- month grid ---------- */
  const now = new Date(), b = new Date(now.getFullYear(), now.getMonth() + m, 1), n = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate();
  const year = b.getFullYear(), month = b.getMonth();

  /* ---------- data ----------
     Loads only the month on screen, so events are never cut off by the
     server's 300-event limit. Late answers from an older request are ignored. */
  const requestId = useRef(0);
  const load = (fresh = false) => {
    const id = ++requestId.current;
    const from = encodeURIComponent(new Date(year, month, 1).toISOString());
    const to = encodeURIComponent(new Date(year, month + 1, 1).toISOString());
    return api(`/api/events?scope=${tab}&from=${from}&to=${to}${fresh ? `&t=${Date.now()}` : ""}`)
      .then((rows) => { if (id === requestId.current) setEv(rows); })
      .catch((e) => { if (id === requestId.current) setErr(e.message); });
  };
  useEffect(() => { load(); }, [tab, year, month]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    api("/api/calendar/access").then((a) => { setCanEditOrg(Boolean(a.canEditOrg)); setIsAdmin(Boolean(a.isAdmin)); }).catch(() => {});
    api("/api/directory").then(setPeople).catch(() => {});
    setShowHolidays(localStorage.getItem("ew_cal_holidays") !== "off");
  }, []);

  const toggleHolidays = (on: boolean) => {
    setShowHolidays(on);
    localStorage.setItem("ew_cal_holidays", on ? "on" : "off");
  };

  /* ---------- permissions for the tab that is open ---------- */
  const canAdd = tab === "personal" || canEditOrg;

  /* ---------- holidays, events and the combined list ---------- */
  const holidays = useMemo(() => holidaysByDate(year), [year]);
  const monthHolidays = useMemo(
    () => Object.values(holidays).flat().filter((h) => h.date.startsWith(`${year}-${pad(month + 1)}-`)).sort((a, c) => a.date.localeCompare(c.date)),
    [holidays, year, month],
  );
  const monthEvents = useMemo(
    () => ev.filter((e) => { const d = new Date(e.start); return d.getFullYear() === year && d.getMonth() === month; }),
    [ev, year, month],
  );

  const listRows = useMemo(() => {
    const rows: ListRow[] = [];
    if (showHolidays) {
      monthHolidays.forEach((h, i) => rows.push({ key: `h-${h.date}-${h.name}-${i}`, date: h.date, order: 0, time: 0, holiday: h }));
    }
    monthEvents.forEach((e) => {
      const d = new Date(e.start);
      rows.push({ key: `e-${e._id}`, date: dayKey(d.getFullYear(), d.getMonth(), d.getDate()), order: 1, time: d.getTime(), event: e });
    });
    return rows.sort((a, c) => a.date.localeCompare(c.date) || a.order - c.order || a.time - c.time);
  }, [showHolidays, monthHolidays, monthEvents]);

  /* ---------- open the form ---------- */
  const add = (d: number) => {
    if (!canAdd) return;
    const s = new Date(year, month, d, 10);
    setErr("");
    setF({
      title: "", desc: "", start: local(s), end: local(new Date(+s + 36e5)), meet: false,
      scope: tab, visibility: tab === "personal" ? "private" : "everyone", audience: [], canEdit: true,
    });
  };
  const edit = (e: any) => {
    setErr("");
    setF({ ...e, start: local(new Date(e.start)), end: local(new Date(e.end || e.start)), audience: (e.audience || []).map(String) });
  };

  /* ---------- save ---------- */
  const save = async () => {
    try {
      const body: any = {
        title: f.title, desc: f.desc, meet: f.meet, scope: f.scope,
        start: new Date(f.start), end: new Date(f.end),
      };
      if (f.scope === "org") { body.visibility = f.visibility; body.audience = f.audience; }
      f._id ? await api("/api/events", { method: "PATCH", body: { id: f._id, ...body } }) : await api("/api/events", { method: "POST", body });
      setF(null); load(true);
    } catch (e: any) { setErr(e.message); }
  };

  /* ---------- delete (always asks first) ---------- */
  const askDelete = (e: any) => { setDelErr(""); setDelTarget(e); };
  const confirmDelete = async () => {
    if (!delTarget) return;
    setDeleting(true); setDelErr("");
    try {
      await api(`/api/events?id=${delTarget._id}`, { method: "DELETE" });
      setEv((old) => old.filter((x) => x._id !== delTarget._id)); // disappears at once
      setDelTarget(null); setF(null);
      load(true);
    } catch (e: any) { setDelErr(e.message); }
    finally { setDeleting(false); }
  };

  const toggleAudience = (id: string) =>
    setF({ ...f, audience: f.audience.includes(id) ? f.audience.filter((x: string) => x !== id) : [...f.audience, id] });

  /* ---------- colours ---------- */
  const chip = (e: any) =>
    new Date(e.end).getTime() <= Date.now() ? "bg-slate-400"
    : e.kind === "meeting" ? "bg-purple-500"
    : e.scope === "personal" ? "bg-slate-800"
    : e.visibility === "private" ? "bg-purple-900"
    : "bg-brand";

  const readOnly = f && !f.canEdit;
  const isOrgForm = f?.scope === "org" && f?.kind !== "meeting";
  const monthTitle = b.toLocaleDateString("en-US", { month: "long", year: "numeric" });

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-2"><h1 className="mr-auto text-2xl font-extrabold">Calendar</h1>
        <button className="btn2" onClick={() => setM(m - 1)}>‹</button><b className="w-40 text-center">{monthTitle}</b><button className="btn2" onClick={() => setM(m + 1)}>›</button><button className="btn2" onClick={() => setM(0)}>Today</button></div>

      {/* Tabs + options */}
      <div className="flex flex-wrap items-center gap-2">
        <button className={tab === "personal" ? "btn" : "btn2"} onClick={() => setTab("personal")}>My Calendar</button>
        <button className={tab === "org" ? "btn" : "btn2"} onClick={() => setTab("org")}>Organisation Calendar</button>
        <p className="ml-1 hidden text-sm text-muted lg:block">
          {tab === "personal"
            ? "Only you can see these events — not even admins."
            : canEditOrg
              ? "You can add and edit Organisation events."
              : "Organisation events — view only. Ask an admin for editor access."}
        </p>

        <div className="ml-auto flex flex-wrap items-center gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={showHolidays} onChange={(e) => toggleHolidays(e.target.checked)} />
            Holidays &amp; festivals
          </label>
          {isAdmin && tab === "org" && (
            <button className="btn2" onClick={() => setEditorsOpen(true)}><UserCog size={16} /> Who can edit</button>
          )}
        </div>
      </div>

      {/* Month grid */}
      <div className="card grid grid-cols-7 gap-px overflow-hidden bg-line">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d, i) => <div key={d} className={`bg-white py-2 text-center text-xs font-bold ${i === 0 ? "text-orange-600" : "text-muted"}`}>{d}</div>)}
        {Array.from({ length: b.getDay() }, (_, i) => <div key={"b" + i} className="bg-slate-50" />)}
        {Array.from({ length: n }, (_, i) => i + 1).map((d) => {
          const dt = new Date(year, month, d);
          const sunday = dt.getDay() === 0;
          const today = dt.toDateString() === now.toDateString();
          const dayHolidays = showHolidays ? holidays[dayKey(year, month, d)] || [] : [];
          const isPublic = dayHolidays.some((h) => h.type === "public");

          return <div key={d} onClick={() => add(d)} className={`min-h-[78px] p-1 text-xs sm:min-h-[104px] ${sunday || isPublic ? "bg-orange-50/40" : "bg-white"} ${canAdd ? "cursor-pointer hover:bg-purple-50" : ""}`}>
            <span className={`grid h-6 w-6 place-items-center rounded-full font-semibold ${today ? "bg-brand text-white" : sunday || isPublic ? "text-orange-600" : ""}`}>{d}</span>

            {dayHolidays.slice(0, 2).map((h) => (
              <div key={h.name} title={`${h.name} (${h.type === "public" ? "Public holiday" : h.type === "festival" ? "Festival" : "Observance"})`} className={`mt-0.5 truncate rounded-r px-1 py-px text-[10px] font-medium ${HOLIDAY_STYLE[h.type]}`}>{h.name}</div>
            ))}
            {dayHolidays.length > 2 && <div className="mt-0.5 px-1 text-[10px] text-slate-400" title={dayHolidays.slice(2).map((h) => h.name).join(", ")}>+{dayHolidays.length - 2} more</div>}

            {ev.filter((e) => new Date(e.start).toDateString() === dt.toDateString()).map((e) => <button key={e._id} onClick={(x) => { x.stopPropagation(); edit(e); }} className={`mt-0.5 block w-full truncate rounded px-1 text-left text-white ${chip(e)}`}>{new Date(e.start).getHours()}:{pad(new Date(e.start).getMinutes())} {e.title}</button>)}
          </div>;
        })}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded bg-brand" />Organisation</span>
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded bg-slate-800" />Personal</span>
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded bg-purple-500" />Meeting</span>
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded bg-slate-400" />Past</span>
        {showHolidays && <>
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded bg-orange-500" />Public holiday / Sunday</span>
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded bg-slate-300" />Festival</span>
        </>}
      </div>
      {err && !f && <p className="text-sm text-red-600">{err}</p>}

      {/* Events, holidays and festivals of the month */}
      <div className="card p-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-bold">{showHolidays ? "Events, holidays & festivals" : "Events"} in {monthTitle}</h2>
          <span className="rounded-full bg-purple-50 px-2 py-0.5 text-[11px] font-semibold text-purple-700">{monthEvents.length} {monthEvents.length === 1 ? "event" : "events"}</span>
        </div>

        {listRows.length === 0
          ? <p className="text-sm text-muted">Nothing scheduled this month.</p>
          : <ul className="divide-y divide-line text-sm">
              {listRows.map((row) => {
                /* ----- holiday / festival line ----- */
                if (row.holiday) {
                  const h = row.holiday;
                  return <li key={row.key} className="flex items-center gap-3 py-2">
                    <span className={`w-14 shrink-0 text-xs font-semibold ${h.type === "public" ? "text-orange-600" : "text-slate-500"}`}>{shortDate(row.date)}</span>
                    <i className={`h-2 w-2 shrink-0 rounded-full ${h.type === "public" ? "bg-orange-500" : "bg-slate-300"}`} />
                    <span className="min-w-0 flex-1 truncate">{h.name}</span>
                    {h.type === "public" && <span className="rounded bg-orange-50 px-1.5 text-[10px] font-semibold text-orange-700">Holiday</span>}
                    {h.type === "festival" && <span className="rounded bg-slate-100 px-1.5 text-[10px] font-semibold text-slate-500">Festival</span>}
                  </li>;
                }

                /* ----- event / meeting line (click to open, bin to delete) ----- */
                const e = row.event;
                const ended = new Date(e.end).getTime() <= Date.now();
                const label = eventLabel(e);
                return <li key={row.key} className="flex items-center gap-3 py-2">
                  <span className="w-14 shrink-0 text-xs font-semibold text-slate-700">{shortDate(row.date)}</span>
                  <i className={`h-2 w-2 shrink-0 rounded-full ${chip(e)}`} />
                  <button type="button" onClick={() => edit(e)} className="min-w-0 flex-1 text-left" title="Open event">
                    <b className={`block truncate font-semibold ${ended ? "text-slate-400" : ""}`}>{e.title}</b>
                    <small className="block truncate text-muted">{timeText(new Date(e.start))} – {timeText(new Date(e.end || e.start))}{e.desc ? ` · ${e.desc}` : ""}</small>
                  </button>
                  <span className={`hidden shrink-0 rounded px-1.5 text-[10px] font-semibold sm:inline ${EVENT_BADGE[label]}`}>{label}</span>
                  {e.googleMeetLink && !ended && (
                    <a href={e.googleMeetLink} target="_blank" rel="noreferrer" title="Join Google Meet" aria-label={`Join Google Meet for ${e.title}`} className="shrink-0 rounded-md p-1.5 text-brand transition hover:bg-purple-50"><Video size={16} /></a>
                  )}
                  {e.canEdit && (
                    <button type="button" onClick={() => askDelete(e)} title="Delete event" aria-label={`Delete ${e.title}`} className="shrink-0 rounded-md p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600"><Trash2 size={16} /></button>
                  )}
                </li>;
              })}
            </ul>}

        {showHolidays && !hasHolidayData(year) && <p className="mt-2 text-xs text-muted">Full holiday data is available for 2026 and 2027. Other years show the fixed national days only.</p>}
        {showHolidays && <p className="mt-2 text-xs text-slate-400">India · Central Government (DoPT) list. Festival dates that follow the moon may shift by a day.</p>}
      </div>

      {/* Event form */}
      {f && <Modal title={readOnly ? "Event details" : f._id ? "Edit event" : f.scope === "personal" ? "New personal event" : "New organisation event"} onClose={() => setF(null)}>
        <div className="space-y-2.5"><input className="inp w-full" placeholder="Title" disabled={readOnly} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <div className="flex gap-2"><input type="datetime-local" disabled={readOnly} className="inp min-w-0 flex-1" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /><input type="datetime-local" disabled={readOnly} className="inp min-w-0 flex-1" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></div>
          <textarea className="inp w-full" rows={3} placeholder="Description" disabled={readOnly} value={f.desc || ""} onChange={(e) => setF({ ...f, desc: e.target.value })} />

          {/* Who can see an Organisation event */}
          {isOrgForm && !readOnly && <div className="space-y-2 rounded-lg border border-line p-3">
            <label className="block text-sm font-semibold">Who can see this event?</label>
            <select className="inp w-full" value={f.visibility} onChange={(e) => setF({ ...f, visibility: e.target.value as Visibility })}>
              <option value="everyone">Everyone in the organisation</option>
              <option value="selected">Only selected people</option>
              <option value="private">Private — only me</option>
            </select>
            {f.visibility === "selected" && <div className="max-h-40 overflow-auto rounded-lg border border-line">
              {people.map((p) => <label key={p._id} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-purple-50">
                <input type="checkbox" checked={f.audience.includes(p._id)} onChange={() => toggleAudience(p._id)} />{p.name}<small className="text-muted">{p.email}</small></label>)}
            </div>}
            <p className="text-xs text-muted">
              {f.visibility === "everyone" ? "Everyone is notified." : f.visibility === "selected" ? `${f.audience.length} selected — only they are notified.` : "Nobody else sees or is notified about this event."}
            </p>
          </div>}

          {readOnly && <p className="text-xs text-muted">{f.scope === "org" ? "Organisation event" : "Event"} · {f.visibility === "selected" ? "Shared with selected people" : f.visibility === "private" ? "Private" : "Visible to everyone"}</p>}

          {!f._id && !readOnly && <label className="flex gap-2 text-sm"><input type="checkbox" checked={f.meet} onChange={(e) => setF({ ...f, meet: e.target.checked })} />Add a Meet video link</label>}
          {f.googleMeetLink && (new Date(f.end).getTime() <= Date.now()
            ? <p className="text-sm text-muted">Meeting ended</p>
            : <a className="font-semibold text-brand" href={f.googleMeetLink} target="_blank" rel="noreferrer">Join Google Meet ↗</a>)}
          {f.createdBy && <p className="text-xs text-muted">Created by {f.createdBy}</p>}{err && <p className="text-sm text-red-600">{err}</p>}</div>
        {!readOnly && <div className="mt-4 flex justify-end gap-2">{f._id && <button className="btn2 mr-auto text-red-600" onClick={() => askDelete(f)}><Trash2 size={16} /> Delete</button>}<button className="btn" onClick={save}>Save</button></div>}</Modal>}

      {/* Delete confirmation */}
      {delTarget && <Modal title="Delete this event?" onClose={() => { if (!deleting) setDelTarget(null); }}>
        <p className="text-sm">
          <b>{delTarget.title}</b> on {new Date(delTarget.start).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })} will be removed
          {delTarget.googleEventId ? " from the calendar and from Google Calendar" : ""}.
        </p>
        {delTarget.scope !== "personal" && delTarget.visibility !== "private" && <p className="mt-2 text-xs text-muted">The people it was shared with will be told it was cancelled.</p>}
        {delErr && <p className="mt-2 text-sm text-red-600">{delErr}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn2" disabled={deleting} onClick={() => setDelTarget(null)}>Cancel</button>
          <button className="btn bg-red-600 hover:bg-red-700" disabled={deleting} onClick={confirmDelete}>{deleting ? "Deleting…" : "Delete"}</button>
        </div>
      </Modal>}

      {editorsOpen && <EditorsModal onClose={() => setEditorsOpen(false)} onChanged={() => api("/api/calendar/access").then((a) => setCanEditOrg(Boolean(a.canEditOrg))).catch(() => {})} />}
    </div>
  );
}

/* ==========================================================================
   4. WHO CAN EDIT THE ORGANISATION CALENDAR (admin only)
   ========================================================================== */
function EditorsModal({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [rows, setRows] = useState<Editor[]>([]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => { api("/api/calendar/editors").then(setRows).catch((e) => setErr(e.message)); }, []);

  const toggle = async (row: Editor) => {
    setBusy(row._id); setErr("");
    try {
      await api("/api/calendar/editors", { method: "PATCH", body: { userId: row._id, enabled: !row.orgCalendarEditor } });
      setRows((old) => old.map((r) => (r._id === row._id ? { ...r, orgCalendarEditor: !r.orgCalendarEditor } : r)));
      onChanged();
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(""); }
  };

  const shown = rows.filter((r) => `${r.name} ${r.email}`.toLowerCase().includes(search.toLowerCase()));

  return <Modal title="Who can edit the Organisation calendar" onClose={onClose}>
    <p className="mb-3 text-sm text-muted">Administrators can always edit. Switch on the people you trust to add and change Organisation events.</p>
    <input className="inp mb-3 w-full" placeholder="Search people…" value={search} onChange={(e) => setSearch(e.target.value)} />
    <div className="max-h-72 overflow-auto rounded-lg border border-line">
      {shown.map((r) => <div key={r._id} className="flex items-center gap-3 border-b border-line px-3 py-2.5 last:border-0">
        <span className="min-w-0 flex-1"><b className="block truncate text-sm">{r.name}</b><small className="block truncate text-muted">{r.email}</small></span>
        {r.role === "admin"
          ? <span className="rounded-full bg-purple-50 px-2.5 py-1 text-xs font-semibold text-purple-700">Admin</span>
          : <button
              role="switch" aria-checked={r.orgCalendarEditor} disabled={busy === r._id} onClick={() => toggle(r)}
              className={`relative h-6 w-11 shrink-0 rounded-full transition ${r.orgCalendarEditor ? "bg-brand" : "bg-slate-300"} disabled:opacity-60`}
            >
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${r.orgCalendarEditor ? "left-[22px]" : "left-0.5"}`} />
            </button>}
      </div>)}
      {!shown.length && <p className="p-6 text-center text-sm text-muted">No people found.</p>}
    </div>
    {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
    <div className="mt-4 flex justify-end"><button className="btn" onClick={onClose}>Done</button></div>
  </Modal>;
}
