import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CARD_FIELDS, gql, type OcCard } from '../lib/graphqlClient';
import { ErrorCard } from '../components/Badges';
import { FeedCard } from '../components/OcRecipeCard';

export function HomePage() {
  const [params, setParams] = useSearchParams();
  const tag = params.get('tag');
  const q = params.get('q');
  const [cards, setCards] = useState<OcCard[] | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    gql<{ tags: string[] }>(`{ tags }`).then((r) => setTags(r.tags), () => undefined);
  }, []);
  useEffect(() => {
    setCards(null);
    gql<{ feed: OcCard[] }>(`query($t:String,$q:String){ feed(tag:$t, search:$q, limit:150){ ${CARD_FIELDS} } }`, { t: tag, q })
      .then((r) => setCards(r.feed), (e: Error) => setErr(e.message));
  }, [tag, q]);

  const pick = (t: string | null) => {
    const next = new URLSearchParams(params);
    if (t) next.set('tag', t);
    else next.delete('tag');
    setParams(next);
  };
  const chip = (active: boolean) => `shrink-0 rounded-full border px-3.5 py-1.5 text-sm transition ${active ? 'border-violet bg-violet-soft font-semibold text-violet' : 'border-line bg-white text-slate-700 hover:border-violet'}`;

  return (
    <div>
      <div className="no-scrollbar -mx-1 mb-4 flex gap-2 overflow-x-auto px-1 pb-1">
        <button className={chip(!tag)} onClick={() => pick(null)}>For You</button>
        {tags.map((t) => <button key={t} className={chip(tag === t)} onClick={() => pick(t)}>{t}</button>)}
      </div>
      {q && <p className="mb-3 text-sm text-muted">Results for “{q}”{cards ? ` · ${cards.length}` : ''}</p>}
      {err && <ErrorCard title="Couldn't load the feed" message={err} />}
      {cards && cards.length === 0 && <p className="py-16 text-center text-muted">Nothing here yet.</p>}
      {!cards && !err && <p className="py-16 text-center text-muted">Loading…</p>}
      <div className="masonry">
        {cards?.map((c, i) => <FeedCard key={c.id} card={c} featured={!tag && !q && i === 0} />)}
      </div>
      <p className="mt-4 text-xs text-muted">Cards marked “example” are seeded sample data. Anything made by an account shows up here when it's shared.</p>
    </div>
  );
}
