import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Wand2 } from 'lucide-react';
import { CARD_FIELDS, gql, type OcCard } from '../lib/graphqlClient';
import { session, useSession } from '../lib/session';
import { track } from '../lib/track';
import { CardArt, CreatorBadge, RecipeDetails } from '../components/OcRecipeCard';
import { ErrorCard } from '../components/Badges';

export function RemixPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const s = useSession();
  const [card, setCard] = useState<OcCard | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const exposedFor = useRef<string | null>(null);

  useEffect(() => {
    setCard(undefined);
    gql<{ ocCard: OcCard | null }>(`query($id:ID!){ ocCard(id:$id){ ${CARD_FIELDS} } }`, { id }).then((r) => setCard(r.ocCard), (e: Error) => setErr(e.message));
  }, [id]);

  useEffect(() => {
    if (card) session.ensureAssignment().catch((e: Error) => setErr(e.message));
  }, [card, s.sessionId]);

  // Exposure is logged only once the assigned variant's UI has actually rendered.
  useEffect(() => {
    if (!card || !s.variant) return;
    const key = `${s.sessionId}:${card.id}`;
    if (exposedFor.current === key) return;
    exposedFor.current = key;
    (async () => {
      await track('experiment_exposure', card.id, { variant_rendered: s.variant });
      await track('card_viewed', card.id);
    })().catch((e: Error) => setErr(e.message));
  }, [card, s.variant, s.sessionId]);

  if (err) return <ErrorCard title="Something went wrong" message={err} />;
  if (card === null) return <ErrorCard title="Card not found" message={`No OC card with id "${id}".`} />;
  if (!card || !s.variant) return <p className="text-slate-400">Loading…</p>;

  const click = async () => {
    setBusy(true);
    try {
      if (s.variant === 'variant_remix_card') {
        await track('remix_clicked', card.id, { cta: 'remix_this_oc' }, card.referralCode);
        nav(`/signup?remix=${encodeURIComponent(card.id)}&ref=${encodeURIComponent(card.referralCode)}`);
      } else {
        await track('remix_clicked', card.id, { cta: 'static_signup' }, card.referralCode);
        nav(`/signup?card=${encodeURIComponent(card.id)}&ref=${encodeURIComponent(card.referralCode)}`);
      }
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  if (s.variant === 'control_static') {
    return (
      <div data-testid="control-page" className="mx-auto max-w-xl text-center">
        <CardArt card={card} />
        <h1 className="mt-5 text-2xl font-bold">{card.title}</h1>
        <div className="mt-2 flex justify-center"><CreatorBadge card={card} /></div>
        <button data-testid="cta" disabled={busy} onClick={click} className="mt-6 rounded-xl bg-slate-200 px-6 py-3 font-semibold text-slate-900 hover:bg-white disabled:opacity-60">
          Sign up to generate
        </button>
      </div>
    );
  }

  return (
    <div data-testid="variant-page" className="grid gap-8 lg:grid-cols-[1fr_1.1fr]">
      <div className="space-y-3">
        <CardArt card={card} />
        <CreatorBadge card={card} />
      </div>
      <div className="rounded-3xl border border-line bg-panel p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan">OC Recipe Card</p>
        <h1 className="mt-1 text-3xl font-extrabold">{card.title}</h1>
        <div className="mt-5"><RecipeDetails card={card} /></div>
        <button data-testid="cta" disabled={busy} onClick={click} className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-violet px-6 py-3.5 text-lg font-bold text-white shadow-lg shadow-violet/30 hover:brightness-110 disabled:opacity-60">
          <Wand2 size={20} /> Remix This OC
        </button>
        <p className="mt-2 text-center text-xs text-slate-500">One click: your studio opens with this exact recipe pre-filled.</p>
      </div>
    </div>
  );
}
