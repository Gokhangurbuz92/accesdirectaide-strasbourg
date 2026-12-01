// @ts-check
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * R11-E (directive 03 §3.6) — safe saving of a citizen form that is stored on the SERVER (never in browser storage): a visible save state, one request at a
 * time (a second click while a save is running is not sent twice: duplicate-submission protection), and recovery after a network loss — the last change
 * that could not be sent is kept IN MEMORY only (this page, this tab) and sent again when the browser says it is back online, or on « Réessayer ».
 * Closing the tab drops it: nothing sensitive is written to localStorage or sessionStorage.
 *   state: 'idle' | 'saving' | 'saved' | 'offline' | 'error'
 * @param {(payload: any) => Promise<any>} send the server call; an error with `status === 0` (no response) is treated as a network loss
 */
export default function useSaveQueue(send) {
  const [state, setState] = useState(/** @type {'idle' | 'saving' | 'saved' | 'offline' | 'error'} */ ('idle'));
  const [error, setError] = useState('');
  const [savedAt, setSavedAt] = useState(/** @type {Date | null} */ (null));
  const busy = useRef(false);
  const pending = useRef(/** @type {any} */ (undefined));
  const sendRef = useRef(send);
  sendRef.current = send;

  const flush = useCallback(async () => {
    if (busy.current || pending.current === undefined) return null;
    const payload = pending.current;
    busy.current = true; setState('saving'); setError('');
    try {
      const out = await sendRef.current(payload);
      if (pending.current === payload) pending.current = undefined;
      setSavedAt(new Date()); setState('saved');
      return out;
    } catch (/** @type {any} */ err) {
      if (err && err.status === 0) { setState('offline'); return null; }   // kept in memory, retried when online
      if (pending.current === payload) pending.current = undefined;      // a refusal is final: never re-sent
      setError(err?.message || ''); setState('error');
      return null;
    } finally {
      busy.current = false;
      // a change made while this save was running is sent right after it
      if (pending.current !== undefined && pending.current !== payload) void flush();
    }
  }, []);

  /** queue a change (the latest wins) and send it @param {any} payload */
  const save = useCallback((/** @type {any} */ payload) => { pending.current = payload; return flush(); }, [flush]);

  useEffect(() => {
    const online = () => { if (pending.current !== undefined) void flush(); };
    if (typeof window === 'undefined') return undefined;
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [flush]);

  return { state, error, savedAt, save, retry: flush, hasPending: () => pending.current !== undefined };
}
