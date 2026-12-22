import type { Data, ScheduleEvent } from "./types";
import { daysUntil, fmtDayW, fmtTime, toDate, untilOf, type Sel } from "./lib";

/**
 * 首頁「准考證・試場」：報名結束到考完之間，列出各校准考證開放列印與試場公告的日子。
 * 只列還沒考完的學校；准考證、試場公告開放後到考前都能查，標「已開放」「已公告」。
 */
export default function ExamPrep({ data, now, sel }: { data: Data; now: Date; sel: Sel }) {
  const rows = data.schools
    .filter((s) => s.status === "verified" && sel(s.id))
    .flatMap((s) => {
      const exam = s.schedule.find((e) => e.type === "exam");
      const examEnd = exam && (exam.end ?? exam.start);
      if (!examEnd || untilOf(examEnd) < now) return [];
      const card = s.schedule.find((e) => e.type === "admit_card");
      const venue = s.schedule.find((e) => e.type === "venue");
      if (!card && !venue) return [];
      return [{ s, card, venue, exam: exam!, key: card?.start ?? card?.end ?? venue?.start ?? venue?.end ?? "9" }];
    })
    .sort((a, b) => a.key.localeCompare(b.key));
  // 還有學校在報名中、而且沒有任何准考證已開放或快開放（14 天內）時先不顯示，避免報名期首頁太擠
  const soon = rows.some((r) => r.card?.start && daysUntil(toDate(r.card.start), now) <= 14);
  if (!rows.length || !soon) return null;

  const when = (e: ScheduleEvent | undefined, done: string) => {
    if (!e) return <span className="hint">簡章未寫日期</span>;
    const at = e.start ?? e.end!;
    const time = fmtTime(at) && fmtTime(at) !== "00:00" ? ` ${fmtTime(at)}` : "";
    if (e.start && toDate(e.start) <= now) return <b className="ep-open">{done}</b>;
    if (!e.start && e.end) return <span>{fmtDayW(e.end)} 前{e.estimate && <small className="hint">（推估）</small>}</span>;
    const d = daysUntil(toDate(at), now);
    return <span>{fmtDayW(at)}{time}{d > 0 && <small className="hint"> 還有 {d} 天</small>}{e.estimate && <small className="hint">（推估）</small>}</span>;
  };

  return (
    <section className="exam-prep" aria-label="准考證與試場">
      <b>准考證・試場</b> <span className="on-note">准考證多半不寄紙本，要自己上網列印</span>
      <ul>
        {rows.map(({ s, card, venue, exam }) => (
          <li key={s.id}>
            <span className="ep-school">{s.short}</span>
            <span>准考證 {when(card, "已開放列印")}</span>
            <span>試場 {venue ? when(venue, "已公告") : <span className="hint">見准考證／簡章</span>}</span>
            <span className="hint">考試 {fmtDayW(exam.start!)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
