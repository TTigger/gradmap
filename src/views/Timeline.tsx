import { useOverflowX } from "../useOverflowX";
import { useLayoutEffect, useRef, useState } from "react";
import Icon from "../Icon";
import type { Data, School } from "../types";
import { TYPE_META, fmtWhen, toDate, fmtDay, fmtDayW, fmtMD, phaseOk, changesAt, changeTip, type Phase, type Sel, srcLabel, tw } from "../lib";

const DAY = 86400000;

export default function Timeline({ data, now, school, sel, phase }: { data: Data; now: Date; school: string; sel: Sel; phase: Phase }) {
  // 手機寬度時間軸要左右滑：今天已經離開開頭那一段（1 月後），開啟時自動捲到今天附近，左邊留一點前面的日期
  const tlRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const dayKey = now.toDateString();
  useLayoutEffect(() => {
    const el = tlRef.current, mark = el?.querySelector<HTMLElement>(".tl-head .tl-today");
    if (!el || !mark || el.scrollWidth <= el.clientWidth) { setScrolled(false); return; }
    const name = el.querySelector<HTMLElement>(".tl-head .tl-name")?.offsetWidth ?? 0;
    const x = mark.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft - name;
    const target = Math.round(x - (el.clientWidth - name) * 0.25);
    if (target > 0) { el.scrollLeft = target; setScrolled(true); } else setScrolled(false);
  }, [school, dayKey]);
  const canScroll = useOverflowX(tlRef);
  const allVerified = data.schools.filter((s) => s.status === "verified");
  const schools = allVerified.filter((s) => sel(s.id));
  if (!schools.length)
    return (
      <section className="card">
        <p className="empty">
          {school === "all" ? "選取的學校 116 簡章都還沒公告，時間軸只放已查證的日期。可以到「比較表」看參考年度的資料，或到「各校簡章」看預計公告時間。" : "這所學校的 116 簡章還沒查證，時間軸只放已查證的日期。可以到「比較表」看參考年度的資料。"}
        </p>
      </section>
    );
  const show = (t: string) => phaseOk(phase, t);

  // 範圍：最早的報名開始 → 最晚的報到，前後各留幾天
  const all = schools.flatMap((s) => s.schedule.flatMap((e) => [e.start, e.end].filter(Boolean) as string[]));
  const times = all.map((s) => +toDate(s));
  // 從最早那天所在月份的 1 號開始（台灣時間）
  const s0 = tw(new Date(Math.min(...times, +now) - 5 * DAY));
  const start = toDate(`${s0.y}-${String(s0.m).padStart(2, "0")}-01`);
  const endT = Math.max(...times.filter((t) => t < +start + 200 * DAY)) + 10 * DAY; // 7 月現場驗證這種遠期事件不撐開時間軸
  const span = endT - +start;
  const pos = (s: string) => ((+toDate(s) - +start) / span) * 100;

  const months: { label: string; left: number }[] = [];
  for (let y = s0.y, mo = s0.m; ; mo === 12 ? (y++, mo = 1) : mo++) {
    const m = toDate(`${y}-${String(mo).padStart(2, "0")}-01`);
    if (+m >= endT) break;
    months.push({ label: `${mo}月`, left: ((+m - +start) / span) * 100 });
  }
  const todayLeft = ((+now - +start) / span) * 100;

  // 考試日期衝突與連續考試
  const examDays = allVerified
    .map((s) => ({ s, day: s.schedule.find((e) => e.type === "exam")?.start?.slice(0, 10) }))
    .filter((x): x is { s: School; day: string } => !!x.day)
    .sort((a, b) => a.day.localeCompare(b.day));
  // 同一天＝只能選一間（一定顯示）；連續兩天＝提醒考區（多的時候收起來）
  const sameDay: string[] = [];
  const nextDay: string[] = [];
  for (let i = 0; i < examDays.length; i++) {
    for (let j = i + 1; j < examDays.length; j++) {
      if (school !== "all" ? examDays[i].s.id !== school && examDays[j].s.id !== school : !(sel(examDays[i].s.id) && sel(examDays[j].s.id))) continue;
      const diff = (+toDate(examDays[j].day) - +toDate(examDays[i].day)) / DAY;
      const a = examDays[i].s, b = examDays[j].s;
      if (diff === 0) sameDay.push(`${a.short}、${b.short} 同一天考試（${fmtDay(examDays[i].day)}），只能選一間`);
      else if (diff === 1) {
        const ca = a.venue?.city, cb = b.venue?.city;
        let tip = "";
        if (b.venue?.choose) tip = `；${b.short}報名時可選考區（${cb}），可以選離前一天考場近的`;
        else if (a.venue?.choose) tip = `；${a.short}報名時可選考區（${ca}）`;
        else if (ca && cb && ca !== cb) tip = `；兩地不同城市，建議前一晚就到${cb}`;
        nextDay.push(`${a.short}${ca ? `（${ca}）` : ""} ${fmtDay(examDays[i].day)} → ${b.short}${cb ? `（${cb}）` : ""} ${fmtDay(examDays[j].day)}${tip}`);
      }
    }
  }

  // 去年同一天考試（各校 115 簡章的資工筆試日期）；報名人數取「歷年數據」的主要系所，讓人看出撞期那年的變化
  const pastYear = data.pastExamDays.year;
  const shortOf = (id: string) => data.schools.find((s) => s.id === id)?.short ?? data.registry.find((r) => r.id === id)?.short ?? id;
  const pastDays = data.pastExamDays.schools.filter((x) => x.days.length);
  const pastClash: { day: string; ids: string[] }[] = [];
  for (const day of [...new Set(pastDays.flatMap((x) => x.days))].sort()) {
    const ids = pastDays.filter((x) => x.days.includes(day)).map((x) => x.school);
    if (ids.length < 2) continue;
    if (school !== "all" ? !ids.includes(school) : ids.filter((id) => sel(id)).length < 2) continue;
    pastClash.push({ day, ids: school !== "all" ? ids : ids.filter((id) => sel(id)) });
  }
  const applicants = (id: string) => {
    const recs = data.history.find((h) => h.school === id)?.records.filter((r) => r.main) ?? [];
    const cur = recs.find((r) => r.year === pastYear), prev = recs.find((r) => r.year === pastYear - 1);
    if (cur?.applicants == null) return null;
    return `${shortOf(id)} ${cur.group && !/^\d/.test(cur.group) ? cur.group : cur.program}：報名 ${cur.applicants.toLocaleString()} 人${prev?.applicants != null ? `（${pastYear - 1} 年 ${prev.applicants.toLocaleString()} 人）` : ""}`;
  };
  const pastNotes = data.pastExamDays.schools.filter((x) => (x.unverifiable || !x.days.length || x.days.length > 1) && (school === "all" ? sel(x.school) : x.school === school));

  const sorted = [...schools].sort((a, b) => {
    const ea = a.schedule.find((e) => e.type === "exam")?.start ?? "";
    const eb = b.schedule.find((e) => e.type === "exam")?.start ?? "";
    return ea.localeCompare(eb);
  });

  return (
    <section className="card">
      <div className="legend">
        <span><i className="sw bar" style={{ background: TYPE_META.register.color }} />報名期間</span>
        <span><i className="sw diamond" style={{ background: TYPE_META.exam.color }} />考試</span>
        <span><i className="sw dot" style={{ background: TYPE_META.result.color }} />放榜</span>
        <span><i className="sw bar" style={{ background: TYPE_META.enroll.color }} />報到／備取</span>
      </div>

      <p className="tl-swipe" aria-hidden="true">{scrolled ? "← 往左滑看前面的日期，往右滑看後面的日期 →" : "往右滑，看考試、放榜和報到 →"}</p>
      <div className="tl" ref={tlRef} role="table" aria-label="各校時間軸" tabIndex={canScroll ? 0 : undefined}
        onScroll={(e) => e.currentTarget.classList.toggle("is-scrolled", e.currentTarget.scrollLeft > 2)}>
        <div className="tl-head" role="row">
          <div className="tl-name" role="columnheader"><span className="sr-only">學校</span></div>
          <div className="tl-track" role="columnheader" aria-label="月份">
            {months.map((mo) => (
              <span key={mo.label + mo.left} className="tl-month" style={{ left: `${mo.left}%` }}>{mo.label}</span>
            ))}
            {/* 「今天」放在月份列，不會和第一列學校的日期標籤疊在一起 */}
            {todayLeft >= 0 && todayLeft <= 100 && (
              <>
                <span className="tl-today head" style={{ left: `${todayLeft}%` }} />
                <span className="tl-today-label" style={{ left: `${todayLeft}%` }}>今天 {fmtDayW(toLocalDay(now))}</span>
              </>
            )}
          </div>
        </div>
        {sorted.map((s) => (
          <div className="tl-row" role="row" key={s.id} data-focus={`tl-${s.id}`}>
            <div className="tl-name" role="rowheader">{s.short}</div>
            <div className="tl-track" role="cell">
              {months.map((mo) => <span key={mo.left} className="tl-grid" style={{ left: `${mo.left}%` }} />)}
              {todayLeft >= 0 && todayLeft <= 100 && <span className="tl-today" style={{ left: `${todayLeft}%` }} />}
              {s.schedule.map((e, i) => {
                if (!show(e.type)) return null;
                const meta = TYPE_META[e.type];
                const ch = changesAt(s, `schedule.${e.type}`, now);
                const tip = `${s.short}｜${e.label}\n${fmtWhen(e)}${e.note ? "\n" + e.note : ""}\n來源 ${srcLabel(e.src)}${ch.length ? "\n⚠️ " + changeTip(ch) : ""}`;
                const cc = ch.length ? " changed" : "";
                if (e.type === "register" && e.start && e.end) {
                  return (
                    <span key={i} className={"tl-bar" + cc} title={tip}
                      style={{ left: `${pos(e.start)}%`, width: `${Math.max(pos(e.end) - pos(e.start), 0.6)}%`, background: meta.color }}>
                      <em>{fmtDayW(e.start)}–{fmtDayW(e.end)}</em>
                    </span>
                  );
                }
                if ((e.type === "enroll" || e.type === "waitlist") && (e.start || e.end)) {
                  const a = e.start ?? e.end!, b = e.end ?? e.start!;
                  if (+toDate(a) > endT) return null;
                  return (
                    <span key={i} className={"tl-bar thin" + cc} title={tip}
                      style={{ left: `${pos(a)}%`, width: `${Math.max(pos(b) - pos(a), 0.6)}%`, background: meta.color }} />
                  );
                }
                if (e.type === "exam" && e.start) {
                  return (
                    <span key={i} className={"tl-mark diamond" + cc} title={tip} style={{ left: `${pos(e.start)}%`, background: meta.color }}>
                      <em>{fmtDayW(e.start)}</em>
                    </span>
                  );
                }
                if (e.type === "result" && e.start) {
                  return (
                    <span key={i} className={"tl-mark dot" + cc} title={tip} style={{ left: `${pos(e.start)}%`, background: meta.color }}>
                      <em>{fmtDayW(e.start)}</em>
                    </span>
                  );
                }
                return null;
              })}
            </div>
          </div>
        ))}
      </div>

      {sameDay.length + nextDay.length > 0 && (
        <div className="warn">
          {sameDay.length > 0 && (
            <ul>{sameDay.map((w) => <li key={w}><Icon name="warn" /> {w}</li>)}</ul>
          )}
          {nextDay.length > 0 && (
            <details open={nextDay.length <= 3}>
              <summary>連續兩天考試 {nextDay.length} 組（看考區建議）</summary>
              <ul>{nextDay.map((w) => <li key={w}>{w}</li>)}</ul>
            </details>
          )}
        </div>
      )}

      {pastClash.length + pastNotes.length > 0 && (
        <details className="past-clash">
          <summary>去年（{pastYear} 學年度）同一天考試：{pastClash.length ? `${pastClash.length} 組` : "沒有"}</summary>
          {pastClash.length > 0 && (
            <ul>
              {pastClash.map((c) => (
                <li key={c.day}>
                  <b>{fmtDay(c.day)}</b> {c.ids.map(shortOf).join("、")}
                  {c.ids.map(applicants).filter(Boolean).map((t) => <div key={t} className="hint">{t}</div>)}
                </li>
              ))}
            </ul>
          )}
          <p className="hint">
            只比對資工（主要系所）的筆試日期，日期來自各校 {pastYear} 學年度簡章。報名人數來自「歷年數據」的官方統計；人數增減也可能和名額、考科改變等有關，僅供參考。
          </p>
          {pastNotes.map((x) => <p key={x.school} className="hint">{shortOf(x.school)}：{x.note}。</p>)}
        </details>
      )}

      {examDays.filter((x) => sel(x.s.id)).length > 0 && (
        <div className="trip">
          <h3 className="sec-h">考試行程與考場</h3>
          <div className="table-wrap">
          <table className="trip-t freeze">
            <tbody>
              {examDays.filter((x) => sel(x.s.id)).map((x, i, arr) => {
                const gap = i ? (+toDate(x.day) - +toDate(arr[i - 1].day)) / DAY : null;
                // 和前一天考試的每一所學校比（前一天可能有好幾校同日考）
                const prevDay = arr.filter((y) => (+toDate(x.day) - +toDate(y.day)) / DAY === 1);
                const travel = prevDay.map((y) => travelHint(y.s, x.s)).filter(Boolean) as string[];
                const info = x.s.exam_day_info;
                const first = firstStart(x.s);
                const calc = [...new Set(x.s.programs.filter((p) => p.kind === "main" && !p.review_only).flatMap((p) => p.groups.map((g) => g.calculator).filter(Boolean) as string[]))];
                return (
                  <tr key={x.s.id}>
                    <td className="nowrap"><b>{fmtDayW(x.day)}</b>{gap != null && <div className="hint">{gap === 0 ? "和上一場同一天" : gap === 1 ? "上一場的隔天" : `距上一場 ${gap} 天`}</div>}</td>
                    <td className="nowrap"><b>{x.s.short}</b></td>
                    <td>
                      {x.s.venue ? <><b>{x.s.venue.city}</b>　{x.s.venue.place}<span className="hint"> · 簡章 {srcLabel(x.s.venue.src)}</span></> : <span className="hint">考場待公告</span>}
                      {travel.map((t) => <div key={t} className="trip-warn">⚠ {t}</div>)}
                      {(info || first || calc.length > 0) && (
                        <details className="trip-more">
                          <summary>考試當天須知</summary>
                          <ul>
                            {first && <li><b>最早開考</b>{first.time}<span className="hint">（{first.what}；各組節次不同，以自己報考組別與准考證為準）</span></li>}
                            {info && <li><b>要帶</b>{info.bring}<span className="hint"> · 簡章 {srcLabel(info.bring_src)}</span></li>}
                            {info?.late && <li><b>遲到</b>{info.late}<span className="hint"> · 簡章 {srcLabel(info.late_src ?? "")}</span></li>}
                            {calc.map((c) => <li key={c}><b>計算機</b>{c}</li>)}
                            {info?.extra && <li><b>另外</b>{info.extra}<span className="hint"> · 簡章 {srcLabel(info.extra_src ?? "")}</span></li>}
                          </ul>
                        </details>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          <p className="hint">只列 116 已查證的學校。確切試場多半在考前幾天公告、印在准考證上。</p>
        </div>
      )}

      <details className="detail-list">
        <summary>各校完整日程</summary>
        <div className="sched-grid">
          {sorted.map((s) => (
            <div key={s.id} className="sched">
              <h3>{s.name} <small className="verified"><a href={s.brochure.url} target="_blank" rel="noreferrer" title={s.brochure.title}>{s.status === "pending" ? `${s.reference_year} 簡章` : "簡章"}<Icon name="out" /></a>・查證 {fmtMD(s.brochure.verified)}</small></h3>
              <ul>
                {s.schedule.map((e, i) => show(e.type) && (
                  <li key={i} className={changesAt(s, `schedule.${e.type}`, now).length ? "changed" : ""} title={changeTip(changesAt(s, `schedule.${e.type}`, now)) || undefined}>
                    <span className="tag" style={{ borderColor: TYPE_META[e.type].color, color: TYPE_META[e.type].color }}>{TYPE_META[e.type].label}</span>
                    <span className="when">{fmtWhen(e)}</span>
                    <span className="what">{e.label}{e.note && <small> · {e.note}</small>}</span>
                    <a className="src" href={s.brochure.url} target="_blank" rel="noreferrer" title={s.brochure.title}>{srcLabel(e.src)}</a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}

function toLocalDay(d: Date): string {
  return new Date(d.getTime() + 8 * 3600000).toISOString().slice(0, 10);
}

/** 本所（考筆試的主要系所）最早一節的開考時間，從考科節次「08:10–09:50」取出 */
function firstStart(s: School): { time: string; what: string } | null {
  let best: { time: string; what: string } | null = null;
  for (const p of s.programs) {
    if (p.kind !== "main" || p.review_only) continue;
    for (const g of p.groups) for (const x of g.papers) {
      const m = x.period?.match(/(\d{1,2}):(\d{2})\s*[–-]/);
      if (!m) continue;
      const t = `${m[1].padStart(2, "0")}:${m[2]}`;
      if (!best || t < best.time) best = { time: t, what: x.name.replace(/（.*?）/g, "") };
    }
  }
  return best;
}

/** 連續兩天考、考區在不同城市時提醒移動；兩校有共同可選考區時提示可以選同一區 */
function travelHint(prev: School, cur: School): string | null {
  if (!prev.venue || !cur.venue) return null;
  const a = prev.venue.city.split("／"), b = cur.venue.city.split("／");
  const common = a.filter((c) => b.includes(c));
  if (common.length === 0) return `前一天${prev.short}在${prev.venue.city}考，這場在${cur.venue.city}，記得預留交通與住宿`;
  if ((prev.venue.choose || cur.venue.choose) && (a.length > 1 || b.length > 1)) return `前一天${prev.short}考區${prev.venue.city}、這場${cur.venue.city}；報名時選${common.join("或")}考區就不用跨城市移動（實際考區以自己的准考證為準）`;
  return null;
}
