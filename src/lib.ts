import type { Change, Data, Row, School, ScheduleEvent, EventType } from "./types";

export const TYPE_META: Record<EventType, { label: string; color: string }> = {
  register: { label: "報名", color: "var(--c-register)" },
  payment: { label: "繳費", color: "var(--c-register)" },
  upload: { label: "上傳資料", color: "var(--c-register)" },
  admit_card: { label: "准考證", color: "var(--c-muted)" },
  venue: { label: "試場公告", color: "var(--c-muted)" },
  exam: { label: "考試", color: "var(--c-exam)" },
  result: { label: "放榜", color: "var(--c-result)" },
  score: { label: "成績單", color: "var(--c-muted)" },
  regrade: { label: "複查", color: "var(--c-muted)" },
  enroll: { label: "報到", color: "var(--c-enroll)" },
  waitlist: { label: "備取", color: "var(--c-enroll)" },
  other: { label: "公告", color: "var(--c-muted)" },
};

/** "2026-11-10T09:00" → Date（以台灣時間解讀） */
export function toDate(s: string): Date {
  return new Date(s.length <= 10 ? `${s}T00:00:00+08:00` : `${s}:00+08:00`);
}

export function dayKey(s: string): string {
  return s.slice(0, 10);
}

/** Date → 台灣時間的年、月、日、星期。一律用台灣時間，不受瀏覽器時區影響（海外考生或時區設錯的裝置也不會差一天） */
export function tw(d: Date): { y: number; m: number; d: number; dow: number } {
  const t = new Date(d.getTime() + 8 * 3600000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), dow: t.getUTCDay() };
}
/** Date → 台灣時間的 "YYYY-MM-DD" */
export function twKey(d: Date): string {
  const p = tw(d);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

const WEEK = "日一二三四五六";
export function fmtDay(s: string, withWeek = true): string {
  const p = tw(toDate(s));
  const md = `${p.m}/${p.d}`;
  return withWeek ? `${md}（${WEEK[p.dow]}）` : md;
}

/** 精簡版：11/10(一)，給空間有限的標籤用 */
export function fmtDayW(s: string): string {
  const p = tw(toDate(s));
  return `${p.m}/${p.d}(${WEEK[p.dow]})`;
}

export function fmtTime(s: string): string {
  return s.length > 10 ? s.slice(11, 16) : "";
}

export function fmtWhen(e: ScheduleEvent): string {
  const one = (s: string) => `${fmtDay(s)}${fmtTime(s) ? " " + fmtTime(s) : ""}`;
  // 同一天：7/21（三） 10:00–14:00，不重複日期
  if (e.start && e.end && e.start.slice(0, 10) === e.end.slice(0, 10)) {
    const a = fmtTime(e.start), b = fmtTime(e.end);
    return a && b ? `${fmtDay(e.start)} ${a}–${b}` : one(e.start);
  }
  if (e.start && e.end) return `${one(e.start)} – ${one(e.end)}`;
  if (e.end) return `${one(e.end)} 前`;
  return one(e.start!);
}

export function rows(data: Data, showNearKin: boolean): Row[] {
  const out: Row[] = [];
  for (const school of data.schools) {
    for (const program of school.programs) {
      if (!showNearKin && program.kind === "near_kin") continue;
      for (const group of program.groups) out.push({ school, program, group });
    }
  }
  return out;
}

export function findEvent(s: School, type: EventType): ScheduleEvent | undefined {
  return s.schedule.find((e) => e.type === type);
}

export function weightLabel(p: { weight_pct?: number; weight_x?: number }): string {
  if (p.weight_pct != null) return `${p.weight_pct}%`;
  if (p.weight_x != null) return `×${p.weight_x}`;
  return "—";
}

/** 所有 116 年度（已查證）的日程，攤平成單一事件清單 */
export interface FlatEvent extends ScheduleEvent {
  school: School;
  idx: number;
}
export function verifiedEvents(data: Data): FlatEvent[] {
  return data.schools
    .filter((s) => s.status === "verified")
    .flatMap((s) => s.schedule.map((e, idx) => ({ ...e, school: s, idx })));
}

/** 每校下一個重要節點（開放報名 → 報名截止 → 考試），依時間排序 */
/** 只有日期（沒有時間）的事件，整天都算「還沒過」：考試當天仍顯示「今天 考試」 */
export function untilOf(s: string): Date {
  return s.length <= 10 ? new Date(+toDate(s) + 86400000 - 1) : toDate(s);
}

export function nextDeadlines(data: Data, now: Date, n = 4, sel: (id: string) => boolean = () => true) {
  type Kind = "open" | "close" | "exam" | "result";
  const perSchool: { when: Date; text: string; school: School; kind: Kind }[] = [];
  for (const s of data.schools.filter((x) => x.status === "verified" && sel(x.id))) {
    const reg = s.schedule.find((e) => e.type === "register");
    const exam = s.schedule.find((e) => e.type === "exam");
    const result = s.schedule.find((e) => e.type === "result");
    // 考完以後：放榜，以及放榜後要自己完成的報到／意願登記（有截止時間的才算）
    const steps = s.schedule.filter((e) => (e.type === "enroll" || e.type === "waitlist") && e.end);
    const cands = [
      reg?.start && { when: toDate(reg.start), until: untilOf(reg.start), text: "開放報名", kind: "open" as const },
      reg?.end && { when: toDate(reg.end), until: untilOf(reg.end), text: "報名截止", kind: "close" as const },
      exam?.start && { when: toDate(exam.start), until: untilOf(exam.start), text: "考試", kind: "exam" as const },
      result?.start && { when: toDate(result.start), until: untilOf(result.start), text: "放榜", kind: "result" as const },
      ...steps.map((e) => ({ when: toDate(e.end!), until: untilOf(e.end!), text: e.short ?? (e.type === "enroll" ? "報到截止" : "備取手續截止"), kind: "close" as const })),
    ].filter(Boolean) as { when: Date; until: Date; text: string; kind: Kind }[];
    const next = cands.filter((c) => c.until >= now).sort((a, b) => +a.when - +b.when)[0];
    if (next) perSchool.push({ when: next.when, text: next.text, kind: next.kind, school: s });
  }
  return perSchool.sort((a, b) => +a.when - +b.when).slice(0, n);
}

export function daysUntil(when: Date, now: Date): number {
  // 以台灣的日曆天計
  const a = tw(now), b = tw(when);
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86400000);
}

/** 報名狀態：報名期間內回傳距截止幾天（以日曆天計），截止後回傳 closed；還沒開始或沒有日期回傳 null */
export function regStatus(s: School, now: Date): { state: "open"; days: number; end: string } | { state: "closed" } | null {
  if (s.status !== "verified") return null;
  const reg = s.schedule.find((e) => e.type === "register");
  if (!reg?.start || !reg.end) return null;
  const a = toDate(reg.start), b = toDate(reg.end);
  if (now < a) return null;
  if (now > b) return { state: "closed" };
  return { state: "open", days: daysUntil(b, now), end: reg.end };
}

/** 頁碼來源給人看：台大簡章按檔案分，資料裡用檔名（ntu-common p1），顯示時換成檔案名稱 */
const SRC_FILES: Record<string, string> = { "ntu-schedule": "重要日程表", "ntu-common": "共同規定", "ntu-periods": "筆試節次表" };
export function srcLabel(src: string): string {
  return src.replace(/\bntu-([a-z]+|\d{3})\b/g, (m, x: string) => SRC_FILES[m] ?? (/^\d{3}$/.test(x) ? `${x} 系所分則` : m));
}

/** 繳費（取號）步驟比報名登錄早截止時，回傳提醒文字，用簡章原本的步驟名稱；沒有就回傳 null */
export function earlyPayNote(s: School, regEnd: string, now: Date): string | null {
  const pay = s.schedule.find((e) => e.type === "payment" && e.end && toDate(e.end) < toDate(regEnd));
  if (!pay?.end) return null;
  const day = fmtDay(pay.end) === fmtDay(regEnd) ? "當天" : fmtDayW(pay.end);
  return `${pay.label}${toDate(pay.end) < now ? "已截止" : "較早截止"}：${day} ${fmtTime(pay.end)}`;
}

/** 節點篩選：把細的日程類型歸成四大類 */
export const PHASES = {
  all: { label: "全部節點", types: [] as string[] },
  apply: { label: "報名・繳費", types: ["register", "payment", "upload"] },
  exam: { label: "考試", types: ["exam", "admit_card", "venue"] },
  result: { label: "放榜・成績・複查", types: ["result", "score", "regrade"] },
  enroll: { label: "報到・備取", types: ["enroll", "waitlist"] },
} as const;
export type Phase = keyof typeof PHASES;

export function phaseOk(phase: Phase, type: string): boolean {
  return phase === "all" || (PHASES[phase].types as readonly string[]).includes(type);
}

/** 學校篩選：下拉選了某校就只看那校；沒選且開了「只看我的志願」就只看志願清單 */
export type Sel = (id: string) => boolean;
export function makeSel(school: string, mine: string[], mineOnly: boolean): Sel {
  if (school !== "all") return (id) => id === school;
  if (mineOnly && mine.length) return (id) => mine.includes(id);
  return () => true;
}

/** 簡章更正：最近 RECENT_DAYS 天內的變動會在網站上標出來 */
export const RECENT_DAYS = 45;
export interface FlatChange extends Change { school: School }
export function recentChanges(data: Data, now: Date): FlatChange[] {
  const cut = +now - RECENT_DAYS * 86400000;
  return data.schools
    .flatMap((s) => (s.changes ?? []).map((c) => ({ ...c, school: s })))
    .filter((c) => +toDate(c.date) >= cut)
    .sort((a, b) => b.date.localeCompare(a.date));
}
/** 某個位置（schedule.register、group:xxx…）最近有沒有變動 */
export function changesAt(s: School, where: string | string[], now: Date): Change[] {
  const ws = Array.isArray(where) ? where : [where];
  const cut = +now - RECENT_DAYS * 86400000;
  return (s.changes ?? []).filter((c) => ws.includes(c.where) && +toDate(c.date) >= cut);
}
export function changeTip(cs: Change[]): string {
  return cs.map((c) => `${fmtDayW(c.date)} 更正：${c.what}${c.before ? `（原：${c.before}）` : ""}`).join("\n");
}

/** "2026-11-01" → "11/1"；查證日期用 */
export function fmtMD(s?: string): string {
  if (!s) return "—";
  const [, m, d] = s.slice(0, 10).split("-").map(Number);
  return `${m}/${d}`;
}
