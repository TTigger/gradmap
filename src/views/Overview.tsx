import { Fragment } from "react";
import type { Data, EventType, Group, Program, School, ScheduleEvent } from "../types";
import { fmtDayW, fmtTime, toDate, weightLabel, type Sel } from "../lib";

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

const STEPS: { type: EventType; label: string; pick?: (e: ScheduleEvent) => boolean }[] = [
  { type: "register", label: "報名截止" },
  { type: "admit_card", label: "准考證列印" },
  { type: "venue", label: "試場公告" },
  { type: "exam", label: "考試" },
  { type: "result", label: "放榜" },
  { type: "score", label: "成績單" },
  { type: "regrade", label: "複查截止" },
  { type: "enroll", label: "報到／意願登記" },
  { type: "waitlist", label: "遞補公告" },
];

const endOf = (e: ScheduleEvent) => e.end ?? e.start ?? "";
const startOf = (e: ScheduleEvent) => e.start ?? e.end ?? "";

function Cell({ evs, now, type }: { evs: ScheduleEvent[]; now: Date; type: EventType }) {
  if (evs.length === 0) return <span className="hint">—</span>;
  return (
    <>
      {evs.map((e, i) => {
        const past = toDate(endOf(e)) < now;
        // 報名只看截止；其他事件顯示起訖
        const s = type === "register" ? undefined : e.start;
        const en = type === "register" ? endOf(e) : e.end;
        const same = s && en && s.slice(0, 10) === en.slice(0, 10);
        return (
          <div key={i} className={past ? "ov-past" : ""} title={e.label + (e.note ? `\n${e.note}` : "")}>
            {s && <span className="ov-d">{fmtDayW(s)}{s.length > 10 && <small> {fmtTime(s)}</small>}{same && en!.length > 10 && <small>–{fmtTime(en!)}</small>}</span>}
            {en && !same && <span className="ov-d">{s ? "– " : ""}{fmtDayW(en)}{en.length > 10 && <small> {fmtTime(en)}</small>}</span>}
            {!s && !en && "—"}
            {evs.length > 1 && <span className="hint ov-lbl">{e.short ?? e.label.replace(/（.*?）/g, "").slice(0, 14)}</span>}
          </div>
        );
      })}
    </>
  );
}

export default function Overview({ data, now, sel }: { data: Data; now: Date; sel: Sel }) {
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

  // 報到截止時，還沒放榜的學校（要先決定去留）
  const beforeResults = (s: School) => {
    const en = evOf(s, "enroll")[0] ?? evOf(s, "waitlist")[0];
    if (!en) return [];
    const dl = endOf(en).slice(0, 10);
    return schools
      .filter((o) => o.school.id !== s.id)
      .filter((o) => { const r = resultOf(o.school); return r && r.slice(0, 10) > dl; })
      .map((o) => o.school.short);
  };

  const hist = (sid: string) => {
    const h = data.history.find((x) => x.school === sid);
    const m = h?.records.filter((r) => r.main && r.applicants).sort((a, b) => b.year - a.year)[0];
    return m;
  };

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

      <section className="card">
        <h3 className="ov-h">② 全流程：准考證 → 考試 → 放榜 → 報到</h3>
        <p className="lead">依考試日排序。灰字是已經過去的日子；滑鼠停在日期上可看完整說明。報到欄的「⚠ 截止時未放榜」：這所學校的報到（或意願登記）截止時，那些學校還沒放榜，要先決定去留。</p>
        <div className="table-wrap">
          <table className="ov ov-flow freeze">
            <thead>
              <tr><th>學校</th>{STEPS.map((s) => <th key={s.type}>{s.label}</th>)}</tr>
            </thead>
            <tbody>
              {schools.map((l) => {
                const s = l.school;
                const pending = beforeResults(s);
                return (
                  <tr key={s.id}>
                    <td className="who"><div className="school">{s.short}{l.review && <span className="badge warn">不考筆試</span>}</div></td>
                    {STEPS.map((st) => (
                      <td key={st.type} className={`ov-${st.type}`}>
                        <Cell evs={st.type === "exam" && !l.review ? examEvs(s) : evOf(s, st.type)} now={now} type={st.type} />
                        {st.type === "enroll" && pending.length > 0 && <div className="ov-warn" title="報到（或意願登記）截止時，這些學校還沒放榜">⚠ 截止時未放榜：{pending.join("、")}</div>}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h3 className="ov-h">③ 其他比較</h3>
        <p className="lead">「去年報名人數」是官方公布的考試入學報名數，部分學校是整個聯招的合計（括號內註明範圍），只能粗略看競爭程度。</p>
        <div className="table-wrap">
          <table className="ov ov3 freeze">
            <thead>
              <tr><th>學校／系所組</th><th className="num">116 名額</th><th className="num">去年報名人數</th><th className="num">報名費</th><th>考英文</th><th>筆試張數</th><th>同分參酌（第一順位）</th><th>成績單</th></tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const s = l.school;
                const h = l.programs[0].p.kind === "main" ? hist(s.id) : undefined;
                const shared = lines.filter((x) => x.school.id === s.id && x.programs[0].p.kind === "main").length > 1;
                const quota = l.programs.reduce((n, { g }) => n + (g.quota.general ?? 0), 0);
                const score = evOf(s, "score")[0];
                const g0 = l.programs[0].g;
                return (
                  <tr key={l.programs.map((x) => x.g.id).join("+")}>
                    <td className="who"><div className="school">{s.short}</div>{l.programs.map(({ p, g }) => <div key={g.id} className="grp">{short(p, g)}</div>)}</td>
                    <td className="num"><b>{quota || "—"}</b></td>
                    <td className="num">{h ? <><b>{h.applicants!.toLocaleString()}</b><div className="hint">{h.year} 年{h.program && !/^資訊(工程|科學)學系$/.test(h.program) ? `（${h.program}）` : ""}{shared ? "・全系各組合計" : ""}</div></> : <span className="hint">未公布</span>}</td>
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
