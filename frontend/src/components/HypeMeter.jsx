import { useEffect, useRef, useState } from 'react';
import { Flame, Users, Eye, TrendingUp } from 'lucide-react';
import { hype } from '../api';
import { motion } from 'framer-motion';

// Random per-browser id for the concurrent-visitor heartbeat.
const sessionId = () => {
  try {
    let id = localStorage.getItem('mt_vid');
    if (!id) {
      id = (crypto.randomUUID && crypto.randomUUID()) || `v${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem('mt_vid', id);
    }
    return id;
  } catch (_) {
    return `v${Date.now()}`;
  }
};

// Ease a number up when it changes so the counter feels alive.
function useCountUp(target, duration = 900) {
  const [value, setValue] = useState(target ?? 0);
  const from = useRef(target ?? 0);
  useEffect(() => {
    if (target == null) return undefined;
    const start = performance.now();
    const a = from.current;
    const b = target;
    if (a === b) return undefined;
    let raf;
    const tick = (t) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setValue(Math.round(a + (b - a) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = b;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return value;
}

export default function HypeMeter() {
  const [stats, setStats] = useState(null);
  const sid = useRef(sessionId());

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const { data } = await hype.stats(sid.current);
      if (alive) setStats(data?.ok ? data : null);
    };
    load();
    const timer = setInterval(load, 15000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  const fans = useCountUp(stats?.fans);
  const joined = useCountUp(stats?.joined_today, 600);
  const visitors = useCountUp(stats?.visitors, 600);

  return (
    <section className="py-10 md:py-14">
      <div className="max-w-7xl mx-auto px-4">
        <motion.div
          initial={{ opacity: 0, y: 22 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="relative overflow-hidden rounded-4xl border border-rose-500/25 bg-gradient-to-br from-rose-500/10 via-dark-980 to-violet-600/10 p-7 md:p-10"
        >
          {/* ambient glow */}
          <div className="absolute -top-24 -right-16 w-[340px] h-[340px] bg-rose-500/20 blur-[110px] rounded-full pointer-events-none" />

          <div className="relative flex flex-col lg:flex-row lg:items-center gap-8 lg:gap-12">
            {/* headline */}
            <div className="flex-1 min-w-0">
              <span className="inline-flex items-center gap-2 bg-red-500/15 text-red-400 border border-red-500/30 rounded-full px-3.5 py-1.5 text-[10px] font-black uppercase tracking-widest mb-4">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                Live hype
                <Flame size={12} />
              </span>
              <h2 className="text-2xl md:text-4xl font-black font-display tracking-tight leading-tight">
                Hype Meter
              </h2>
              <p className="text-white/60 mt-2 md:text-lg max-w-xl leading-relaxed">
                Fans are locking in first-day alerts right now.{' '}
                <span className="text-white">Don't be the one who misses it.</span>
              </p>

            </div>

            {/* live numbers */}
            <div className="grid grid-cols-3 gap-3 md:gap-5 shrink-0">
              <div className="bg-black/40 border border-white/10 rounded-3xl p-2 sm:p-4 md:p-6 text-center min-w-0 md:min-w-[130px]">
                <Users size={18} className="text-rose-400 mx-auto mb-2" />
                <p className="text-2xl md:text-4xl font-black font-display text-white tabular-nums">
                  {stats ? fans.toLocaleString('en-IN') : '—'}
                </p>
                <p className="text-[10px] md:text-xs text-white/50 mt-1 leading-tight">
                  fans have signed up
                </p>
              </div>

              <div className="bg-black/40 border border-white/10 rounded-3xl p-2 sm:p-4 md:p-6 text-center min-w-0 md:min-w-[130px]">
                <TrendingUp size={18} className="text-green-400 mx-auto mb-2" />
                <p className="text-2xl md:text-4xl font-black font-display text-green-400 tabular-nums">
                  +{stats ? joined.toLocaleString('en-IN') : '—'}
                </p>
                <p className="text-[10px] md:text-xs text-white/50 mt-1 leading-tight">
                  joined today
                </p>
              </div>

              <div className="bg-black/40 border border-white/10 rounded-3xl p-2 sm:p-4 md:p-6 text-center min-w-0 md:min-w-[130px]">
                <Eye size={18} className="text-accent-400 mx-auto mb-2" />
                <p className="text-2xl md:text-4xl font-black font-display text-white tabular-nums flex items-center justify-center gap-1.5">
                  {stats ? visitors.toLocaleString('en-IN') : '—'}
                  <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
                </p>
                <p className="text-[10px] md:text-xs text-white/50 mt-1 leading-tight">
                  watching right now
                </p>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
