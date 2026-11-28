import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CARD_FIELDS, gql, type OcCard } from '../lib/graphqlClient';
import { ErrorCard, SyntheticTag } from '../components/Badges';

export function HomePage() {
  const [cards, setCards] = useState<OcCard[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    gql<{ allOcCards: OcCard[] }>(`{ allOcCards { ${CARD_FIELDS} } }`).then((r) => setCards(r.allOcCards), (e: Error) => setErr(e.message));
  }, []);
  return (
    <div>
      <h1 className="text-3xl font-extrabold">Shared OC Recipe Cards</h1>
      <p className="mt-2 max-w-2xl text-slate-400">
        Open a card the way a referred visitor would arrive from a Discord or X link. Your session is bucketed on the server into the
        static control page or the interactive recipe card.
      </p>
      {err && <div className="mt-6"><ErrorCard title="Couldn't load cards" message={err} /></div>}
      <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {cards?.map((c) => (
          <Link key={c.id} to={`/remix/${c.id}`} className="group overflow-hidden rounded-2xl border border-line bg-panel transition hover:border-violet">
            <img src={c.imageUrl} alt="" className="aspect-square w-full object-cover transition group-hover:scale-[1.02]" />
            <div className="flex items-center justify-between p-3">
              <div>
                <div className="font-semibold">{c.title}</div>
                <div className="text-xs text-slate-400">@{c.creatorHandle}</div>
              </div>
              {c.isSynthetic && <SyntheticTag />}
            </div>
          </Link>
        ))}
      </div>
      <p className="mt-4 text-xs text-slate-500">Seeded cards are example data (synthetic). Their art is original placeholder SVG, not generated output.</p>
    </div>
  );
}
