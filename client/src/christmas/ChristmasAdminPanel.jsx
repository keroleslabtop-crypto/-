import React, { useEffect, useState } from 'react';
import { AlertTriangle, Plus, Trash2, Upload, Power, Save } from 'lucide-react';
import { apiRequest } from '../api';

export default function ChristmasAdminPanel({ onChristmasUpdated }) {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [soundDraft, setSoundDraft] = useState(null);
  const [msg, setMsg] = useState({ text: '', type: '' });

  // Edit day content modal/inline
  const [editingDay, setEditingDay] = useState(null);

  // Add question form
  const [qDayNumber, setQDayNumber] = useState(1);
  const [filterDay, setFilterDay] = useState('all');
  const [qText, setQText] = useState('');
  const [qOpts, setQOpts] = useState(['', '', '', '']);
  const [qCorrect, setQCorrect] = useState('a');
  const [qPoints, setQPoints] = useState(10);

  const loadOverview = async () => {
    setLoading(true);
    try {
      const data = await apiRequest('/christmas/admin/overview');
      setOverview(data);
      return data;
    } catch (err) {
      setMsg({ text: err.message, type: 'error' });
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const notify = (text, type = 'success') => {
    setMsg({ text, type });
    if (type === 'success' && onChristmasUpdated) onChristmasUpdated();
  };

  const handleToggleFeature = async () => {
    const next = !overview.christmas_enabled;
    if (!next && !window.confirm('هل أنت متأكد من إيقاف ميزة الكريسماس بالكامل؟')) return;
    setOverview(current => ({ ...current, christmas_enabled: next }));
    setDirty(true);
  };

  const handleToggleDayOpen = async (day) => {
    const next = !day.is_open;
    if (!next && !window.confirm(`هل أنت متأكد من قفل صفحة اليوم ${day.day_number}؟`)) return;
    setOverview(current => ({
      ...current,
      days: current.days.map(item => item.day_number === day.day_number ? { ...item, is_open: next } : item)
    }));
    setDirty(true);
  };

  const handleToggleDayAnswers = async (day) => {
    const next = !day.answers_open;
    if (!next && !window.confirm('ده هيمنع كل اللي لسه ماخلصش من الحل. متأكد؟')) return;
    setOverview(current => ({
      ...current,
      days: current.days.map(item => item.day_number === day.day_number ? { ...item, answers_open: next } : item)
    }));
    setDirty(true);
  };

  const handleBulkAnswers = async (answersOpen) => {
    if (!answersOpen && !window.confirm('ده هيمنع كل اللي لسه ماخلصش في السبعة أيام من الحل. متأكد؟')) return;
    setOverview(current => ({
      ...current,
      days: current.days.map(day => ({ ...day, answers_open: answersOpen }))
    }));
    setDirty(true);
  };

  const handleSaveDayContent = async (e) => {
    e.preventDefault();
    if (!editingDay) return;
    setOverview(current => ({
      ...current,
      days: current.days.map(day => day.day_number === editingDay.day_number
        ? { ...day, ...editingDay }
        : day)
    }));
    setEditingDay(null);
    setDirty(true);
    setMsg({ text: 'تم تسجيل التعديل مؤقتاً. اضغط «حفظ كل التعديلات» لحفظه في سوبابيز.', type: 'success' });
  };

  const handleSoundUpload = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      notify('حجم الملف يجب ألا يتجاوز ٣ ميجابايت', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') {
        notify('تعذر قراءة الملف الصوتي', 'error');
        return;
      }
      setSoundDraft({ action: 'upload', filename: file.name, dataBase64: reader.result });
      setMsg({ text: 'الملف جاهز. اضغط «حفظ كل التعديلات» لرفعه وحفظه.', type: 'success' });
    };
    reader.onerror = () => notify('تعذر قراءة الملف الصوتي', 'error');
    reader.readAsDataURL(file);
  };

  const handleDeleteSound = async () => {
    if (!window.confirm('هل تريد حذف الصوت الخلفي عند حفظ التعديلات؟')) return;
    setSoundDraft({ action: 'delete' });
    setMsg({ text: 'سيتم حذف الصوت عند الضغط على «حفظ كل التعديلات».', type: 'success' });
  };

  const handleAddQuestion = async (e) => {
    e.preventDefault();
    const ids = ['a', 'b', 'c', 'd'];
    const question = {
      id: `draft-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      day_number: Number(qDayNumber),
      text: qText.trim(),
      options: qOpts.map((text, index) => ({ id: ids[index], text: text.trim() })),
      correct_option_id: qCorrect,
      points: Number(qPoints) || 10,
      is_active: true
    };
    setOverview(current => ({ ...current, questions: [question, ...current.questions] }));
    setQText('');
    setQOpts(['', '', '', '']);
    setQCorrect('a');
    setDirty(true);
  };

  const handleDeleteQuestion = async (id) => {
    setOverview(current => ({
      ...current,
      questions: current.questions.filter(question => question.id !== id)
    }));
    setDirty(true);
  };

  const handleSaveAll = async () => {
    if (!overview || saving) return;
    const days = overview.days.map(day => {
      const currentDay = editingDay?.day_number === day.day_number ? { ...day, ...editingDay } : day;
      return {
        day_number: currentDay.day_number,
        title: currentDay.title,
        subtitle: currentDay.subtitle || '',
        text_content: currentDay.text_content,
        video_url: currentDay.video_url || '',
        video_title: currentDay.video_title || '',
        is_open: Boolean(currentDay.is_open),
        answers_open: Boolean(currentDay.answers_open)
      };
    });
    const config = {
      christmas_enabled: Boolean(overview.christmas_enabled),
      days,
      questions: overview.questions.map(question => ({
        id: question.id,
        day_number: question.day_number ?? null,
        text: question.text,
        options: question.options,
        correct_option_id: question.correct_option_id,
        points: Number(question.points),
        is_active: Boolean(question.is_active)
      }))
    };

    setSaving(true);
    try {
      const saveResult = await apiRequest('/christmas/admin/settings', 'PUT', { config });
      setDirty(false);

      try {
        if (soundDraft?.action === 'upload') {
          await apiRequest('/christmas/admin/sound', 'POST', {
            filename: soundDraft.filename,
            dataBase64: soundDraft.dataBase64
          });
        } else if (soundDraft?.action === 'delete') {
          await apiRequest('/christmas/admin/sound', 'DELETE');
        }
      } catch (soundError) {
        await loadOverview();
        notify(`تم حفظ الإعدادات، لكن تعذر حفظ تغيير الصوت: ${soundError.message}`, 'error');
        return;
      }

      const refreshed = await loadOverview();
      if (!refreshed) {
        setDirty(true);
        throw new Error('تم الحفظ لكن تعذر إعادة تحميل الإعدادات. حدّث الصفحة للتحقق منها.');
      }
      setEditingDay(null);
      setSoundDraft(null);
      setDirty(false);
      notify(
        saveResult.config_storage === 'supabase'
          ? 'تم حفظ كل تعديلات الكريسماس في سوبابيز'
          : 'تم الحفظ محلياً فقط؛ هذا التشغيل غير مرتبط بسوبابيز',
        saveResult.config_storage === 'supabase' ? 'success' : 'error'
      );
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const activeQuestionCount = overview?.questions?.filter(question => question.is_active).length || 0;
  const hasUnsavedChanges = dirty || Boolean(soundDraft) || Boolean(editingDay);

  if (loading) {
    return <div className="p-8 text-center text-stone-500 font-bold">جاري تحميل إعدادات الكريسماس...</div>;
  }
  if (!overview) {
    return (
      <div className="p-8 text-center text-red-700 font-bold space-y-3">
        <div>{msg.text || 'تعذر تحميل إعدادات الكريسماس'}</div>
        <button type="button" onClick={loadOverview} className="px-4 py-2 rounded-xl bg-stone-800 text-white text-sm cursor-pointer">
          إعادة المحاولة
        </button>
      </div>
    );
  }

  return (
    <div className={`space-y-6 ${saving ? 'pointer-events-none opacity-70' : ''}`} aria-busy={saving}>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4">
        <div className="text-sm font-bold text-red-950">
          {overview.config_storage === 'unavailable'
            ? 'جدول إعدادات الكريسماس غير موجود في سوبابيز. شغّل ملف الترحيل قبل الحفظ.'
            : hasUnsavedChanges
              ? `لديك تعديلات غير محفوظة. اضغط حفظ لتخزينها في ${overview.config_storage === 'supabase' ? 'سوبابيز' : 'قاعدة البيانات المحلية'}.`
              : overview.config_storage === 'supabase'
                ? 'كل تعديلات الكريسماس تُحفظ في سوبابيز عند الضغط على زر الحفظ.'
                : 'الإعدادات محفوظة محلياً فقط في هذا التشغيل، وليست محفوظة في سوبابيز.'}
        </div>
        <button
          type="button"
          onClick={handleSaveAll}
          disabled={!hasUnsavedChanges || saving}
          className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-extrabold flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Save className="w-4 h-4" />
          {saving ? 'جاري الحفظ...' : 'حفظ كل التعديلات'}
        </button>
      </div>

      {msg.text && (
        <div className={`p-3 rounded-xl text-sm font-bold border ${
          msg.type === 'error' ? 'bg-red-50 text-red-700 border-red-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
        }`}>
          {msg.text}
        </div>
      )}

      {/* Warning if active questions < 7 */}
      {activeQuestionCount < 7 && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-sm font-bold flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
          <span>تحذير: عدد الأسئلة النشطة حالياً ({activeQuestionCount}) أقل من ٧ أسئلة!</span>
        </div>
      )}

      {/* Global Kill Switch & Bulk Controls */}
      <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleFeature}
            className={`px-4 py-2 rounded-xl font-bold text-xs sm:text-sm flex items-center gap-1.5 cursor-pointer ${
              overview.christmas_enabled
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                : 'bg-red-600 hover:bg-red-700 text-white'
            }`}
          >
            <Power className="w-4 h-4" />
            ميزة الكريسماس: {overview.christmas_enabled ? 'شغالة (ON)' : 'متوقفة (OFF)'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleBulkAnswers(true)}
            className="px-3 py-2 rounded-xl bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-xs font-bold cursor-pointer"
          >
            تشغيل الحل لكل السبعة أيام
          </button>
          <button
            type="button"
            onClick={() => handleBulkAnswers(false)}
            className="px-3 py-2 rounded-xl bg-red-100 hover:bg-red-200 text-red-900 text-xs font-bold cursor-pointer"
          >
            إيقاف الحل لكل السبعة أيام
          </button>
        </div>
      </div>

      {/* 7 Days Controls */}
      <div className="space-y-3">
        <h4 className="font-extrabold text-stone-800 text-base">التحكم في الأيام السبعة</h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {overview.days.map((d) => (
            <div key={d.day_number} className="p-4 rounded-2xl border border-stone-200 bg-white space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-extrabold text-stone-900 text-sm">يوم {d.day_number}: {d.title}</div>
                  <div className="text-xs text-stone-500 mt-0.5">
                    لف: {d.spun_count} | بدأ: {d.started_count} | أنهى: {d.finished_count}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingDay({ ...d })}
                  className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold cursor-pointer"
                >
                  تعديل المحتوى
                </button>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleDayOpen(d)}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                    d.is_open ? 'bg-emerald-600 text-white' : 'bg-stone-200 text-stone-700'
                  }`}
                >
                  الصفحة: {d.is_open ? 'مفتوحة' : 'مقفولة'}
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleDayAnswers(d)}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                    d.answers_open ? 'bg-amber-600 text-white' : 'bg-red-600 text-white'
                  }`}
                >
                  الحل: {d.answers_open ? 'أون' : 'أوف'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Edit Day Content Form */}
      {editingDay && (
        <form onSubmit={handleSaveDayContent} className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-3">
          <h5 className="font-extrabold text-sm text-amber-950">تعديل محتوى اليوم {editingDay.day_number}</h5>
          <input
            type="text"
            value={editingDay.title}
            onChange={e => setEditingDay({ ...editingDay, title: e.target.value })}
            placeholder="عنوان اليوم"
            className="w-full p-2.5 rounded-xl border border-amber-300 bg-white text-sm"
            required
          />
          <input
            type="text"
            value={editingDay.subtitle || ''}
            onChange={e => setEditingDay({ ...editingDay, subtitle: e.target.value })}
            placeholder="العنوان الفرعي"
            className="w-full p-2.5 rounded-xl border border-amber-300 bg-white text-sm"
          />
          <textarea
            rows={4}
            value={editingDay.text_content}
            onChange={e => setEditingDay({ ...editingDay, text_content: e.target.value })}
            placeholder="نص الآيات"
            className="w-full p-2.5 rounded-xl border border-amber-300 bg-white text-sm"
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={editingDay.video_url || ''}
              onChange={e => setEditingDay({ ...editingDay, video_url: e.target.value })}
              placeholder="رابط الفيديو (YouTube / Vimeo)"
              className="w-full p-2.5 rounded-xl border border-amber-300 bg-white text-sm"
            />
            <input
              type="text"
              value={editingDay.video_title || ''}
              onChange={e => setEditingDay({ ...editingDay, video_title: e.target.value })}
              placeholder="عنوان الفيديو"
              className="w-full p-2.5 rounded-xl border border-amber-300 bg-white text-sm"
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer">
              <Save className="w-4 h-4" /> اعتماد التعديل
            </button>
            <button type="button" onClick={() => setEditingDay(null)} className="px-4 py-2 rounded-xl bg-stone-200 text-stone-700 text-xs font-bold cursor-pointer">
              إلغاء
            </button>
          </div>
        </form>
      )}

      {/* Sound Upload */}
      <div className="p-4 rounded-2xl border border-stone-200 bg-white space-y-3">
        <h4 className="font-extrabold text-stone-800 text-sm">الصوت الخلفي للسبعة أيام (mp3 / ogg بحد أقصى ٣ ميجا)</h4>
        <div className="flex flex-wrap items-center gap-3">
          <label className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-4 h-4" />
            {soundDraft?.action === 'upload' ? 'تغيير الملف الصوتي المحدد' : 'اختيار ملف صوتي'}
            <input type="file" accept=".mp3,.ogg,audio/mpeg,audio/ogg" onChange={handleSoundUpload} className="hidden" />
          </label>
          {soundDraft?.action === 'upload' && (
            <span className="text-xs font-bold text-amber-800">ملف جديد جاهز للحفظ</span>
          )}
          {soundDraft?.action === 'delete' && (
            <span className="text-xs font-bold text-red-700">سيُحذف الصوت عند الحفظ</span>
          )}
          {overview.sound_url && soundDraft?.action !== 'delete' && (
            <>
              {soundDraft?.action !== 'upload' && <audio src={overview.sound_url} controls className="h-9" />}
              <button
                type="button"
                onClick={handleDeleteSound}
                className="px-3 py-2 rounded-xl bg-red-100 hover:bg-red-200 text-red-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" /> حذف الصوت
              </button>
            </>
          )}
        </div>
      </div>

      {/* Questions Bank */}
      <div className="p-4 rounded-2xl border border-stone-200 bg-white space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-extrabold text-stone-800 text-sm">
            بنك أسئلة الكريسماس ({activeQuestionCount} سؤال نشط)
          </h4>
          <select
            value={filterDay}
            onChange={e => setFilterDay(e.target.value)}
            className="p-1.5 rounded-lg border border-stone-300 bg-stone-50 text-xs font-bold"
          >
            <option value="all">كل الأيام</option>
            {[1, 2, 3, 4, 5, 6, 7].map(n => (
              <option key={n} value={String(n)}>أسئلة اليوم {n}</option>
            ))}
          </select>
        </div>

        <form onSubmit={handleAddQuestion} className="space-y-2.5 bg-stone-50 p-3 rounded-xl border border-stone-200">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-bold text-stone-700">إضافة سؤال لليوم:</label>
            <select
              value={qDayNumber}
              onChange={e => setQDayNumber(Number(e.target.value))}
              className="p-1.5 rounded-lg border border-stone-300 bg-white text-xs font-bold"
            >
              {[1, 2, 3, 4, 5, 6, 7].map(n => (
                <option key={n} value={n}>اليوم {n}</option>
              ))}
            </select>
          </div>
          <input
            type="text"
            value={qText}
            onChange={e => setQText(e.target.value)}
            placeholder="نص السؤال الجديد..."
            className="w-full p-2 rounded-lg border border-stone-300 bg-white text-sm"
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {['أ', 'ب', 'ج', 'د'].map((label, idx) => (
              <input
                key={label}
                type="text"
                value={qOpts[idx]}
                onChange={e => {
                  const next = [...qOpts];
                  next[idx] = e.target.value;
                  setQOpts(next);
                }}
                placeholder={`الاختيار ${label}`}
                className="w-full p-2 rounded-lg border border-stone-300 bg-white text-sm"
                required
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={qCorrect}
              onChange={e => setQCorrect(e.target.value)}
              className="p-2 rounded-lg border border-stone-300 bg-white text-xs font-bold"
            >
              <option value="a">الإجابة الصحيحة: أ</option>
              <option value="b">الإجابة الصحيحة: ب</option>
              <option value="c">الإجابة الصحيحة: ج</option>
              <option value="d">الإجابة الصحيحة: د</option>
            </select>
            <input
              type="number"
              min="1"
              value={qPoints}
              onChange={e => setQPoints(e.target.value)}
              className="w-24 p-2 rounded-lg border border-stone-300 bg-white text-xs font-bold"
              placeholder="النقاط"
            />
            <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer">
              <Plus className="w-4 h-4" /> إضافة سؤال
            </button>
          </div>
        </form>

        <div className="space-y-2 max-h-64 overflow-y-auto">
          {overview.questions
            .filter(q => filterDay === 'all' || String(q.day_number) === filterDay)
            .map((q) => (
            <div key={q.id} className="p-3 rounded-xl border border-stone-200 flex items-center justify-between gap-2 text-xs">
              <div>
                <div className="font-bold text-stone-800">
                  <span className="inline-block px-1.5 py-0.5 rounded bg-red-100 text-red-800 ml-1.5">
                    {q.day_number ? `يوم ${q.day_number}` : 'عام'}
                  </span>
                  {q.text}
                </div>
                <div className="text-stone-500 mt-0.5">
                  النقاط: {q.points} | الحالة: {q.is_active ? 'نشط' : 'معطل'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleDeleteQuestion(q.id)}
                className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                title="حذف / تعطيل"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Admin Log */}
      {overview.logs?.length > 0 && (
        <div className="p-4 rounded-2xl border border-stone-200 bg-white space-y-2">
          <h4 className="font-extrabold text-stone-800 text-sm">سجل تغييرات الأدمن</h4>
          <div className="max-h-40 overflow-y-auto space-y-1 text-xs text-stone-600">
            {overview.logs.map((l) => (
              <div key={l.id} className="flex justify-between gap-2 border-b border-stone-100 py-1">
                <span><strong>{l.admin_username}</strong>: {l.action}</span>
                <span className="text-stone-400 shrink-0">{l.created_at}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
