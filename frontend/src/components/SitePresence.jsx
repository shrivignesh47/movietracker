import { useEffect } from 'react';
import { hype } from '../api';

export default function SitePresence({ accountId }) {
  useEffect(() => {
    let id = crypto.randomUUID();
    try {
      id = localStorage.getItem('mt_vid') || id;
      localStorage.setItem('mt_vid', id);
    } catch {
      // Use a session-only ID when browser storage is unavailable.
    }

    const heartbeat = () => {
      if (document.visibilityState === 'visible') hype.heartbeat(id).catch(() => {});
    };
    heartbeat();
    const timer = setInterval(heartbeat, 30_000);
    document.addEventListener('visibilitychange', heartbeat);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', heartbeat);
    };
  }, [accountId]);

  return null;
}
