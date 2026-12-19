import React, { useEffect, useRef, useState } from 'react';

const SANTA_INTERVAL_MS = 20000; // 20 seconds from the end of previous walk

function PixelSantaSprite() {
  return (
    <svg
      width="56"
      height="60"
      viewBox="0 0 14 15"
      shapeRendering="crispEdges"
      className="drop-shadow-lg"
      aria-hidden="true"
    >
      {/* Hat Pom-pom */}
      <rect x="9" y="0" width="2" height="2" fill="#ffffff" />
      {/* Red Hat */}
      <rect x="4" y="1" width="5" height="2" fill="#dc2626" />
      <rect x="3" y="3" width="7" height="1" fill="#dc2626" />
      {/* Hat White Trim */}
      <rect x="3" y="4" width="8" height="1" fill="#ffffff" />
      {/* Face */}
      <rect x="4" y="5" width="6" height="2" fill="#fed7aa" />
      {/* Eyes */}
      <rect x="5" y="5" width="1" height="1" fill="#1e293b" />
      <rect x="8" y="5" width="1" height="1" fill="#1e293b" />
      {/* Nose */}
      <rect x="6" y="6" width="2" height="1" fill="#ef4444" />
      {/* White Beard */}
      <rect x="3" y="7" width="8" height="2" fill="#ffffff" />
      <rect x="4" y="9" width="6" height="1" fill="#f1f5f9" />
      {/* Red Coat */}
      <rect x="3" y="10" width="8" height="2" fill="#dc2626" />
      {/* Belt */}
      <rect x="3" y="11" width="8" height="1" fill="#1e293b" />
      <rect x="6" y="11" width="2" height="1" fill="#facc15" />
      {/* Coat Bottom */}
      <rect x="3" y="12" width="8" height="1" fill="#dc2626" />
      {/* Boots */}
      <rect x="4" y="13" width="2" height="2" fill="#0f172a" />
      <rect x="8" y="13" width="2" height="2" fill="#0f172a" />
    </svg>
  );
}

function PixelGiftSprite() {
  return (
    <svg
      width="52"
      height="52"
      viewBox="0 0 13 13"
      shapeRendering="crispEdges"
      className="drop-shadow-xl"
      aria-hidden="true"
    >
      {/* Ribbon Bow */}
      <rect x="3" y="1" width="2" height="2" fill="#facc15" />
      <rect x="8" y="1" width="2" height="2" fill="#facc15" />
      <rect x="5" y="2" width="3" height="1" fill="#eab308" />
      {/* Box Lid */}
      <rect x="1" y="3" width="11" height="2" fill="#dc2626" />
      {/* Box Body */}
      <rect x="2" y="5" width="9" height="7" fill="#b91c1c" />
      {/* Vertical Gold Ribbon */}
      <rect x="5" y="3" width="3" height="9" fill="#facc15" />
      {/* Horizontal Gold Ribbon */}
      <rect x="2" y="7" width="9" height="2" fill="#facc15" />
    </svg>
  );
}

export default function ChristmasSanta({ quizVisible }) {
  const [visible, setVisible] = useState(false);
  const [droppedGift, setDroppedGift] = useState(false);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e) => setReducedMotion(e.matches);
    const onVisibility = () => setPaused(document.hidden);

    mq.addEventListener('change', onChange);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      mq.removeEventListener('change', onChange);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    if (reducedMotion || quizVisible) {
      setVisible(false);
      if (timerRef.current) clearTimeout(timerRef.current);
      return;
    }

    if (!visible && !paused) {
      timerRef.current = setTimeout(() => {
        setDroppedGift(false);
        setVisible(true);
      }, SANTA_INTERVAL_MS);
    }

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [visible, paused, reducedMotion, quizVisible]);

  if (reducedMotion || quizVisible || !visible) return null;

  const handleWalkEnd = () => {
    setVisible(false);
  };

  const handleClickSanta = () => {
    setDroppedGift(true);
    setTimeout(() => {
      setVisible(false);
    }, 1150);
  };

  return (
    <div
      className={`xmas-santa-track ${paused || droppedGift ? 'paused' : ''}`}
      onAnimationEnd={!droppedGift ? handleWalkEnd : undefined}
      aria-hidden="true"
    >
      {droppedGift ? (
        <div className="xmas-gift-pop px-3 flex flex-col items-center">
          <PixelGiftSprite />
        </div>
      ) : (
        <button
          type="button"
          onClick={handleClickSanta}
          tabIndex={-1}
          title="بابا نويل"
          className="xmas-santa-btn flex flex-col items-center gap-1 cursor-pointer hover:scale-105 transition-transform bg-transparent border-0 p-0"
        >
          <span className="px-2.5 py-1 rounded-xl bg-white text-red-800 text-[11px] font-extrabold shadow-lg border-2 border-amber-400 whitespace-nowrap">
            عيد ميلاد مجيد 🎄
          </span>
          <PixelSantaSprite />
        </button>
      )}
    </div>
  );
}
