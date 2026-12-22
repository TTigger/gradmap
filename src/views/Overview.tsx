import { Fragment, useState } from "react";
import type { Data, EventType, Group, HistoryRecord, Program, School, ScheduleEvent } from "../types";
import { fmtDayW, fmtTime, fmtWhen, toDate, untilOf, weightLabel, srcLabel, TYPE_META, type Sel } from "../lib";

/**
 * 大比較表：只收各校資工所本所（main）＋台大網媒所。
 * 1. 依考試日排序的考試節次表（同一天的學校放在同一個日期帶，一眼看出撞期）
 * 2. 全流程：報名截止 → 准考證 → 試場 → 考試 → 放榜 → 成績單 → 複查 → 報到 → 遞補
 * 3. 其他比較：名額、去年報名人數、報名費、考區、英文、同分參酌
 */

const EXTRA = new Set(["ntu-inm"]);

interface Line {
  school: School;
  programs: { p: Program; g: Group }[]; // 考科完全相同的組別合併成一列
  day: string; // 考試日（不考筆試的是口試／面試日，沒有就用學校考試日）
  review: boolean;
}

const short = (p: Program, g: Group) => {
  const pn = p.name
    .replace(/^資訊聯招－/, "")
    .replace(/資訊工程學系碩士班與人工智慧碩士班聯合招生/, "資工＋AI 碩士班聯招")
    .replace(/（原資訊科學系）/, "")
    .replace(/資訊工程學?系/, "資工系")
    .replace(/資訊網路與多媒體研究所碩士班/, "網媒所")
    .replace(/資訊科學與工程研究所碩士班/, "資科工所")
    .replace(/碩士班$/, "");
  const gn = /^(不分組|一般生|—)|^聯合招生|^不分組（/.test(g.name) ? "" : g.name.replace(/（.*?）$/, "").replace(/資訊科學與工程研究所/, "資科工所");
  if (gn.startsWith(pn)) return gn;
  return gn && !pn.includes(gn) ? `${pn} ${gn}` : pn;
};

const timeOf = (period?: string) => period?.match(/(\d{1,2}:\d{2})\s*[–-]\s*(\d{1,2}:\d{2})/);
const slotOf = (period?: string) => period?.match(/第\s*[一二三四五六1-6]\s*節/)?.[0].replace(/\s/g, "");

function linesOf(data: Data, sel: Sel): Line[] {
  const out: Line[] = [];
  for (const s of data.schools) {
    if (!sel(s.id)) continue;
    const bySig = new Map<string, Line>();
    for (const p of s.programs) {
      if (p.kind !== "main" && !EXTRA.has(p.id)) continue;
      if (p.stub) continue;
      for (const g of p.groups) {
        const sig = p.review_only ? `review:${p.id}` : g.papers.map((x) => `${x.name}@${x.period ?? ""}@${weightLabel(x)}`).join("|");
        const day = g.exam_day ?? s.schedule.find((e) => e.type === "exam")?.start?.slice(0, 10) ?? "9999";
        const key = `${sig}#${day}`;
        const hit = bySig.get(key);
        if (hit) hit.programs.push({ p, g });
        else bySig.set(key, { school: s, programs: [{ p, g }], day, review: !!p.review_only });
      }
    }
    out.push(...bySig.values());
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || +a.review - +b.review || a.school.short.localeCompare(b.school.short, "zh-Hant"));
}

/** 全流程表的欄位。「報到／意願登記」收考生要自己辦的事（enroll，以及有截止時間的備取手續）；「遞補公告」只收學校的公告（沒有截止時間的 waitlist） */
type Step = "register" | "admit_card" | "venue" | "exam" | "result" | "score" | "regrade" | "action" | "notice";
const STEPS: { key: Step; label: string; cls: EventType }[] = [
  { key: "register", label: "報名截止", cls: "register" },
  { key: "admit_card", label: "准考證列印", cls: "admit_card" },
  { key: "venue", label: "試場公告", cls: "venue" },
  { key: "exam", label: "考試", cls: "exam" },
  { key: "result", label: "放榜", cls: "result" },
  { key: "score", label: "成績單", cls: "score" },
  { key: "regrade", label: "複查截止", cls: "regrade" },
  { key: "action", label: "報到／意願登記（自己辦）", cls: "enroll" },
  { key: "notice", label: "遞補公告", cls: "waitlist" },
];

const endOf = (e: ScheduleEvent) => e.end ?? e.start ?? "";
const startOf = (e: ScheduleEvent) => e.start ?? e.end ?? "";
/** 開放之後一直到考前都還能用的事件（准考證、試場公告）：只有開始日、沒有結束日時，開放後也不算「已過」 */
const OPEN_TYPES: EventType[] = ["admit_card", "venue"];
/** 已經過去了嗎？只有日期的事件要到當天結束才算過去 */
function isPast(e: ScheduleEvent, now: Date): boolean {
  if (OPEN_TYPES.includes(e.type) && !e.end) return false;
  const t = endOf(e);
  return !!t && untilOf(t) < now;
}
/** 已開放（准考證可以印、試場已公告） */
const isOpenNow = (e: ScheduleEvent, now: Date) => OPEN_TYPES.includes(e.type) && !!e.start && toDate(e.start) <= now && !isPast(e, now);

function Cell({ evs, now, type }: { evs: ScheduleEvent[]; now: Date; type: EventType }) {
  if (evs.length === 0) return <span className="hint">—</span>;
  return (
    <>
      {evs.map((e, i) => {
        const past = isPast(e, now);
        // 報名只看截止；其他事件顯示起訖
        const s = type === "register" ? undefined : e.start;
        const en = type === "register" ? endOf(e) : e.end;
        const same = s && en && s.slice(0, 10) === en.slice(0, 10);
        return (
          <div key={i} className={past ? "ov-past" : ""} title={e.label + (e.note ? `\n${e.note}` : "")}>
            {s && <span className="ov-d">{fmtDayW(s)}{s.length > 10 && <small> {fmtTime(s)}</small>}{same && en!.length > 10 && <small>–{fmtTime(en!)}</small>}</span>}
            {en && !same && <span className="ov-d">{s ? "– " : ""}{fmtDayW(en)}{en.length > 10 && <small> {fmtTime(en)}</small>}</span>}
            {!s && !en && "—"}
            {isOpenNow(e, now) && <span className="ov-open">已開放</span>}
            {evs.length > 1 && <span className="hint ov-lbl">{e.short ?? e.label.replace(/（.*?）/g, "").slice(0, 14)}</span>}
          </div>
        );
      })}
    </>
  );
}

/** 報到截止 dl 時，r 放榜了沒：later＝截止後才放榜；same＝同一天放榜、時間對不上或沒寫；null＝來得及 */
function resultTiming(dl: string, r: string): "later" | "same" | null {
  const rd = r.slice(0, 10), dd = dl.slice(0, 10);
  if (rd > dd) return "later";
  if (rd < dd) return null;
  const rt = fmtTime(r), dt = fmtTime(dl);
  if (rt && dt) return rt >= dt ? "later" : null; // 都有時間：放榜不早於截止＝來不及
  if (rt && !dt) return null; // 截止只寫日期（當天結束），放榜有時間：來得及
  return "same";
}

export default function Overview({ data, now, sel, mine = [] }: { data: Data; now: Date; sel: Sel; mine?: string[] }) {
  const lines = linesOf(data, sel);
  const schools = [...new Map(lines.map((l) => [l.school.id, l])).values()];
  // 同一天考的學校
  const byDay = new Map<string, Line[]>();
  for (const l of lines) byDay.set(l.day, [...(byDay.get(l.day) ?? []), l]);

  // 每校的流程事件
  const evOf = (s: School, t: EventType) =>
    s.schedule.filter((e) => e.type === t).sort((a, b) => startOf(a).localeCompare(startOf(b)));
  // 考試欄用本所的考試日（例：台大筆試 1/30–1/31 兩天，資工只考 1/30）
  const examEvs = (s: School): ScheduleEvent[] => {
    const days = [...new Set(lines.filter((l) => l.school.id === s.id && !l.review && l.day !== "9999").map((l) => l.day))].sort();
    const base = evOf(s, "exam")[0];
    return days.length && base ? days.map((d) => ({ ...base, start: d, end: undefined })) : evOf(s, "exam");
  };
  const resultOf = (s: School) => evOf(s, "result")[0]?.start;

  // 報到截止時，還沒放榜的學校（要先決定去留）；同一天放榜但時間對不上的另外列
  const beforeResults = (s: School): { later: string[]; sameDay: string[] } => {
    const en = evOf(s, "enroll")[0] ?? evOf(s, "waitlist")[0];
    const later: string[] = [], sameDay: string[] = [];
    if (!en) return { later, sameDay };
    const dl = endOf(en);
    for (const o of schools) {
      if (o.school.id === s.id) continue;
      const r = resultOf(o.school);
      if (!r) continue;
      const t = resultTiming(dl, r);
      if (t === "later") later.push(o.school.short);
      else if (t === "same") sameDay.push(o.school.short);
    }
    return { later, sameDay };
  };
  // 「報到／意願登記」欄：enroll＋有截止時間的備取手續；「遞補公告」欄：沒有截止時間的 waitlist
  const stepEvs = (l: Line, k: Step): ScheduleEvent[] => {
    const s = l.school;
    if (k === "exam") return l.review ? evOf(s, "exam") : examEvs(s);
    if (k === "action") return [...evOf(s, "enroll"), ...evOf(s, "waitlist").filter((e) => e.end)].sort((a, b) => endOf(a).localeCompare(endOf(b)));
    if (k === "notice") return evOf(s, "waitlist").filter((e) => !e.end);
    return evOf(s, k);
  };
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  // 某一列在某學年度的官方報名人數：本所用 history 的 main 列；台大網媒所這類近親所用組別代碼對應（例：group "914"）
  const histOf = (l: Line, year: number): HistoryRecord | undefined => {
    const h = data.history.find((x) => x.school === l.school.id);
    if (!h) return undefined;
    // 先找官方（A）；沒有官方數字時才用新聞數字（B），畫面上會標明
    const okG = (g: string) => (r: HistoryRecord) => r.year === year && r.applicants != null && h.sources[r.src.split(" ")[0]]?.grade === g;
    const codes = l.programs.map(({ g }) => g.code).filter(Boolean) as string[];
    const pick = (ok: (r: HistoryRecord) => boolean) => l.programs[0].p.kind === "main"
      ? h.records.find((r) => r.main && ok(r))
      : h.records.find((r) => ok(r) && !!r.group && codes.some((c) => r.group === c || r.group!.startsWith(c)));
    return pick(okG("A")) ?? pick(okG("B"));
  };
  const isNews = (l: Line, r: HistoryRecord) => data.history.find((x) => x.school === l.school.id)?.sources[r.src.split(" ")[0]]?.grade !== "A";
  // 報名人數 ÷ 名額：只在範圍對得上時算（聯招合計就除以整個聯招的名額；全系各組合計的不算）
  const ratioOf = (l: Line, r: HistoryRecord, shared: boolean): { v: number; note: string } | null => {
    if (!r.applicants || isNews(l, r)) return null;
    const s = l.school, j = s.joint_admission?.name.replace(/（.*$/, "");
    if (j && r.program.startsWith(j)) {
      const gs = s.programs.filter((p) => p.name.startsWith(j)).flatMap((p) => p.groups);
      const q = gs.reduce((n, g) => n + (g.quota.general ?? 0), 0);
      return q && gs.every((g) => g.quota.general != null) ? { v: r.applicants / q, note: `聯招 ${gs.length} 個志願合計 ${q} 名` } : null;
    }
    const q = l.programs.reduce((n, { g }) => n + (g.quota.general ?? 0), 0);
    return !shared && q ? { v: r.applicants / q, note: `名額 ${q} 名` } : null;
  };
  const histLabel = (r: HistoryRecord, shared: boolean) =>
    `${r.year} 年${r.program && !/^資訊(工程|科學)學系$/.test(r.program) && !r.program.includes("近親所") ? `（${r.program}）` : ""}${shared ? "・全系各組合計" : ""}`;

  const anyEnglish = (l: Line) => l.programs.some(({ g }) => g.papers.some((x) => x.covers.includes("EN")));

  if (lines.length === 0) return <section className="card"><p className="empty">目前篩選的學校沒有資工所本所的資料。</p></section>;

  return (
    <>
      <section className="card">
        <h3 className="ov-h">① 考試日與節次（依考試日排序）</h3>
        <p className="lead">只收各校資工所本所，加上台大網媒所。同一天考試的學校排在同一個日期下，只能擇一應考。</p>
        <div className="table-wrap">
          <table className="ov ov1 freeze">
            <thead>
              <tr><th>學校／系所組</th><th>考區</th><th>節次與科目（依時間）</th></tr>
            </thead>
            <tbody>
              {[...byDay.entries()].map(([day, ls]) => {
                const names = [...new Set(ls.map((l) => l.school.short))];
                return (
                  <Fragment key={day}>
                    <tr className="ov-day">
                      <td colSpan={3}>
                        <b>{day === "9999" ? "日期未定" : fmtDayW(day)}</b>
                        {names.length > 1 && <span className="badge warn">同日 {names.length} 校：{names.join("、")}</span>}
                        {ls.every((l) => l.review) && <span className="badge">不考筆試（口試／面試）</span>}
                      </td>
                    </tr>
                    {ls.map((l) => {
                      const g0 = l.programs[0].g;
                      const papers = [...g0.papers].sort((a, b) => (timeOf(a.period)?.[1] ?? "99").padStart(5, "0").localeCompare((timeOf(b.period)?.[1] ?? "99").padStart(5, "0")));
                      return (
                        <tr key={l.programs.map((x) => x.g.id).join("+")}>
                          <td className="who">
                            <div className="school">{l.school.short}{l.programs[0].p.kind === "near_kin" && <span className="badge nk">網媒所</span>}{l.review && <span className="badge warn">不考筆試</span>}</div>
                            {l.programs.map(({ p, g }) => <div key={g.id} className="grp">{short(p, g)}{g.code && <span className="code"> #{g.code}</span>}<span className="hint"> · {g.quota.general ?? "—"} 名</span></div>)}
                          </td>
                          <td className="nowrap">{l.school.venue?.city ?? "—"}{l.school.venue?.choose && <div className="hint">報名時選</div>}</td>
                          <td>
                            {l.review ? (
                              <span className="hint">{l.programs[0].p.review_method}{g0.second_stage && !/^無/.test(g0.second_stage) ? `；${g0.second_stage}` : ""}</span>
                            ) : (
                              <ol className="ov-slots">
                                {papers.map((x) => {
                                  const t = timeOf(x.period);
                                  return (
                                    <li key={x.name}>
                                      <span className="ov-time">{t ? `${t[1]}–${t[2]}` : "時間未定"}{slotOf(x.period) && <small> {slotOf(x.period)}</small>}</span>
                                      <span className="ov-subj">{x.name}{x.covers.length > 0 && <small className="hint"> {x.covers.join("·")}</small>}</span>
                                      {weightLabel(x) && weightLabel(x) !== "—" ? <span className="ov-w">{weightLabel(x)}</span> : <span />}
                                    </li>
                                  );
                                })}
                              </ol>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <Decisions data={data} now={now} mine={mine} />

      <section className="card">
        <h3 className="ov-h">② 全流程：准考證 → 考試 → 放榜 → 報到</h3>
        <p className="lead">依考試日排序。灰字是已經過去的日子；准考證、試場公告開放後到考前都能查，標「已開放」。<b>點學校名稱</b>可展開每個日期的完整說明。報到欄的「⚠ 截止時未放榜」：這所學校的報到（或意願登記）截止時，那些學校還沒放榜，要先決定去留。</p>
        <div className="table-wrap">
          <table className="ov ov-flow freeze">
            <thead>
              <tr><th>學校</th>{STEPS.map((s) => <th key={s.key}>{s.label}</th>)}</tr>
            </thead>
            <tbody>
              {schools.map((l) => {
                const s = l.school;
                const pending = beforeResults(s);
                const isOpen = open.has(s.id);
                return (
                  <Fragment key={s.id}>
                    <tr className={isOpen ? "ov-open-row" : ""}>
                      <td className="who">
                        <button type="button" className="ov-toggle" aria-expanded={isOpen} aria-controls={`ovd-${s.id}`} onClick={() => toggle(s.id)}>
                          <span className="school">{s.short}</span><span className="ov-caret" aria-hidden="true">{isOpen ? "▴" : "▾"}</span>
                        </button>
                        {l.review && <span className="badge warn">不考筆試</span>}
                      </td>
                      {STEPS.map((st) => (
                        <td key={st.key} className={`ov-${st.cls}`}>
                          <Cell evs={stepEvs(l, st.key)} now={now} type={st.cls} />
                          {st.key === "action" && pending.later.length > 0 && <div className="ov-warn" title="報到（或意願登記）截止時，這些學校還沒放榜">⚠ 截止時未放榜：{pending.later.join("、")}</div>}
                          {st.key === "action" && pending.sameDay.length > 0 && <div className="ov-warn" title="這些學校在報到（或意願登記）截止當天放榜，簡章沒寫放榜時間，可能來不及">⚠ 同日放榜，時間未定：{pending.sameDay.join("、")}</div>}
                        </td>
                      ))}
                    </tr>
                    {isOpen && (
                      <tr className="ov-detail" id={`ovd-${s.id}`}>
                        <td colSpan={STEPS.length + 1}>
                          <ul>
                            {[...s.schedule].filter((e) => e.type !== "payment" && e.type !== "upload").sort((a, b) => startOf(a).localeCompare(startOf(b))).map((e, i) => (
                              <li key={i} className={isPast(e, now) ? "ov-past" : ""}>
                                <span className="ov-dt">{fmtWhen(e)}</span>
                                <span><b style={{ color: TYPE_META[e.type].color }}>{TYPE_META[e.type].label}</b> {e.label}{e.note && <span className="hint">（{e.note}）</span>}<span className="hint"> · 簡章 {srcLabel(e.src)}</span></span>
                              </li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h3 className="ov-h">③ 其他比較</h3>
        <p className="lead">報名人數是各校官方公布的考試入學報名數（不含甄試）；官方沒公布、只有新聞報導的會標「新聞數字」；116 學年度的數字各校陸續公布，還沒公布的標「尚未公布」。部分學校是整個聯招或全系的合計（括號內註明範圍），只能粗略看競爭程度。</p>
        <div className="table-wrap">
          <table className="ov ov3 freeze">
            <thead>
              <tr><th>學校／系所組</th><th className="num">116 名額</th><th className="num">116 報名人數</th><th className="num">115 報名人數</th><th className="num">報名費</th><th>考英文</th><th>筆試張數</th><th>同分參酌（第一順位）</th><th>成績單</th></tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const s = l.school;
                const h116 = histOf(l, 116), h115 = histOf(l, 115);
                const shared = lines.filter((x) => x.school.id === s.id && x.programs[0].p.kind === "main").length > 1;
                const quota = l.programs.reduce((n, { g }) => n + (g.quota.general ?? 0), 0);
                const score = evOf(s, "score")[0];
                const g0 = l.programs[0].g;
                return (
                  <tr key={l.programs.map((x) => x.g.id).join("+")}>
                    <td className="who"><div className="school">{s.short}</div>{l.programs.map(({ p, g }) => <div key={g.id} className="grp">{short(p, g)}</div>)}</td>
                    <td className="num"><b>{quota || "—"}</b></td>
                    <td className="num">{h116 ? <><b>{h116.applicants!.toLocaleString()}</b><div className="hint">{histLabel(h116, shared)}{isNews(l, h116) && "・新聞數字，非官方統計"}</div>{(() => { const rt = ratioOf(l, h116, shared); return rt && <div className="ov-ratio" title={`報名人數 ÷ ${rt.note}`}>約 {rt.v.toFixed(1)} 人搶 1 名<span className="hint">（{rt.note}）</span></div>; })()}</> : <span className="hint">尚未公布</span>}</td>
                    <td className="num">{h115 ? <><b>{h115.applicants!.toLocaleString()}</b><div className="hint">{histLabel(h115, shared)}{isNews(l, h115) && "・新聞數字，非官方統計"}</div></> : <span className="hint">未公布</span>}</td>
                    <td className="num">{s.fee ? `$${s.fee.amount.toLocaleString()}` : "—"}</td>
                    <td>{l.review ? "—" : anyEnglish(l) ? <b>有</b> : "不考"}</td>
                    <td>{l.review ? <span className="hint">不考筆試</span> : `${g0.papers.length} 張`}</td>
                    <td>{g0.tie_break?.[0] ?? "—"}</td>
                    <td className="hint">{score ? score.label.replace(/（.*?）/g, "") : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

/**
 * 我的志願的放榜與報到時間線：依日期列出每校放榜、報到（意願登記）截止，
 * 截止時志願裡還有哪些學校沒放榜（要先決定去留）。只看已查證 116 簡章的學校，以各校全校日程為準。
 */
function Decisions({ data, now, mine }: { data: Data; now: Date; mine: string[] }) {
  const ss = data.schools.filter((s) => s.status === "verified" && mine.includes(s.id));
  if (ss.length < 2) {
    return (
      <section className="card dec">
        <h3 className="ov-h">我的放榜・報到時間線</h3>
        <p className="hint">在上方「我的志願」勾選兩所以上學校，這裡會依日期列出各校放榜與報到截止，並標出截止時還有哪些志願沒放榜、要先決定去留。</p>
      </section>
    );
  }
  const resultOf = (s: School) => s.schedule.filter((e) => e.type === "result").map((e) => e.start ?? e.end ?? "").sort()[0];
  type Item = { at: string; school: School; kind: "result" | "deadline"; text: string; later: string[]; same: string[] };
  const items: Item[] = [];
  for (const s of ss) {
    const r = resultOf(s);
    if (r) items.push({ at: r, school: s, kind: "result", text: "放榜", later: [], same: [] });
    const dls = [...s.schedule.filter((e) => e.type === "enroll" && e.end), ...s.schedule.filter((e) => e.type === "waitlist" && e.end)];
    for (const e of dls) {
      const later: string[] = [], same: string[] = [];
      for (const o of ss) {
        if (o.id === s.id) continue;
        const or = resultOf(o);
        const t = or ? resultTiming(e.end!, or) : null;
        if (t === "later") later.push(o.short); else if (t === "same") same.push(o.short);
      }
      items.push({ at: e.end!, school: s, kind: "deadline", text: e.short ?? e.label.replace(/（.*?）/g, ""), later, same });
    }
  }
  items.sort((a, b) => a.at.localeCompare(b.at) || (a.kind === "result" ? -1 : 1));
  return (
    <section className="card dec">
      <h3 className="ov-h">我的放榜・報到時間線</h3>
      <p className="lead">依「我的志願」排出放榜與報到（意願登記）截止的先後。標 ⚠ 的截止日，表示到那天還有志願沒放榜，要先決定這一校報不報到；各校放棄、遞補規定請看「放榜・遞補」分頁與簡章。</p>
      <ol className="dec-list">
        {items.map((it, i) => (
          <li key={i} className={`${it.kind} ${untilOf(it.at) < now ? "ov-past" : ""}`}>
            <span className="dec-at">{fmtDayW(it.at)}{fmtTime(it.at) && fmtTime(it.at) !== "00:00" && <small> {fmtTime(it.at)}</small>}</span>
            <span>
              <b>{it.school.short}</b> {it.kind === "result" ? <span className="dec-r">放榜</span> : <span className="dec-d">{it.text}</span>}
              {it.later.length > 0 && <div className="ov-warn">⚠ 這時還沒放榜：{it.later.join("、")}</div>}
              {it.same.length > 0 && <div className="ov-warn">⚠ 同日放榜，時間未定：{it.same.join("、")}</div>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
