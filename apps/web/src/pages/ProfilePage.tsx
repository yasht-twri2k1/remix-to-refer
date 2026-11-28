import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CARD_FIELDS, EVENT_FIELDS, gql, type FunnelEvent, type OcCard } from '../lib/graphqlClient';
import { useSession } from '../lib/session';
import { Avatar, ErrorCard, Pill, SyntheticTag } from '../components/Badges';
import { FeedCard } from '../components/OcRecipeCard';
import { ACCOUNT_FIELDS, ago, type AccountSummary } from './MetricsPage';

const EVENT_LABEL: Record<string, string> = {
  experiment_exposure: 'Saw a card', card_viewed: 'Viewed a card', remix_clicked: 'Clicked remix', signup_attributed: 'Signed up',
  first_gen_activated: 'Made their first image', remix_shared: 'Shared a remix', generation_failed: 'A generation failed',
};

/** Public profile + per-account metrics. */
export function ProfilePage() {
  const { handle = '' } = useParams();
  const s = useSession();
  const [d, setD] = useState<{ account: AccountSummary | null; cards: OcCard[]; events: FunnelEvent[] } | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setD(undefined);
    gql<{ account: { account: AccountSummary | null; cards: OcCard[]; events: FunnelEvent[] } | null }>(
      `query($h:String!){ account(handle:$h){ account{ ${ACCOUNT_FIELDS} } cards{ ${CARD_FIELDS} } events{ ${EVENT_FIELDS} } } }`, { h: handle },
    ).then((r) => setD(r.account), (e: Error) => setErr(e.message));
  }, [handle]);

  if (err) return <ErrorCard title="Couldn't load profile" message={err} />;
  if (d === undefined) return <p className="text-muted">Loading…</p>;
  if (!d?.account) return <ErrorCard title="No such account" message={`Nobody called "${handle}" yet.`} />;
  const a = d.account;
  const isMe = s.user?.username.toLowerCase() === a.handle.toLowerCase();
  const stats: Array<[string, string | number]> = [
    ['Images made', a.images], ['Remixes shared', a.shares], ['Sign-ups brought in', a.referredSignups],
    ['Credits left', a.creditBalance.toLocaleString()], ['Image spend', `$${a.spendUsd.toFixed(3)}`], ['Failed generations', a.failedGenerations],
  ];
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center gap-4 rounded-3xl border border-line bg-white p-6 shadow-sm">
        <Avatar name={a.handle} size={64} />
        <div className="flex-1">
          <h1 className="flex items-center gap-2 text-2xl font-extrabold">{a.handle} {isMe && <Pill tone="violet">you</Pill>} {a.isSynthetic && <SyntheticTag />}</h1>
          <p className="text-sm text-muted">
            Joined {new Date(a.signedUpAt).toLocaleDateString()} · active {ago(a.lastActiveAt)}
            {a.referredByCode && <> · invited via <code className="text-violet">{a.referredByCode}</code></>}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6" data-testid="account-stats">
        {stats.map(([label, v]) => (
          <div key={label} className="rounded-2xl border border-line bg-white p-3 shadow-sm">
            <div className="text-[11px] text-muted">{label}</div>
            <div className="text-xl font-extrabold tabular-nums">{v}</div>
          </div>
        ))}
      </div>
      <section>
        <h2 className="mb-3 font-bold">Shared remixes</h2>
        {d.cards.length ? <div className="masonry">{d.cards.map((c) => <FeedCard key={c.id} card={c} />)}</div> : <p className="text-sm text-muted">Nothing shared yet.</p>}
      </section>
      <section>
        <h2 className="mb-3 font-bold">Recent activity</h2>
        <ul className="divide-y divide-line rounded-2xl border border-line bg-white text-sm shadow-sm">
          {d.events.map((e) => (
            <li key={e.id} className="flex justify-between px-4 py-2"><span>{EVENT_LABEL[e.eventName] ?? e.eventName}</span><span className="text-muted">{ago(e.createdAt)}</span></li>
          ))}
          {!d.events.length && <li className="px-4 py-3 text-muted">No activity yet.</li>}
        </ul>
      </section>
    </div>
  );
}
