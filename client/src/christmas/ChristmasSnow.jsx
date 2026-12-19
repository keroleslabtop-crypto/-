import React, { useEffect, useMemo, useState } from 'react';

function PixelPineTree({ size = 56, opacity = 0.25 }) {
  return (
    <svg
      width={size}
      height={size * 1.2}
      viewBox="0 0 16 20"
      shapeRendering="crispEdges"
      style={{ opacity }}
      aria-hidden="true"
    >
      {/* Star */}
      <rect x="7" y="0" width="2" height="2" fill="#fbbf24" />
      {/* Top tier */}
      <rect x="6" y="2" width="4" height="2" fill="#15803d" />
      <rect x="5" y="4" width="6" height="2" fill="#16a34a" />
      {/* Middle tier */}
      <rect x="4" y="6" width="8" height="2" fill="#15803d" />
      <rect x="3" y="8" width="10" height="2" fill="#16a34a" />
      {/* Bottom tier */}
      <rect x="2" y="10" width="12" height="2" fill="#15803d" />
      <rect x="1" y="12" width="14" height="3" fill="#16a34a" />
      {/* Ornaments */}
      <rect x="6" y="5" width="1" height="1" fill="#ef4444" />
      <rect x="10" y="8" width="1" height="1" fill="#facc15" />
      <rect x="4" y="12" width="1" height="1" fill="#ef4444" />
      <rect x="11" y="13" width="1" height="1" fill="#38bdf8" />
      {/* Trunk */}
      <rect x="6" y="15" width="4" height="4" fill="#78350f" />
    </svg>
  );
}

export default function ChristmasSnow() {
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const mqMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mqMobile = window.matchMedia('(max-width: 640px)');
    setReducedMotion(mqMotion.matches);
    setIsMobile(mqMobile.matches);

    const onMotionChange = (e) => setReducedMotion(e.matches);
    const onMobileChange = (e) => setIsMobile(e.matches);
    const onVisibility = () => setPaused(document.hidden);

    mqMotion.addEventListener('change', onMotionChange);
    mqMobile.addEventListener('change', onMobileChange);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      mqMotion.removeEventListener('change', onMotionChange);
      mqMobile.removeEventListener('change', onMobileChange);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const stars = useMemo(() => {
    const count = isMobile ? 22 : 42;
    return Array.from({ length: count }, (_, i) => ({
      id: i,
      left: `${(i * 43 + 7) % 98}%`,
      top: `${(i * 29 + 3) % 72}%`,
      size: i % 3 === 0 ? '13px' : '9px',
      dur: `${2.2 + (i % 5) * 0.7}s`,
      delay: `${(i * 0.4) % 3}s`
    }));
  }, [isMobile]);

  const trees = useMemo(() => {
    const count = isMobile ? 8 : 16;
    return Array.from({ length: count }, (_, i) => ({
      id: i,
      left: `${(i * (100 / count)) + (i % 2 === 0 ? 1 : 3)}%`,
      size: 46 + (i % 4) * 14,
      opacity: 0.22 + (i % 3) * 0.08
    }));
  }, [isMobile]);

  const flakes = useMemo(() => {
    const count = isMobile ? 30 : 50;
    return Array.from({ length: count }, (_, idx) => ({
      id: idx,
      left: `${(idx * 37) % 100}%`,
      size: `${10 + (idx % 4) * 4}px`,
      duration: `${8 + (idx % 7) * 1.4}s`,
      delay: `${-((idx * 1.3) % 10)}s`,
      drift: `${(idx % 2 === 0 ? 1 : -1) * (12 + (idx % 20))}px`,
      opacity: (0.45 + (idx % 5) * 0.1).toFixed(2)
    }));
  }, [isMobile]);

  return (
    <div
      aria-hidden="true"
      className={paused ? 'xmas-snow-paused' : ''}
      style={{ pointerEvents: 'none' }}
    >
      {/* Twinkling Stars */}
      {stars.map((s) => (
        <span
          key={`star-${s.id}`}
          className="xmas-star select-none"
          style={{
            left: s.left,
            top: s.top,
            fontSize: s.size,
            '--star-dur': s.dur,
            '--star-delay': s.delay
          }}
        >
          ✦
        </span>
      ))}

      {/* Many Christmas Trees along the bottom night horizon */}
      <div className="fixed bottom-0 inset-x-0 pointer-events-none z-0 overflow-hidden h-28 flex items-end justify-around">
        {trees.map((t) => (
          <div key={`tree-${t.id}`} style={{ marginLeft: '-8px' }}>
            <PixelPineTree size={t.size} opacity={t.opacity} />
          </div>
        ))}
      </div>

      {/* Falling Snow */}
      {!reducedMotion && flakes.map((f) => (
        <span
          key={`flake-${f.id}`}
          className="xmas-snowflake select-none"
          style={{
            left: f.left,
            fontSize: f.size,
            '--snow-duration': f.duration,
            '--snow-delay': f.delay,
            '--snow-drift': f.drift,
            '--snow-opacity': f.opacity
          }}
        >
          ❄
        </span>
      ))}
    </div>
  );
}
