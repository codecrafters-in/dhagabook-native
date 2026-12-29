import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { spotText, type AttendanceGrid, type LeaveRow, type TodayRow } from "@dhagabook/shared";
import { api } from "./client";
import { friendlyError } from "./errors";
import { addDays } from "./forms";
import { shortDate, todayIso } from "./format";
import { dayMark } from "./home-logic";
import type { Loaded } from "./hooks";
import type { IconName } from "./icons";
import { ConfirmSheet } from "./sheets";
import { hrs, MARK_NAME } from "./staff-logic";
import { Select, SheetFrame } from "./ui-forms";
import { SpotRows } from "./where";
import { Async, Button, Empty, Field, Ico, Note, Txt, go, t } from "./ui";

type Person = AttendanceGrid["employees"][number];
const GOOD = { bg: t.receive.bg, text: t.receive.text }, WARN = { bg: t.pay.bg, text: t.pay.text }, BAD = { bg: "#FDECEC", text: t.alert }, PLAIN = { bg: t.primaryTint, text: t.muted };
const LOOK: Record<string, { bg: string; text: string }> = { P: GOOD, H: WARN, L: WARN, A: BAD, W: PLAIN };
/** The figures over the list; each is also the filter for it. */
const TILES = [["P", "Present"], ["A", "Absent"], ["L", "Leave"], ["H", "Half day"], ["W", "Off"], ["none", "To mark"]] as const;
export const isDayFilter = (v?: string): boolean => TILES.some(([k]) => k === v);
const CHOICES: { mark: string; icon: IconName; text: string }[] = [
  { mark: "P", icon: "check", text: "Full day, paid" }, { mark: "H", icon: "clock", text: "Half a day is paid" }, { mark: "L", icon: "calendar", text: "Paid or unpaid leave" }, { mark: "W", icon: "home", text: "Paid day off" }, { mark: "A", icon: "close", text: "Not paid" },
];

export function DayStepper({ day, onChange }: { day: string; onChange: (d: string) => void }) {
  const today = todayIso(), b = { width: 44, height: 44, alignItems: "center", justifyContent: "center" } as const;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 14 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Previous day" style={b} onPress={() => onChange(addDays(day, -1))}><Ico n="back" size={20} color={t.ink} /></Pressable>
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 }}>
        <Txt size={15} weight="700">{day === today ? "Today, " : ""}{shortDate(day, true)}</Txt>
        {day !== today ? <Pressable accessibilityRole="button" accessibilityLabel="Go to today" hitSlop={10} onPress={() => onChange(today)}><Txt size={13} weight="700" tone={t.primary}>Today</Txt></Pressable> : null}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Next day" disabled={day >= today} style={[b, { opacity: day >= today ? 0.3 : 1 }]} onPress={() => onChange(addDays(day, 1))}><Ico n="next" size={20} color={t.ink} /></Pressable>
    </View>
  );
}

/** Marks of one day. A tap shows at once; the server is asked behind it, and the old mark comes back when it says no. */
export function useDay(day: string, grid: Loaded<AttendanceGrid>, board: Loaded<TodayRow[]>) {
  const [mine, setMine] = useState<Record<string, string>>({}), [err, setErr] = useState(""), [last, setLast] = useState<{ id: string; name: string; from: string; to: string } | null>(null), waiting = useRef(0);
  const n = String(Number(day.slice(8)));
  useEffect(() => { setMine({}); setLast(null); setErr(""); }, [day]);
  // Fresh from the server and nothing on its way: the server's marks are the ones to show.
  useEffect(() => { if (grid.data && !waiting.current) setMine({}); }, [grid.data]);
  useEffect(() => { if (!last) return; const x = setTimeout(() => setLast(null), 6000); return () => clearTimeout(x); }, [last]);
  const people = (grid.data?.employees ?? []).map((e) => (e.id in mine ? { ...e, marks: { ...e.marks, [n]: mine[e.id]! } } : e));
  const now = (e: Person) => board.data?.find((b) => b.id === e.id);
  const own = (e: Person) => e.marks[n] ?? "", of = (e: Person) => dayMark(e, day, now(e)?.status);
  const put = (id: string, mark: string) => api.put("/attendance", { employeeId: id, date: day, mark: mark || null });
  const done = () => { waiting.current--; if (!waiting.current) { grid.reload(); board.reload(); } };
  async function set(e: Person, mark: string, undo = false) {
    const from = own(e);
    if (from === mark) return;
    waiting.current++; setErr(""); setMine((m) => ({ ...m, [e.id]: mark })); setLast(undo ? null : { id: e.id, name: e.name, from, to: mark });
    try { await put(e.id, mark); } catch (x) { setMine((m) => ({ ...m, [e.id]: from })); setLast(null); setErr(`${e.name}: ${friendlyError(x)}`); } finally { done(); }
  }
  /** Nobody on a weekly off or an approved leave is in here. */
  const rest = people.filter((e) => !own(e) && of(e) !== "L");
  async function allPresent() {
    waiting.current++;
    const fails: string[] = [];
    try { for (let i = 0; i < rest.length; i += 5) await Promise.all(rest.slice(i, i + 5).map((e) => put(e.id, "P").then(() => setMine((m) => ({ ...m, [e.id]: "P" })), (x) => { fails.push(`${e.name}: ${friendlyError(x)}`); }))); } finally { done(); }
    setLast(null);
    if (fails.length) throw new Error(fails.slice(0, 3).join("\n"));
  }
  return { people, now, own, of, set, rest, allPresent, err, last, undo: () => { const e = last && people.find((x) => x.id === last.id); if (e && last) void set(e, last.from, true); } };
}
export type Day = ReturnType<typeof useDay>;

/** How many are where, all six at once. A tap shows only those people; the same tap again shows everyone. */
export function DayTiles({ d, show, onShow }: { d: Day; show: string; onShow: (v: string) => void }) {
  return (
    <View style={{ flexDirection: "row", gap: 6 }}>
      {TILES.map(([k, label]) => {
        const n = d.people.filter((e) => (d.of(e) || "none") === k).length, on = show === k, c = k === "none" ? (n ? WARN : PLAIN) : LOOK[k]!;
        return (
          <Pressable key={k} accessibilityRole="button" accessibilityLabel={`${label}: ${n}`} accessibilityState={{ selected: on }} onPress={() => onShow(on ? "all" : k)}
            style={{ flex: 1, minHeight: 54, borderRadius: 12, alignItems: "center", justifyContent: "center", gap: 1, borderWidth: 1, borderColor: on ? t.primary : t.line, backgroundColor: on ? t.primary : t.surface }}>
            <Txt size={17} weight="700" tone={on ? t.primaryOnColor : n ? c.text : t.muted}>{n}</Txt>
            <Txt size={11} weight="600" lines={1} tone={on ? t.primaryOnColor : t.muted}>{label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

/** Everyone on one day. Not marked yet: Present or Absent in one tap. Marked: the mark, and a tap changes it. */
export function DayPeople({ d, day, show, onShow, grid, edit, onDone }: { d: Day; day: string; show: string; onShow: (v: string) => void; grid: Loaded<AttendanceGrid>; edit: boolean; onDone: () => void }) {
  const [open, setOpen] = useState<string | null>(null), [q, setQ] = useState(""), w = q.trim().toLowerCase();
  const rows = d.people.filter((e) => (show === "all" || (d.of(e) || "none") === show) && (!w || e.name.toLowerCase().includes(w))), who = d.people.find((e) => e.id === open);
  const quick = (e: Person, mark: string, icon: IconName) => (
    <Pressable accessibilityRole="button" accessibilityLabel={`${e.name}: ${MARK_NAME[mark]}`} onPress={() => void d.set(e, mark)}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: LOOK[mark]!.bg, opacity: pressed ? 0.5 : 1 })}><Ico n={icon} size={20} color={LOOK[mark]!.text} stroke={2.4} /></Pressable>
  );
  /** When they came and left, or why they count as on leave. */
  const line = (e: Person) => {
    const x = d.now(e);
    if (x?.inAt) return `In ${x.inAt}${x.outAt ? ` · Out ${x.outAt}` : x.status === "on_break" ? " · On a break" : ""}${x.workedMin ? ` · ${hrs(x.workedMin)}` : ""}`;
    return !d.own(e) && d.of(e) === "L" ? "Approved leave" : d.of(e) ? "" : "Not marked yet";
  };
  return (
    <>
      {d.people.length > 10 ? <Field value={q} onChangeText={setQ} placeholder="Search name" returnKeyType="search" /> : null}
      {d.err ? <Note bad>{d.err}</Note> : null}
      <Async load={grid}>{(g) => g.employees.length === 0 ? <Empty title="No employees yet" hint="Add your team, then mark who came." action={{ label: "Add employee", href: "/staff/new" }} />
        : rows.length === 0 ? <Empty title={w ? "No one by that name" : show === "none" ? "Everyone is marked" : "Nobody here"} hint={w ? "Try another name." : show === "none" ? "Nothing left to do for this day." : "Tap the figure again to see everyone."} />
        : (
          <View style={{ backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 16, paddingHorizontal: 12 }}>
            {rows.map((e, i) => {
              const m = d.of(e), c = LOOK[m] ?? PLAIN, sub = line(e), spot = d.now(e)?.inSpot;
              return (
                <View key={e.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 60, paddingVertical: spot ? 6 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: t.line }}>
                  <Pressable accessibilityRole="button" accessibilityLabel={`${e.name}, ${MARK_NAME[m]}`} onPress={() => (edit ? setOpen(e.id) : go(`/staff/${e.id}`))} style={{ flex: 1, minHeight: 60, flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}><Txt size={13} weight="700" tone={c.text}>{initials(e.name)}</Txt></View>
                    <View style={{ flex: 1, gap: 1 }}><Txt size={15} weight="600" lines={1}>{e.name}</Txt>{sub ? <Txt size={12} tone={t.muted} lines={1}>{sub}</Txt> : null}{spot ? <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><Ico n="pin" size={13} color={spot.inside || !spot.place ? t.muted : t.pay.text} /><Txt size={12} tone={spot.inside || !spot.place ? t.muted : t.pay.text} lines={1} style={{ flex: 1 }}>{spotText(spot)}</Txt></View> : null}</View>
                    {m ? <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, height: 30, borderRadius: 15, backgroundColor: c.bg }}><Txt size={13} weight="700" tone={c.text}>{MARK_NAME[m]}</Txt>{edit ? <Ico n="chevron" size={14} color={c.text} /> : null}</View> : null}
                  </Pressable>
                  {!m && edit ? <>{quick(e, "P", "check")}{quick(e, "A", "close")}</> : null}
                </View>
              );
            })}
          </View>
        )}</Async>
      {edit && show !== "none" && d.people.some((e) => !d.of(e)) ? <Pressable accessibilityRole="button" hitSlop={8} onPress={() => onShow("none")} style={{ alignSelf: "center", minHeight: 36, justifyContent: "center" }}><Txt size={13} weight="700" tone={t.primary}>Show only who is not marked</Txt></Pressable> : null}
      <MarkSheet who={who} day={day} d={d} onClose={() => setOpen(null)} onDone={() => { setOpen(null); onDone(); }} />
    </>
  );
}

/** Stays at the bottom: undo the last tap, or finish the rest in one go. */
export function DayBar({ d, day }: { d: Day; day: string }) {
  const [ask, setAsk] = useState(false), n = d.rest.length, off = d.people.length - n;
  const bar = { paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.surface } as const;
  return (
    <>
      {d.last ? (
        <View style={[bar, { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 69 }]}>
          <Txt size={14} weight="600" lines={1} style={{ flex: 1 }}>{d.last.name}: {MARK_NAME[d.last.to]}</Txt>
          <Pressable accessibilityRole="button" accessibilityLabel="Undo" hitSlop={8} onPress={d.undo} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 8 }}><Txt size={15} weight="700" tone={t.primary}>Undo</Txt></Pressable>
        </View>
      ) : n > 0 ? <View style={bar}><Button icon="check" label={off ? `Mark the other ${n} present` : `Mark all ${n} present`} onPress={() => setAsk(true)} /></View> : null}
      <ConfirmSheet visible={ask} danger={false} title={`Mark ${n} ${n === 1 ? "person" : "people"} present?`} confirmLabel="Mark present" onClose={() => setAsk(false)} onConfirm={d.allPresent}
        message={`${shortDate(day, true)}: ${d.rest.slice(0, 6).map((e) => e.name).join(", ")}${n > 6 ? ` and ${n - 6} more` : ""}. Those who are absent, on leave or have a weekly off stay as they are.`} />
    </>
  );
}

const LEAVE_KINDS = [{ value: "casual", label: "Casual leave (paid)" }, { value: "sick", label: "Sick leave (paid)" }, { value: "earned", label: "Earned leave (paid)" }, { value: "unpaid", label: "Unpaid leave" }];
/** What this person's day was, in words. Leave asks one more thing: it is a real approved leave request, so payroll knows whether it is paid. */
function MarkSheet({ who, day, d, onClose, onDone }: { who?: Person; day: string; d: Day; onClose: () => void; onDone: () => void }) {
  const [leave, setLeave] = useState(false), [type, setType] = useState("casual"), [reason, setReason] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { setLeave(false); setType("casual"); setReason(""); setErr(""); }, [who?.id]);
  async function give() {
    if (!who) return;
    setBusy(true); setErr("");
    let made: { id?: string } | undefined;
    try {
      // Already on an approved leave that day (it was marked something else since): only the mark goes back.
      const had = (await api.get<LeaveRow[]>("/leave-requests")).some((l) => l.employeeId === who.id && l.status === "approved" && l.fromDate <= day && l.toDate >= day);
      if (had) { void d.set(who, "L"); onClose(); return; }
      made = await api.post<{ id?: string }>("/leave-requests", { employeeId: who.id, fromDate: day, toDate: day, type, reason }); await api.post(`/leave-requests/${made?.id}/decision`, { status: "approved" }); onDone();
    } catch (x) { if (made?.id) await api.post(`/leave-requests/${made.id}/decision`, { status: "rejected" }).catch(() => undefined); setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  const cur = who ? d.of(who) : "";
  const pick = (mark: string) => { if (!who) return; if (mark === "L") { if (cur === "L") onClose(); else setLeave(true); } else { void d.set(who, mark); onClose(); } };
  return (
    <SheetFrame visible={!!who} title={who ? (leave ? `Leave for ${who.name}` : who.name) : ""} onClose={onClose}
      footer={leave ? <View style={{ flexDirection: "row", gap: 10 }}><View style={{ flex: 1 }}><Button kind="ghost" label="Back" onPress={() => setLeave(false)} /></View><View style={{ flex: 2 }}><Button label="Give leave" onPress={() => void give()} busy={busy} /></View></View> : undefined}>
      <Txt size={13} tone={t.muted}>{shortDate(day, true)}</Txt>
      {leave ? (
        <>
          <Select label="Kind of leave" value={type} onChange={(v) => setType(v || "casual")} options={LEAVE_KINDS} />
          <Field label="Reason (optional)" value={reason} onChangeText={setReason} maxLength={200} autoCapitalize="sentences" />
          <Note>{type === "unpaid" ? "This day is not paid." : "This day is paid."} It is saved as an approved leave.</Note>
          {err ? <Note bad>{err}</Note> : null}
        </>
      ) : (
        <>
          <View style={{ gap: 8 }}>
            {CHOICES.map((x) => {
              const on = cur === x.mark, c = LOOK[x.mark]!;
              return (
                <Pressable key={x.mark} accessibilityRole="radio" accessibilityLabel={MARK_NAME[x.mark]} accessibilityState={{ checked: on }} onPress={() => pick(x.mark)}
                  style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 12, borderRadius: 14, borderWidth: on ? 2 : 1, borderColor: on ? t.primary : t.line }}>
                  <View style={{ width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}><Ico n={x.icon} size={18} color={c.text} stroke={2.2} /></View>
                  <View style={{ flex: 1 }}><Txt size={15} weight="600">{MARK_NAME[x.mark]}</Txt><Txt size={12} tone={t.muted}>{x.text}</Txt></View>
                  {on ? <Ico n="check" size={20} color={t.primary} stroke={2.4} /> : null}
                </Pressable>
              );
            })}
          </View>
          {who && d.now(who)?.inAt ? <SpotRows {...d.now(who)!} /> : null}
          <View style={{ flexDirection: "row", gap: 10 }}>
            {who && d.own(who) && cur !== "L" ? <View style={{ flex: 1 }}><Button kind="ghost" label="Clear mark" onPress={() => { void d.set(who, ""); onClose(); }} /></View> : null}
            <View style={{ flex: 1 }}><Button kind="ghost" label="Open profile" onPress={() => { const id = who?.id; onClose(); if (id) go(`/staff/${id}`); }} /></View>
          </View>
        </>
      )}
    </SheetFrame>
  );
}
