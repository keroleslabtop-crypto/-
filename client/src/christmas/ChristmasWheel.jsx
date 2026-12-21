import React, { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';

const SEGMENTS = [
  { num: '١', color: '#b91c1c' },
  { num: '٢', color: '#15803d' },
  { num: '٣', color: '#b45309' },
  { num: '٤', color: '#991b1b' },
  { num: '٥', color: '#166534' },
  { num: '٦', color: '#d97706' },
  { num: '٧', color: '#7f1d1d' }
];

const SLICE_DEG = 360 / 7;

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad)
  };
}

function createSlicePath(cx, cy, r, startAngle, endAngle) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y} Z`;
}

export default function ChristmasWheel({ onSpinRequest, onSpinComplete }) {
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const wheelRef = useRef(null);
  const doneRef = useRef(false);
  const fallbackTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current);
    };
  }, []);

  const finishSpin = (slot) => {
    if (doneRef.current) return;
    doneRef.current = true;
    if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current);
    setSpinning(false);
    onSpinComplete(slot);
  };

  const handleSpinClick = async () => {
    if (spinning) return;
    setErrorMsg('');
    setSpinning(true);
    doneRef.current = false;

    try {
      // Server decides wheel_slot first
      const data = await onSpinRequest();
      const slot = Number(data?.wheel_slot);
      if (!Number.isInteger(slot) || slot < 0 || slot >= SEGMENTS.length) {
        throw new Error('السيرفر لم يُرجع نتيجة صحيحة للعجلة. حاول مرة أخرى.');
      }

      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reducedMotion) {
        finishSpin(slot);
        return;
      }

      // Land in the exact center of the chosen slot after at least 5 full rotations
      const slotCenterAngle = slot * SLICE_DEG + SLICE_DEG / 2;
      const targetMod = (360 - slotCenterAngle) % 360;
      const currentMod = rotation % 360;
      const deltaMod = (targetMod - currentMod + 360) % 360;
      const nextRotation = rotation + 5 * 360 + deltaMod;

      setRotation(nextRotation);

      // Backup timer in case transitionend does not fire (duration 4200ms + 500ms)
      fallbackTimerRef.current = setTimeout(() => {
        finishSpin(slot);
      }, 4700);

      const node = wheelRef.current;
      if (node) {
        const onEnd = () => {
          node.removeEventListener('transitionend', onEnd);
          finishSpin(slot);
        };
        node.addEventListener('transitionend', onEnd, { once: true });
      }
    } catch (err) {
      setSpinning(false);
      setErrorMsg(err.message || 'تعذر الاتصال بالسيرفر، حاول تاني');
    }
  };

  return (
    <div className="bg-white rounded-3xl border border-amber-900/15 shadow-xl p-6 sm:p-10 text-center space-y-6">
      <div className="space-y-2">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-100 text-red-800 text-xs font-bold border border-red-200">
          <Sparkles className="w-3.5 h-3.5" />
          عجلة هدايا الكريسماس
        </span>
        <h3 className="text-2xl font-extrabold text-stone-900">لف العجلة عشان تفتح هدية النهاردة!</h3>
        <p className="text-sm text-stone-600">اضغط على الزرار، وبابا نويل يختار لك هدية من الأرقام السبعة ويحفظها لك.</p>
      </div>

      {/* Wheel Container */}
      <div className="relative w-64 h-64 sm:w-72 sm:h-72 mx-auto select-none">
        {/* Top Pointer */}
        <div
          aria-hidden="true"
          className="absolute -top-3 left-1/2 -translate-x-1/2 z-20 w-0 h-0 border-l-[12px] border-r-[12px] border-t-[22px] border-l-transparent border-r-transparent border-t-amber-500 drop-shadow-md"
        />

        <div
          ref={wheelRef}
          style={{
            transform: `rotate(${rotation}deg)`,
            transition: spinning ? 'transform 4.2s cubic-bezier(0.15, 0.85, 0.25, 1)' : 'none'
          }}
          className="w-full h-full rounded-full shadow-2xl border-4 border-amber-400 bg-slate-900"
        >
          <svg viewBox="0 0 200 200" className="w-full h-full rounded-full">
            {SEGMENTS.map((seg, idx) => {
              const startAngle = idx * SLICE_DEG;
              const endAngle = (idx + 1) * SLICE_DEG;
              const midAngle = startAngle + SLICE_DEG / 2;
              const textPos = polarToCartesian(100, 100, 68, midAngle);
              return (
                <g key={seg.num}>
                  <path
                    d={createSlicePath(100, 100, 100, startAngle, endAngle)}
                    fill={seg.color}
                    stroke="#fbbf24"
                    strokeWidth="1.5"
                  />
                  <text
                    x={textPos.x}
                    y={textPos.y}
                    fill="#fffbeb"
                    fontSize="18"
                    fontWeight="800"
                    textAnchor="middle"
                    dominantBaseline="central"
                  >
                    {seg.num}
                  </text>
                </g>
              );
            })}
            <circle cx="100" cy="100" r="22" fill="#fffbeb" stroke="#d97706" strokeWidth="4" />
            <text x="100" y="100" textAnchor="middle" dominantBaseline="central" fontSize="18">
              🎄
            </text>
          </svg>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">
          {errorMsg}
        </div>
      )}

      <div>
        <button
          type="button"
          onClick={handleSpinClick}
          disabled={spinning}
          aria-label="لف عجلة الكريسماس للحصول على سؤال اليوم"
          className="px-8 py-3.5 rounded-2xl bg-gradient-to-r from-red-700 via-red-600 to-amber-600 hover:from-red-800 hover:to-amber-700 disabled:opacity-60 text-white font-extrabold text-base shadow-lg transition-all active:scale-95 cursor-pointer"
        >
          {spinning ? 'جاري اللف...' : errorMsg ? 'حاول تاني' : 'لف العجلة 🎁'}
        </button>
      </div>
    </div>
  );
}
