import Link from "next/link";
import { PROFILE_SOURCES, type PersonalProfile } from "@/modules/personal/domain/personal-profile";
import { sourceLabels as labels, sourceShares } from "./profile-series";
import { DailyPlot } from "./reading-activity";
import styles from "./profile.module.css";

const percent = (value: number, total: number) => total ? `${Math.round(100 * value / total)}%` : "—";
type Props = { profile: PersonalProfile; articles: (filter: string) => string };

export function SourceBreakdown({ profile: { counts }, articles }: Props) {
  const shares = sourceShares(counts);
  const viewed = {
    notes: counts.browsed - counts.agentBrowsed - counts.syncedBrowsed,
    agent: counts.agentBrowsed,
    synced: counts.syncedBrowsed,
  };
  return <div className={styles.pair}>
    <section aria-labelledby="knowledge-composition">
      <h2 className={styles.sectiontitle} id="knowledge-composition">Knowledge sources</h2>
      <p className={styles.caption}>{counts.articles.toLocaleString("en-US")} active documents in My Space.</p>
      <div className={styles.composition} aria-hidden="true">
        {PROFILE_SOURCES.filter(key => counts[key] > 0).map(key =>
          <span key={key} className={styles[key]} style={{flex: counts[key]}} />)}
      </div>
      <div className={styles.legend}>
        {PROFILE_SOURCES.map(key => <Link key={key} className={`${styles.sourceRow} kh-focus-ring`} href={articles(key)}>
          <span><i className={`${styles.dot} ${styles[key]}`} />{labels[key]}</span>
          <strong>{counts[key].toLocaleString("en-US")}</strong><span>{shares[key]}</span>
        </Link>)}
      </div>
      <Link className={`${styles.archive} kh-focus-ring rounded-md`} href={articles("unread")}><span>Unread updates</span><strong>{counts.unread}</strong></Link>
      <Link className={`${styles.archive} ${styles.archiveNext} kh-focus-ring rounded-md`} href={articles("archived")}><span>Archived documents</span><strong>{counts.archived}</strong></Link>
    </section>
    <section aria-labelledby="coverage">
      <h2 className={styles.sectiontitle} id="coverage">Reading coverage</h2>
      <p className={styles.caption}>Active documents opened at least once, all time.</p>
      {PROFILE_SOURCES.map(key => <div key={key} className={styles.coverageRow}>
        <div className={styles.sourceRow}>
          <span>{labels[key]}</span>
          <span>{viewed[key]} of {counts[key]}</span><strong>{percent(viewed[key], counts[key])}</strong>
        </div>
        <div className={styles.track} aria-hidden="true">
          <div className={styles[key]} style={{width: counts[key] ? `${100 * viewed[key] / counts[key]}%` : 0}} />
        </div>
      </div>)}
    </section>
  </div>;
}

const columns = [
  { key: "added", filter: "added", title: "Added" },
  { key: "updated", filter: "updated", title: "Updated" },
  { key: "archived", filter: "recent-archived", title: "Archived" },
] as const;

export function RecentChanges({ profile, articles }: Props) {
  const { activity, changes, days } = profile;
  return <section className={styles.pair} aria-labelledby="recent-changes">
    <div>
      <h2 className={styles.sectiontitle} id="recent-changes">Recent changes</h2>
      <p className={styles.caption}>Distinct documents across all sources, {days} days.</p>
      <table className={styles.statsTable} aria-label="Changes by source">
        <thead><tr><th scope="col">Source</th>{columns.map(c => <th key={c.key} scope="col">{c.title}</th>)}</tr></thead>
        <tbody>{PROFILE_SOURCES.map(key => <tr key={key}>
          <th scope="row">{labels[key]}</th>
          {columns.map(c => <td key={c.key}>{activity.bySource[key][c.key]}</td>)}
        </tr>)}</tbody>
        <tfoot><tr><th scope="row">All sources</th>{columns.map(c => <td key={c.key}>
          <Link className="kh-focus-ring rounded-md" aria-label={`${c.title}: ${changes[c.key]} documents in the past ${days} days`}
            href={articles(c.filter)}>{changes[c.key]}</Link>
        </td>)}</tr></tfoot>
      </table>
      {profile.legacyChangesUnavailable && <p role="status" className={styles.legacy}>Older syncs in this period have no document-level history. These counts include recorded changes only.</p>}
    </div>
    <div>
      <h3 className={styles.sectiontitle}>Daily additions</h3>
      <div className={styles.chartLegend}>
        {PROFILE_SOURCES.map(key => <span key={key}><i className={`${styles.dot} ${styles[key]}`} />{labels[key]}</span>)}
      </div>
      <DailyPlot daily={activity.dailyAdded} metric="added" />
      <p className={styles.small}>{days} days, including today · Taipei time (UTC+8)</p>
    </div>
  </section>;
}

export function AgentInsights({ profile: { activity, counts, days }, articles }: Props) {
  const { agents, createdByAgents, updatedByAgents } = activity;
  const max = Math.max(1, ...agents.map(agent => agent.created + agent.updated));
  return <section aria-labelledby="agent-insights">
    <h2 className={styles.sectiontitle} id="agent-insights">Agent insights</h2>
    <p className={styles.caption}>Documents written by agents in the last {days} days.</p>
    {agents.length ? <table className={`${styles.statsTable} ${styles.agentTable}`} aria-label="Documents by agent">
      <thead><tr><th scope="col">Agent</th><th scope="col"><i className={`${styles.dot} ${styles.agent}`}/>Created</th>
        <th scope="col"><i className={`${styles.dot} ${styles.agent} ${styles.revised}`}/>Updated</th></tr></thead>
      <tbody>{agents.map(a => <tr key={a.name ?? ""}>
        <th scope="row">
          <span aria-hidden="true" className={styles.contribution}>
            <span className={styles.agent} style={{width: `${a.created / max * 100}%`}} />
            <span className={`${styles.agent} ${styles.revised}`} style={{width: `${a.updated / max * 100}%`}} />
          </span>
          {a.name ?? "Unspecified"}
        </th><td>{a.created}</td><td>{a.updated}</td>
      </tr>)}</tbody>
      <tfoot><tr><th scope="row">All agents</th><td>{createdByAgents}</td><td>{updatedByAgents}</td></tr></tfoot>
    </table> : <p className={styles.empty}>No agent writes recorded in this period.</p>}
    <Link className={`${styles.archive} kh-focus-ring rounded-md`} href={articles("agent-unviewed")}>
      <span>Unopened documents</span><strong>{counts.agent - counts.agentBrowsed}</strong>
    </Link>
  </section>;
}
