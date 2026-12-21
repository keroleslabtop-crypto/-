import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Gift,
  Lock,
  Play,
  Sparkles,
  Volume2,
  VolumeX,
  XCircle,
  BookOpen,
  Video,
  AlertTriangle
} from 'lucide-react';
import { apiRequest } from '../api';
import './christmas.css';
import ChristmasSnow from './ChristmasSnow';
import ChristmasSanta from './ChristmasSanta';
import ChristmasWheel from './ChristmasWheel';

function extractYouTubeId(url) {
  if (!url) return null;
  const m = url.match(/(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?/\s]{11})/i);
  return m ? m[1] : null;
}

function getEmbedInfo(url) {
  if (!url) return null;
  const trimmed = url.trim();
  const ytId = extractYouTubeId(trimmed);
  if (ytId) {
    return {
      type: 'iframe',
      src: `https://www.youtube.com/embed/${ytId}?autoplay=1&rel=0&playsinline=1`,
      thumb: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`
    };
  }
  const vimeoMatch = trimmed.match(/vimeo\.com\/(?:video\/)?(\d+)/i);
  if (vimeoMatch) {
    return {
      type: 'iframe',
      src: `https://player.vimeo.com/video/${vimeoMatch[1]}?autoplay=1`,
      thumb: null
    };
  }
  const driveMatch = trimmed.match(/drive\.google\.com\/file\/d\/([^/?#]+)/i);
  if (driveMatch) {
    return {
      type: 'iframe',
      src: `https://drive.google.com/file/d/${driveMatch[1]}/preview`,
      thumb: null
    };
  }
  return {
    type: /\.(mp4|webm|ogg)(\?|$)/i.test(trimmed) ? 'video' : 'iframe',
    src: trimmed,
    thumb: null
  };
}

export default function ChristmasView({ onExit, onScoreUpdated }) {
  const [daysList, setDaysList] = useState([]);
  const [activeDayNum, setActiveDayNum] = useState(1);
  const [dayData, setDayData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [justSpun, setJustSpun] = useState(false);

  // Quiz interaction state (answers stay local until Finish)
  const [answers, setAnswers] = useState({});
  const [startingQuiz, setStartingQuiz] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [finishingQuiz, setFinishingQuiz] = useState(false);

  // Video lazy load state
  const [videoPlaying, setVideoPlaying] = useState(false);

  // Audio state
  const [soundUrl, setSoundUrl] = useState('');
  const [muted, setMuted] = useState(() => localStorage.getItem('xmas_sound_muted') === 'true');
  const [audioStarted, setAudioStarted] = useState(false);
  const [audioNeedsInteraction, setAudioNeedsInteraction] = useState(false);
  const [audioPlaybackError, setAudioPlaybackError] = useState('');
  const audioRef = useRef(null);

  // Santa visibility vs quiz section
  const [quizVisible, setQuizVisible] = useState(false);
  const quizSectionRef = useRef(null);

  // Add body.christmas strictly while inside the 7 Christmas days
  useEffect(() => {
    document.body.classList.add('christmas');
    return () => {
      document.body.classList.remove('christmas');
    };
  }, []);

  const loadDaysOverview = useCallback(async () => {
    try {
      const res = await apiRequest('/christmas/days');
      setDaysList(res.days || []);
      setSoundUrl(res.sound_url || '');
      return res;
    } catch (err) {
      setErrorMsg(err.message);
      return null;
    }
  }, []);

  const loadDayDetail = useCallback(async (dayNum, { resetTransient = false } = {}) => {
    setLoading(true);
    setErrorMsg('');
    if (resetTransient) {
      setJustSpun(false);
      setAnswers({});
      setVideoPlaying(false);
      setConfirmOpen(false);
    }
    try {
      const res = await apiRequest(`/christmas/days/${dayNum}`);
      setDayData(res);
      if (res.sound_url !== undefined) setSoundUrl(res.sound_url || '');
    } catch (err) {
      setErrorMsg(err.message || 'تعذر تحميل بيانات اليوم');
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial load: pick first open playable day if day 1 is closed
  useEffect(() => {
    (async () => {
      const overview = await loadDaysOverview();
      let initialDay = 1;
      if (overview?.days?.length) {
        const firstPlayable = overview.days.find(d => d.is_open && d.answers_open && d.user_status !== 'finished');
        const firstOpen = overview.days.find(d => d.is_open);
        if (firstPlayable) initialDay = firstPlayable.day_number;
        else if (firstOpen) initialDay = firstOpen.day_number;
      }
      setActiveDayNum(initialDay);
      await loadDayDetail(initialDay, { resetTransient: true });
    })();
  }, [loadDaysOverview, loadDayDetail]);

  // Re-fetch when tab regains visibility (Section 12-b)
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        if (audioRef.current) audioRef.current.pause();
      } else {
        loadDayDetail(activeDayNum);
        loadDaysOverview();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [activeDayNum, loadDayDetail, loadDaysOverview]);

  // IntersectionObserver for Quiz section to hide walking Santa
  useEffect(() => {
    const el = quizSectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setQuizVisible(false);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        setQuizVisible(entries.some(e => e.isIntersecting));
      },
      { threshold: 0.15 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [dayData?.status, activeDayNum]);

  // Audio playback management
  const startAudio = useCallback(() => {
    if (!soundUrl || videoPlaying || !audioRef.current) return;
    setAudioPlaybackError('');
    audioRef.current.volume = 0.25;
    audioRef.current.play().then(() => {
      setAudioStarted(true);
      setAudioNeedsInteraction(false);
    }).catch((error) => {
      setAudioStarted(false);
      if (error.name === 'NotAllowedError') {
        setAudioNeedsInteraction(true);
      } else if (error.name !== 'AbortError') {
        console.error('Christmas background audio playback failed:', error);
        setAudioPlaybackError('تعذر تشغيل الصوت. جرّب رفع الملف مرة أخرى.');
      }
    });
  }, [soundUrl, videoPlaying]);

  useEffect(() => {
    if (!audioRef.current) return;
    if (muted || videoPlaying || !soundUrl) {
      audioRef.current.pause();
      setAudioStarted(false);
    } else {
      startAudio();
    }
  }, [muted, videoPlaying, soundUrl, startAudio]);

  const toggleMute = () => {
    const shouldStart = muted || !audioStarted;
    const next = !shouldStart;
    setMuted(next);
    localStorage.setItem('xmas_sound_muted', String(next));
    if (shouldStart) {
      startAudio();
    } else if (audioRef.current) {
      audioRef.current.pause();
      setAudioStarted(false);
    }
  };

  const handleSelectDay = (n) => {
    setActiveDayNum(n);
    loadDayDetail(n, { resetTransient: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSpinRequest = async () => {
    if (!muted) startAudio();
    return await apiRequest(`/christmas/days/${activeDayNum}/spin`, 'POST');
  };

  const handleSpinComplete = async () => {
    setJustSpun(true);
    await loadDayDetail(activeDayNum);
    await loadDaysOverview();
  };

  const handleStartQuiz = async () => {
    if (!muted) startAudio();
    setStartingQuiz(true);
    setErrorMsg('');
    try {
      const res = await apiRequest(`/christmas/days/${activeDayNum}/start`, 'POST');
      setDayData(prev => ({
        ...prev,
        status: res.status,
        questions: res.questions || (res.question ? [res.question] : prev.questions),
        question: res.question || prev.question,
        result: res.result || prev.result
      }));
      await loadDaysOverview();
    } catch (err) {
      setErrorMsg(err.message);
      await loadDayDetail(activeDayNum);
    } finally {
      setStartingQuiz(false);
    }
  };

  const activeQuestions = dayData?.questions?.length
    ? dayData.questions
    : (dayData?.question ? [dayData.question] : []);

  const allQuestionsAnswered = activeQuestions.length > 0 && activeQuestions.every(q => Boolean(answers[q.id]));

  const handleConfirmFinish = async () => {
    if (!allQuestionsAnswered || finishingQuiz) return;
    setFinishingQuiz(true);
    setErrorMsg('');
    try {
      const res = await apiRequest(`/christmas/days/${activeDayNum}/finish`, 'POST', {
        answers
      });
      setConfirmOpen(false);
      setDayData(prev => ({
        ...prev,
        status: 'finished',
        result: res
      }));
      await loadDaysOverview();
      if (onScoreUpdated) onScoreUpdated();
    } catch (err) {
      setConfirmOpen(false);
      setErrorMsg(err.message || 'تعذر إنهاء الاختبار');
      if (err.message && err.message.includes('اتقفل')) {
        await loadDayDetail(activeDayNum);
      }
    } finally {
      setFinishingQuiz(false);
    }
  };

  const handlePlayVideo = () => {
    setVideoPlaying(true);
    if (audioRef.current) audioRef.current.pause();
  };

  const embedInfo = getEmbedInfo(dayData?.day?.video_url);

  return (
    <div className="relative min-h-[calc(100vh-4rem)] pb-12">
      <ChristmasSnow />
      <ChristmasSanta quizVisible={quizVisible} />

      {soundUrl && (
        <audio ref={audioRef} src={soundUrl} preload="none" loop />
      )}

      {/* Festive Top Garland */}
      <div className="h-1.5 w-full xmas-garland relative z-10" aria-hidden="true" />

      <div className="relative z-10 max-w-4xl mx-auto px-3 sm:px-6 pt-5 pb-16 space-y-6">
        {/* Top Bar: Back */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/85 backdrop-blur rounded-2xl p-3 sm:p-4 border border-amber-500/30 shadow-lg">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onExit}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-200 text-xs sm:text-sm font-bold transition cursor-pointer border border-amber-500/20"
            >
              <ArrowRight className="w-4 h-4" />
              العودة للمسابقة
            </button>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-amber-100 flex items-center gap-1.5">
                <span>🎄</span>
                ٧ أيام كريسماس
              </h2>
            </div>
          </div>
        </div>

        {/* 7 Days Selector */}
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {[1, 2, 3, 4, 5, 6, 7].map((n) => {
            const info = daysList.find(d => d.day_number === n);
            const isActive = activeDayNum === n;
            const isFinished = info?.user_status === 'finished';
            const isClosed = info && !info.is_open;
            const isMissed = info?.is_missed;
            return (
              <button
                key={n}
                type="button"
                onClick={() => handleSelectDay(n)}
                className={`p-2 sm:p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                  isActive
                    ? 'bg-red-700 text-white border-amber-400 shadow-md ring-2 ring-amber-400/50'
                    : isFinished
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                    : isClosed || isMissed
                    ? 'bg-stone-100 text-stone-500 border-stone-200 hover:bg-stone-200/70'
                    : 'bg-white text-stone-800 border-amber-900/15 hover:border-red-300'
                }`}
              >
                <div className="text-xs sm:text-sm font-extrabold">يوم {n}</div>
                <div className="text-[10px] mt-0.5 truncate">
                  {isFinished ? '✓ خلص' : isClosed ? '🔒 مقفول' : isMissed ? 'ضاع' : 'متاح'}
                </div>
              </button>
            );
          })}
        </div>

        {errorMsg && (
          <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-sm font-bold flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {loading ? (
          <div className="bg-white rounded-3xl p-12 text-center border border-amber-900/10 shadow-sm text-stone-600 font-bold">
            جاري تحميل اليوم...
          </div>
        ) : !dayData || dayData.christmas_enabled === false ? (
          <div className="bg-white rounded-3xl p-10 text-center border border-amber-900/15 shadow-lg space-y-4">
            <div className="text-4xl">🎄</div>
            <h3 className="text-xl font-extrabold text-stone-900">ميزة أيام الكريسماس متوقفة حالياً</h3>
            <button
              type="button"
              onClick={onExit}
              className="px-6 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm cursor-pointer"
            >
              العودة للمسابقة الرئيسية
            </button>
          </div>
        ) : !dayData.day_open ? (
          /* STATE: Day is Closed */
          <div className="bg-white rounded-3xl p-8 sm:p-12 text-center border border-amber-900/15 shadow-xl space-y-5">
            <div className="w-16 h-16 mx-auto rounded-full bg-red-50 border border-red-200 flex items-center justify-center text-3xl">
              {dayData.next_playable_day ? '🎅' : <Lock className="w-8 h-8 text-stone-500" />}
            </div>
            {dayData.next_playable_day ? (
              <>
                <h3 className="text-xl sm:text-2xl font-extrabold text-red-800">
                  بابا نويل جاب الهدية — الصفحة اللي بعديها
                </h3>
                <p className="text-sm text-stone-600">اليوم ده مقفول دلوقتي، تقدر تدخل على أقرب يوم متاح.</p>
                <button
                  type="button"
                  onClick={() => handleSelectDay(dayData.next_playable_day)}
                  className="px-6 py-3 rounded-2xl bg-red-700 hover:bg-red-800 text-white font-extrabold shadow-md transition cursor-pointer"
                >
                  افتح اليوم {dayData.next_playable_day} 🎁
                </button>
              </>
            ) : (
              <>
                <h3 className="text-xl sm:text-2xl font-extrabold text-stone-800">
                  الأيام الجاية لسه مفتحتش، ارجع تاني قريب
                </h3>
                <button
                  type="button"
                  onClick={onExit}
                  className="px-6 py-3 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white font-bold shadow-md transition cursor-pointer"
                >
                  العودة للرئيسية
                </button>
              </>
            )}
          </div>
        ) : dayData.is_missed ? (
          /* STATE: Answers stopped and user hasn't finished */
          <div className="bg-white rounded-3xl p-8 sm:p-12 text-center border border-red-200 shadow-xl space-y-5">
            <div className="text-5xl">⏰</div>
            <h3 className="text-2xl font-extrabold text-red-800">اليوم ضاع عليك</h3>
            <p className="text-sm text-stone-600 max-w-md mx-auto">
              تم إيقاف الحل لهذا اليوم قبل إتمام الاختبار.
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              {dayData.next_playable_day && (
                <button
                  type="button"
                  onClick={() => handleSelectDay(dayData.next_playable_day)}
                  className="px-6 py-3 rounded-2xl bg-red-700 hover:bg-red-800 text-white font-bold shadow-md cursor-pointer"
                >
                  الانتقال لليوم {dayData.next_playable_day}
                </button>
              )}
              <button
                type="button"
                onClick={onExit}
                className="px-6 py-3 rounded-2xl bg-stone-200 hover:bg-stone-300 text-stone-800 font-bold cursor-pointer"
              >
                العودة للرئيسية
              </button>
            </div>
          </div>
        ) : dayData.status === 'unspun' ? (
          /* STATE: Open, answers_open, unspun -> Wheel */
          <ChristmasWheel
            onSpinRequest={handleSpinRequest}
            onSpinComplete={handleSpinComplete}
          />
        ) : (
          /* STATES: assigned, in_progress, finished -> Verses -> Video -> Quiz */
          <div className="space-y-6">
            {/* Santa immediate reveal banner only right after spinning */}
            {dayData.wheel_reward?.reward_message && dayData.status === 'assigned' && (
              <div className="bg-gradient-to-r from-red-700 to-emerald-800 text-white rounded-3xl p-5 shadow-lg flex items-center gap-4 border border-amber-300/50">
                <div className="text-4xl shrink-0">🎅</div>
                <div>
                  {dayData.wheel_reward?.reward_message ? (
                    <>
                      <h3 className="text-lg font-extrabold whitespace-pre-line">{dayData.wheel_reward.reward_message}</h3>
                      <p className="text-xs sm:text-sm text-amber-100 mt-2">
                        لقد حفظت نتيجة العجلة، ويمكنك أخذ لقطة شاشة منها.
                      </p>
                    </>
                  ) : (
                    <>
                      <h3 className="text-lg font-extrabold">بابا نويل جاب لك السؤال ده!</h3>
                      <p className="text-xs sm:text-sm text-amber-100 mt-0.5">
                        اقرأ الآيات وشاهد الفيديو براحتك، وبعدها افتح علبة الهدية بالضغط على «ابدأ الاختبار».
                      </p>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* 1. VERSES SECTION */}
            <section className="bg-[#fffefc] rounded-3xl border border-amber-900/15 shadow-xl overflow-hidden">
              <div className="h-2 bg-gradient-to-r from-red-700 via-amber-400 to-emerald-700" />
              <div className="p-5 sm:p-7 space-y-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center text-red-700">
                    <BookOpen className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-lg sm:text-xl font-extrabold text-stone-900">{dayData.day?.title}</h3>
                    {dayData.day?.subtitle && (
                      <p className="text-xs sm:text-sm text-amber-900/80 font-medium">{dayData.day.subtitle}</p>
                    )}
                  </div>
                </div>
                <div className="font-['Amiri',serif] text-xl sm:text-2xl leading-[2.1] text-stone-800 whitespace-pre-line bg-amber-50/40 p-4 sm:p-6 rounded-2xl border border-amber-900/10">
                  {dayData.day?.text_content}
                </div>
              </div>
            </section>

            {/* 2. LAZY VIDEO SECTION */}
            {embedInfo && (
              <section className="bg-slate-900 text-white rounded-3xl border border-amber-900/30 shadow-xl overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center gap-2.5">
                  <Video className="w-5 h-5 text-amber-400" />
                  <h4 className="font-bold text-amber-100 text-sm sm:text-base">
                    {dayData.day?.video_title || 'فيديو التأمل'}
                  </h4>
                </div>
                <div className="relative aspect-video w-full bg-slate-950">
                  {!videoPlaying ? (
                    <button
                      type="button"
                      onClick={handlePlayVideo}
                      className="w-full h-full relative flex flex-col items-center justify-center gap-3 group cursor-pointer"
                      aria-label="تشغيل الفيديو"
                    >
                      {embedInfo.thumb && (
                        <img
                          src={embedInfo.thumb}
                          alt={dayData.day?.video_title || 'صورة الفيديو'}
                          loading="lazy"
                          className="absolute inset-0 w-full h-full object-cover opacity-60 group-hover:opacity-75 transition"
                        />
                      )}
                      <div className="relative z-10 w-16 h-16 rounded-full bg-red-600 group-hover:bg-red-500 flex items-center justify-center shadow-2xl transition transform group-hover:scale-110">
                        <Play className="w-7 h-7 text-white fill-white mr-0.5" />
                      </div>
                      <span className="relative z-10 px-4 py-1.5 rounded-full bg-slate-900/80 text-amber-200 text-xs font-bold border border-amber-500/30">
                        اضغط لتشغيل الفيديو
                      </span>
                    </button>
                  ) : embedInfo.type === 'video' ? (
                    <video
                      src={embedInfo.src}
                      controls
                      autoPlay
                      playsInline
                      className="w-full h-full"
                    />
                  ) : (
                    <iframe
                      src={embedInfo.src}
                      title={dayData.day?.video_title || 'فيديو الكريسماس'}
                      allow="autoplay; fullscreen; picture-in-picture"
                      allowFullScreen
                      className="w-full h-full border-0"
                    />
                  )}
                </div>
              </section>
            )}

            {/* 3. QUIZ SECTION */}
            <section
              ref={quizSectionRef}
              className="bg-white rounded-3xl border border-amber-900/15 shadow-xl p-6 sm:p-8"
            >
              {dayData.status === 'assigned' && (
                <div className="text-center space-y-5 py-4">
                  <div className="relative w-20 h-20 mx-auto">
                    {/* Santa Hat on top of the gift box */}
                    <svg
                      width="48"
                      height="38"
                      viewBox="0 0 24 19"
                      className="absolute -top-6 -right-3 z-10 rotate-12 drop-shadow-md pointer-events-none"
                      aria-hidden="true"
                    >
                      <path d="M4 14 C6 5, 14 2, 20 6 L18 14 Z" fill="#dc2626" />
                      <circle cx="20.5" cy="6" r="2.5" fill="#ffffff" />
                      <rect x="2" y="13" width="18" height="4.5" rx="2.2" fill="#ffffff" stroke="#e2e8f0" strokeWidth="0.6" />
                    </svg>
                    <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-red-600 to-amber-500 flex items-center justify-center text-white shadow-lg">
                      <Gift className="w-10 h-10" />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="text-xl font-extrabold text-stone-900">هدية السؤال مقفولة 🎁</h4>
                    <p className="text-sm text-stone-600">
                      مفيش عدّاد وقت — لما تكون جاهز اضغط «ابدأ الاختبار» لفتح الهدية.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleStartQuiz}
                    disabled={startingQuiz}
                    className="px-8 py-3.5 rounded-2xl bg-gradient-to-r from-emerald-700 to-emerald-600 hover:from-emerald-800 hover:to-emerald-700 disabled:opacity-60 text-white font-extrabold text-base shadow-lg transition cursor-pointer"
                  >
                    {startingQuiz ? 'جاري فتح الهدية...' : 'ابدأ الاختبار'}
                  </button>
                </div>
              )}

              {dayData.status === 'in_progress' && activeQuestions.length > 0 && (
                <div className="space-y-8">
                  <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-3">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-bold">
                      <Sparkles className="w-3.5 h-3.5" />
                      أسئلة اليوم ({activeQuestions.length} {activeQuestions.length === 1 ? 'سؤال' : 'أسئلة'})
                    </span>
                    <span className="text-xs font-bold text-stone-500">
                      تمت الإجابة على {activeQuestions.filter(q => answers[q.id]).length} من {activeQuestions.length}
                    </span>
                  </div>

                  {activeQuestions.map((q, qIdx) => (
                    <div key={q.id} className="space-y-4 pt-2 border-b border-stone-100 pb-6 last:border-b-0 last:pb-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-red-700 bg-red-50 px-2.5 py-1 rounded-lg border border-red-200">
                          سؤال {qIdx + 1} من {activeQuestions.length}
                        </span>
                        <span className="text-xs font-bold text-amber-800">{q.points} نقطة</span>
                      </div>

                      <h4 className="text-lg sm:text-xl font-extrabold text-stone-900 leading-relaxed">
                        {q.text}
                      </h4>

                      <div className="space-y-3">
                        {q.options.map((opt) => {
                          const isSelected = answers[q.id] === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setAnswers(prev => ({ ...prev, [q.id]: opt.id }))}
                              className={`w-full text-right p-4 rounded-2xl border-2 font-bold text-sm sm:text-base transition-all cursor-pointer flex items-center justify-between gap-3 ${
                                isSelected
                                  ? 'bg-red-50 border-red-600 text-red-900 shadow-sm'
                                  : 'bg-stone-50 hover:bg-amber-50/60 border-stone-200 text-stone-800'
                              }`}
                            >
                              <span>{opt.text}</span>
                              <span className={`w-5 h-5 rounded-full border-2 shrink-0 flex items-center justify-center ${
                                isSelected ? 'border-red-600 bg-red-600' : 'border-stone-400'
                              }`}>
                                {isSelected && <span className="w-2 h-2 rounded-full bg-white" />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}

                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      disabled={!allQuestionsAnswered || finishingQuiz}
                      onClick={() => setConfirmOpen(true)}
                      className="px-8 py-3 rounded-2xl bg-red-700 hover:bg-red-800 disabled:bg-stone-300 disabled:text-stone-500 text-white font-extrabold shadow-md transition cursor-pointer disabled:cursor-not-allowed"
                    >
                      إنهاء
                    </button>
                  </div>
                </div>
              )}

              {dayData.status === 'finished' && dayData.result && (
                <div className="text-center space-y-5 py-4">
                  {dayData.result.points_awarded > 0 ? (
                    <>
                      <CheckCircle2 className="w-16 h-16 mx-auto text-emerald-600" />
                      <h4 className="text-2xl font-extrabold text-emerald-800">أحسنت! 🎉</h4>
                      {dayData.result.total_questions > 1 && (
                        <p className="text-sm font-bold text-stone-600">
                          أجبت إجابة صحيحة على {dayData.result.correct_count} من {dayData.result.total_questions} أسئلة
                        </p>
                      )}
                      <p className="text-base font-bold text-stone-700">
                        تمت إضافة <span className="text-emerald-700">{dayData.result.points_awarded} نقطة</span> إلى رصيدك!
                      </p>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-16 h-16 mx-auto text-red-600" />
                      <h4 className="text-2xl font-extrabold text-red-800">إجابة غير صحيحة</h4>
                      <p className="text-sm font-bold text-stone-600">
                        حصلت على ٠ نقاط في هذا اليوم. حظاً أوفر في الأيام القادمة!
                      </p>
                    </>
                  )}

                  {activeDayNum < 7 && (
                    <button
                      type="button"
                      onClick={() => handleSelectDay(activeDayNum + 1)}
                      className="px-6 py-3 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white font-bold shadow-md transition cursor-pointer"
                    >
                      اليوم التالي (يوم {activeDayNum + 1})
                    </button>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {/* Footer attribution note */}
        <footer className="text-center text-xs text-slate-300 pt-4">
          أجواء ٧ أيام كريسماس — كل النقاط تُضاف مباشرة إلى رصيدك في المسابقة.
        </footer>
      </div>

      {/* Bottom Floating Mute/Unmute Button for Christmas Audio (always visible) */}
      <div className="fixed bottom-4 left-4 z-50">
        {audioPlaybackError && (
          <div role="status" className="mb-2 rounded-xl bg-slate-900/95 px-3 py-2 text-xs font-bold text-amber-100 shadow-lg">
            {audioPlaybackError}
          </div>
        )}
        <button
          type="button"
          onClick={toggleMute}
          disabled={!soundUrl}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-full shadow-2xl border text-xs sm:text-sm font-extrabold transition-all active:scale-95 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${
            muted || !audioStarted || !soundUrl
              ? 'bg-slate-900/95 hover:bg-slate-800 text-slate-200 border-slate-600'
              : 'bg-red-700/95 hover:bg-red-600 text-white border-amber-400/70'
          }`}
          aria-label={!soundUrl ? 'الصوت الخلفي غير متاح' : muted || !audioStarted ? 'تشغيل الصوت الخلفي' : 'كتم الصوت الخلفي'}
        >
          {muted || !audioStarted || !soundUrl
            ? <VolumeX className="w-4 h-4 text-slate-300" />
            : <Volume2 className="w-4 h-4 text-amber-300" />}
          <span>
            {!soundUrl
              ? 'الصوت غير متاح'
              : muted || !audioStarted
                ? audioNeedsInteraction ? 'اضغط لتشغيل الصوت' : 'تشغيل الصوت'
                : 'كتم الصوت'}
          </span>
        </button>
      </div>

      {/* Confirmation Modal for Finish */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs" role="dialog" aria-modal="true">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-amber-900/15 space-y-5 text-center">
            <div className="text-3xl">🎁</div>
            <h4 className="text-lg font-extrabold text-stone-900">متأكد؟ مفيش رجوع بعد كده</h4>
            <p className="text-sm text-stone-600">
              عند التأكيد سيتم إرسال إجابتك وحساب النتيجة وإضافتها لرصيدك فوراً.
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={handleConfirmFinish}
                disabled={finishingQuiz}
                className="flex-1 py-2.5 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-60 text-white font-bold cursor-pointer"
              >
                {finishingQuiz ? 'جاري الحفظ...' : 'تأكيد وإنهاء'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                disabled={finishingQuiz}
                className="flex-1 py-2.5 rounded-xl bg-stone-200 hover:bg-stone-300 text-stone-800 font-bold cursor-pointer"
              >
                رجوع
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
