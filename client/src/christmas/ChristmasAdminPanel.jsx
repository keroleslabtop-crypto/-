import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Plus, Trash2, Upload, Power, Save } from 'lucide-react';
import { apiRequest } from '../api';

export default function ChristmasAdminPanel({ onChristmasUpdated }) {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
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
    } catch (err) {
      setMsg({ text: err.message, type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const notify = (text, type = 'success') => {
    setMsg({ text, type });
    if (onChristmasUpdated) onChristmasUpdated();
  };

  const handleToggleFeature = async () => {
    const next = !overview.christmas_enabled;
    if (!next && !window.confirm('هل أنت متأكد من إيقاف ميزة الكريسماس بالكامل؟')) return;
    try {
      await apiRequest('/christmas/admin/enabled', 'PUT', { enabled: next });
      await loadOverview();
      notify(next ? 'تم تفعيل ميزة الكريسماس' : 'تم إيقاف ميزة الكريسماس');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleToggleDayOpen = async (day) => {
    const next = !day.is_open;
    if (!next && !window.confirm(`هل أنت متأكد من قفل صفحة اليوم ${day.day_number}؟`)) return;
    try {
      await apiRequest(`/christmas/admin/days/${day.day_number}`, 'PUT', { is_open: next });
      await loadOverview();
      notify(next ? `تم فتح اليوم ${day.day_number}` : `تم قفل اليوم ${day.day_number}`);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleToggleDayAnswers = async (day) => {
    const next = !day.answers_open;
    if (!next && !window.confirm('ده هيمنع كل اللي لسه ماخلصش من الحل. متأكد؟')) return;
    try {
      await apiRequest(`/christmas/admin/days/${day.day_number}`, 'PUT', { answers_open: next });
      await loadOverview();
      notify(next ? `تم تشغيل الحل لليوم ${day.day_number}` : `تم إيقاف الحل لليوم ${day.day_number}`);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleBulkAnswers = async (answersOpen) => {
    if (!answersOpen && !window.confirm('ده هيمنع كل اللي لسه ماخلصش في السبعة أيام من الحل. متأكد؟')) return;
    try {
      await apiRequest('/christmas/admin/days/bulk-answers', 'PUT', { answers_open: answersOpen });
      await loadOverview();
      notify(answersOpen ? 'تم تشغيل الحل لكل السبعة أيام' : 'تم إيقاف الحل لكل السبعة أيام');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleSaveDayContent = async (e) => {
    e.preventDefault();
    if (!editingDay) return;
    try {
      await apiRequest(`/christmas/admin/days/${editingDay.day_number}`, 'PUT', {
        title: editingDay.title,
        subtitle: editingDay.subtitle,
        text_content: editingDay.text_content,
        video_url: editingDay.video_url,
        video_title: editingDay.video_title
      });
      setEditingDay(null);
      await loadOverview();
      notify(`تم حفظ محتوى اليوم ${editingDay.day_number}`);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleSoundUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      notify('حجم الملف يجب ألا يتجاوز ٣ ميجابايت', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await apiRequest('/christmas/admin/sound', 'POST', {
          filename: file.name,
          dataBase64: reader.result
        });
        await loadOverview();
        notify('تم رفع الملف الصوتي بنجاح');
      } catch (err) {
        notify(err.message, 'error');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDeleteSound = async () => {
    try {
      await apiRequest('/christmas/admin/sound', 'DELETE');
      await loadOverview();
      notify('تم حذف الصوت');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleAddQuestion = async (e) => {
    e.preventDefault();
    try {
      const ids = ['a', 'b', 'c', 'd'];
      await apiRequest('/christmas/admin/questions', 'POST', {
        day_number: Number(qDayNumber),
        text: qText,
        options: qOpts.map((t, i) => ({ id: ids[i], text: t })),
        correct_option_id: qCorrect,
        points: Number(qPoints) || 10,
        is_active: true
      });
      setQText('');
      setQOpts(['', '', '', '']);
      setQCorrect('a');
      await loadOverview();
      notify('تمت إضافة السؤال بنجاح');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleDeleteQuestion = async (id) => {
    try {
      const res = await apiRequest(`/christmas/admin/questions/${id}`, 'DELETE');
      await loadOverview();
      notify(res.message);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  if (loading || !overview) {
    return <div className="p-8 text-center text-stone-500 font-bold">جاري تحميل إعدادات الكريسماس...</div>;
  }

  return (
    <div className="space-y-6">
      {msg.text && (
        <div className={`p-3 rounded-xl text-sm font-bold border ${
          msg.type === 'error' ? 'bg-red-50 text-red-700 border-red-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
        }`}>
          {msg.text}
        </div>
      )}

      {/* Warning if active questions < 7 */}
      {overview.active_questions_count < 7 && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-sm font-bold flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
          <span>تحذير: عدد الأسئلة النشطة حالياً ({overview.active_questions_count}) أقل من ٧ أسئلة!</span>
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
              <Save className="w-4 h-4" /> حفظ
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
            رفع ملف صوتي
            <input type="file" accept=".mp3,.ogg,audio/mpeg,audio/ogg" onChange={handleSoundUpload} className="hidden" />
          </label>
          {overview.sound_url && (
            <>
              <audio src={overview.sound_url} controls className="h-9" />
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
            بنك أسئلة الكريسماس ({overview.active_questions_count} سؤال نشط)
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
