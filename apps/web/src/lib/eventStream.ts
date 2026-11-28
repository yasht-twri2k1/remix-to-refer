import { useEffect, useRef, useState } from 'react';
import { EVENT_FIELDS, gql, type FunnelEvent } from './graphqlClient';
import { onLocalDedup } from './track';

export type StreamRow = FunnelEvent & { deduplicated?: boolean; localKey: string };
export type StreamStatus = 'connecting' | 'live' | 'reconnecting';

/**
 * Live funnel events over GraphQL SSE (graphql-yoga). If the stream drops, show "Reconnecting…"
 * and poll recentEvents(after:) every 3 s until EventSource reconnects on its own.
 */
export function useEventStream(max = 50) {
  const [rows, setRows] = useState<StreamRow[]>([]);
  const [status, setStatus] = useState<StreamStatus>('connecting');
  const latest = useRef<string | null>(null);
  const seen = useRef(new Set<string>());

  useEffect(() => {
    let closed = false;
    let poll: ReturnType<typeof setInterval> | null = null;
    const add = (evs: Array<FunnelEvent & { deduplicated?: boolean }>) => {
      const fresh = evs.filter((e) => e.deduplicated || !seen.current.has(e.id));
      if (!fresh.length) return;
      fresh.forEach((e) => {
        if (!e.deduplicated) seen.current.add(e.id);
        if (!latest.current || e.createdAt > latest.current) latest.current = e.createdAt;
      });
      setRows((prev) =>
        [...fresh.map((e) => ({ ...e, localKey: `${e.id}:${e.deduplicated ? Math.random() : ''}` })), ...prev]
          .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
          .slice(0, max),
      );
    };
    const fetchRecent = async () => {
      try {
        const r = await gql<{ recentEvents: FunnelEvent[] }>(`query($a:String){ recentEvents(limit:50, after:$a){ ${EVENT_FIELDS} } }`, { a: latest.current });
        if (!closed) add(r.recentEvents);
      } catch {
        /* API down: keep the Reconnecting pill */
      }
    };
    void fetchRecent();

    const q = encodeURIComponent(`subscription { eventAdded { ${EVENT_FIELDS} } }`);
    const es = new EventSource(`/graphql?query=${q}`);
    es.onopen = () => {
      setStatus('live');
      if (poll) {
        clearInterval(poll);
        poll = null;
      }
      void fetchRecent(); // catch up anything missed while disconnected
    };
    es.addEventListener('next', (m) => {
      const payload = JSON.parse((m as MessageEvent).data) as { data?: { eventAdded?: FunnelEvent } };
      if (payload.data?.eventAdded) add([payload.data.eventAdded]);
    });
    es.onmessage = (m) => {
      try {
        const payload = JSON.parse(m.data) as { data?: { eventAdded?: FunnelEvent } };
        if (payload.data?.eventAdded) add([payload.data.eventAdded]);
      } catch {
        /* keep-alive */
      }
    };
    es.onerror = () => {
      setStatus('reconnecting');
      if (!poll) poll = setInterval(fetchRecent, 3000);
    };
    const off = onLocalDedup((e) => add([e]));
    return () => {
      closed = true;
      es.close();
      if (poll) clearInterval(poll);
      off();
    };
  }, [max]);

  return { rows, status };
}
