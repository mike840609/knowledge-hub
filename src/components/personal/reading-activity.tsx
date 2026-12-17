"use client";
import { useState, type KeyboardEvent } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import type { ReadingActivity } from "@/modules/personal/domain/reading-activity";
import { readingDate } from "@/modules/personal/domain/reading-activity";
import styles from "./profile.module.css";

export function DailyPlot({ daily, metric, firstTracked }: {
  daily: ReadingActivity["daily"];
  metric: "added" | "viewed";
  firstTracked?: string | null;
}) {
  const help = `daily-${metric}-help`;
  const [focusedDay, setFocusedDay] = useState(0);
  const activeIndex = Math.min(focusedDay, Math.max(0, daily.length - 1));
  function navigate(event: KeyboardEvent<HTMLDivElement>, index: number) {
    const next = event.key === "ArrowRight" ? Math.min(daily.length - 1, index + 1) : event.key === "ArrowLeft" ? Math.max(0, index - 1) : event.key === "Home" ? 0 : event.key === "End" ? daily.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    setFocusedDay(next);
    event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[data-plot-day]')[next]?.focus();
  }
  const max = Math.max(1, ...daily.map(day => day.articles));
  const format = (date: string) => new Intl.DateTimeFormat("en-US", {month:"short",day:"numeric",timeZone:"UTC"}).format(new Date(`${date}T00:00:00Z`));
  return <>
    <p className="sr-only" id={help}>Use left and right arrow keys to explore daily counts.</p>
    <div className={styles.readingPlot}>
    <div className={styles.readingScale} aria-hidden="true"><span>{max}</span><span>0</span></div>
    <div className={styles.readingChart} aria-label={`Daily documents ${metric}, scale 0 to ${max} documents`} aria-describedby={help} role="group">
      {daily.map((day, index) => {
        const tracked = firstTracked === undefined || (firstTracked !== null && day.date >= firstTracked);
        const label = `${format(day.date)}: ${tracked ? `${day.articles} ${day.articles === 1 ? "document" : "documents"} ${metric}` : "Not tracked"}`;
        return <Tooltip key={day.date} label={label} side="top"><div data-plot-day data-reading-day={metric === "viewed" ? true : undefined} tabIndex={index === activeIndex ? 0 : -1} onFocus={() => setFocusedDay(index)} onKeyDown={event => navigate(event,index)} role="img" aria-label={label} className={`${styles.readingColumn} kh-focus-ring`}>
          <span aria-hidden="true" className={tracked ? styles.readingBar : styles.readingUntracked} style={{height:tracked && day.articles > 0 ? `${Math.max(3,day.articles / max * 100)}%` : "2px"}} />
        </div></Tooltip>;
      })}
    </div>
    <div className={styles.readingAxis} aria-hidden="true"><span>{daily[0] ? format(daily[0].date) : ""}</span><span>{daily.at(-1) ? format(daily.at(-1)!.date) : ""}</span></div>
    </div>
  </>;
}

export function ReadingActivityView({ activity, cumulative, total, days }: { activity: ReadingActivity; cumulative: number; total: number; days: number }) {
  const firstTracked = activity.trackedSince ? readingDate(new Date(activity.trackedSince)) : null;
  const hasUntrackedDays = activity.daily.some(day => firstTracked === null || day.date < firstTracked);
  return <section className={styles.activity} aria-labelledby="reading-activity">
    <div className={styles.sectionhead}><h2 className={styles.sectiontitle} id="reading-activity">Reading activity</h2><span className={styles.readingPeriod}>{days} days, including today</span></div>
    <dl className={styles.readingMetrics}>
      <div><dt>Documents viewed</dt><dd data-period-articles={activity.articles}>{activity.articles}<span> distinct documents</span></dd></div>
      <div><dt>Active days</dt><dd>{activity.activeDays}<span> of {days} days</span></dd></div>
      <div className={styles.readingTotal} data-browsed-count={cumulative}><dt>Viewed in your current library</dt><dd>{cumulative}<span> of {total} documents, all time</span></dd></div>
    </dl>
    <DailyPlot daily={activity.daily} metric="viewed" firstTracked={firstTracked} />
    <p className={styles.small}>{activity.articles === 0 ? "No document views recorded in this period. " : "Daily documents viewed. "}Taipei time (UTC+8).</p>
    {hasUntrackedDays ? <p className={styles.small}>{firstTracked ? `Tracking started ${firstTracked}; earlier dates are not tracked.` : "Daily tracking has not started yet."}</p> : null}
  </section>;
}
