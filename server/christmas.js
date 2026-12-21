const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const UPLOAD_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'christmas-uploads')
  : path.join(__dirname, 'uploads', 'christmas');
const MAX_SOUND_BYTES = 3 * 1024 * 1024; // 3MB
const SOUND_BUCKET = process.env.SUPABASE_VIDEO_BUCKET || 'videos';
const SOUND_OBJECT_PATH = 'christmas-sound/background';

function ensureUploadDir() {
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
}

function noStore(res) {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
}

// Simple in-memory rate limiter: max 10 requests per minute per user for spin/start/finish
const rateBuckets = new Map();
function checkRateLimit(userId, action) {
  const key = `${userId}:${action}`;
  const now = Date.now();
  const windowMs = 60 * 1000;
  const timestamps = (rateBuckets.get(key) || []).filter(t => now - t < windowMs);
  if (timestamps.length >= 10) {
    return false;
  }
  timestamps.push(now);
  rateBuckets.set(key, timestamps);
  return true;
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function verifyAudioMagicBytes(buffer, ext) {
  if (!buffer || buffer.length < 4) return false;
  if (ext === 'ogg') {
    return buffer[0] === 0x4F && buffer[1] === 0x67 && buffer[2] === 0x67 && buffer[3] === 0x53; // OggS
  }
  if (ext === 'mp3') {
    const isId3 = buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33; // ID3
    const isMpegSync = buffer[0] === 0xFF && (buffer[1] & 0xE0) === 0xE0;
    return isId3 || isMpegSync;
  }
  return false;
}

function registerChristmasRoutes(app, { db, supabase, requireAuth, requireAdmin, getLocalUserId }) {
  ensureUploadDir();

  // Serve uploaded audio safely from a non-executable directory
  app.use('/uploads/christmas', (req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  }, express.static(UPLOAD_DIR, {
    maxAge: '365d',
    index: false,
    dotfiles: 'ignore'
  }));

  function ensureLocalUser(user) {
    let localId = getLocalUserId(user);
    if (localId) return localId;
    if (!user?.username) return null;
    try {
      const info = db.prepare(`
        INSERT OR IGNORE INTO users (username, full_name, church, phone, password_hash, role)
        VALUES (?, ?, ?, '', 'synced', ?)
      `).run(user.username, user.full_name || user.username, user.church || '', user.role || 'contestant');
      localId = getLocalUserId(user) || info.lastInsertRowid;
      db.prepare(`
        INSERT OR IGNORE INTO user_progress (user_id, last_chapter_id, total_score, total_time_seconds, completed_chapters_count)
        VALUES (?, 1, 0, 0, 0)
      `).run(localId);
      return localId;
    } catch (e) {
      return getLocalUserId(user);
    }
  }

  function getSetting(key, fallback = '') {
    const row = db.prepare('SELECT setting_value FROM app_settings WHERE setting_key = ?').get(key);
    return row ? row.setting_value : fallback;
  }

  function setSetting(key, value) {
    db.prepare('INSERT OR REPLACE INTO app_settings (setting_key, setting_value) VALUES (?, ?)').run(key, String(value));
  }

  function rewardForWheelSlot(slot, username) {
    const name = String(username || 'بطلنا').trim() || 'بطلنا';
    switch (slot) {
      case 0:
        return { reward_type: 'bonus', reward_message: `مبروك يا ${name} بابا نويل جابلك bonus 10\nمتنساش تاخدها اسكرين شوت`, bonus_amount: 10 };
      case 1:
        return { reward_type: 'unlock_day', reward_message: `مبروك يا ${name} بابا نويل هيخليك تفتح يوم كان فايتك\nمتنساش تاخدها اسكرين شوت`, unlock_day_number: null };
      case 2:
        return { reward_type: 'try_again', reward_message: 'متزعلش بابا نويل مجبلكش حاجه النهارده حاول بكره تانى' };
      case 3:
        return { reward_type: 'bonus', reward_message: `مبروك يا ${name} بابا نويل جابلك bonus 10\nمتنساش تاخدها اسكرين شوت`, bonus_amount: 10 };
      case 4:
        return { reward_type: 'recharge', reward_message: `مبروك يا ${name} بابا نويل هيشحن رصيد موبايلك ب 10\nمتنساش تاخدها اسكرين شوت`, recharge_amount: 10 };
      case 5:
        return { reward_type: 'try_again', reward_message: 'متزعلش بابا نويل مجبلكش حاجه النهارده حاول بكره تانى' };
      case 6:
        return { reward_type: 'event', reward_message: 'مستنينكم في الحفلة يوم 30/12' };
      default:
        return { reward_type: 'try_again', reward_message: 'متزعلش بابا نويل مجبلكش حاجه النهارده حاول بكره تانى' };
    }
  }

  function getLocalWheelResult(localUserId, dayNumber) {
    return db.prepare(`
      SELECT * FROM christmas_wheel_results
      WHERE user_id = ? AND day_number = ?
    `).get(localUserId, dayNumber) || null;
  }

  function parseJsonValue(value, fallback = null) {
    if (value === null || value === undefined) return fallback;
    return typeof value === 'string' ? JSON.parse(value) : value;
  }

  function toJsonText(value, fallback = null) {
    if (value === null || value === undefined) return fallback;
    return typeof value === 'string' ? value : JSON.stringify(value);
  }

  function syncLocalChristmasQuestion(localUserId, remoteQuestion) {
    const existing = db.prepare(`
      SELECT * FROM christmas_user_questions WHERE user_id = ? AND day_number = ?
    `).get(localUserId, remoteQuestion.day_number);
    const statusRank = { assigned: 0, in_progress: 1, finished: 2 };
    if (existing && statusRank[existing.status] > statusRank[remoteQuestion.status]) {
      return existing;
    }

    db.prepare(`
      INSERT INTO christmas_user_questions (
        user_id, day_number, question_id, wheel_slot, status, options_order,
        questions_data_json, assigned_at, started_at, finished_at,
        selected_option_id, is_correct, points_awarded
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, day_number) DO UPDATE SET
        question_id = excluded.question_id,
        wheel_slot = excluded.wheel_slot,
        status = excluded.status,
        options_order = excluded.options_order,
        questions_data_json = excluded.questions_data_json,
        assigned_at = excluded.assigned_at,
        started_at = excluded.started_at,
        finished_at = excluded.finished_at,
        selected_option_id = excluded.selected_option_id,
        is_correct = excluded.is_correct,
        points_awarded = excluded.points_awarded
    `).run(
      localUserId,
      remoteQuestion.day_number,
      remoteQuestion.question_id,
      remoteQuestion.wheel_slot,
      remoteQuestion.status,
      toJsonText(remoteQuestion.options_order),
      toJsonText(remoteQuestion.questions_data_json, '{}'),
      remoteQuestion.assigned_at,
      remoteQuestion.started_at,
      remoteQuestion.finished_at,
      remoteQuestion.selected_option_id,
      remoteQuestion.is_correct === null || remoteQuestion.is_correct === undefined
        ? null
        : (remoteQuestion.is_correct ? 1 : 0),
      remoteQuestion.points_awarded || 0
    );

    return db.prepare(`
      SELECT * FROM christmas_user_questions WHERE user_id = ? AND day_number = ?
    `).get(localUserId, remoteQuestion.day_number);
  }

  async function restoreSupabaseChristmasQuestion(userId, localUserId, dayNumber) {
    if (!supabase) {
      return db.prepare(`
        SELECT * FROM christmas_user_questions WHERE user_id = ? AND day_number = ?
      `).get(localUserId, dayNumber) || null;
    }

    const { data, error } = await supabase
      .from('christmas_user_questions')
      .select('*')
      .eq('user_id', userId)
      .eq('day_number', dayNumber)
      .maybeSingle();
    if (error) throw error;
    return data ? syncLocalChristmasQuestion(localUserId, data) : null;
  }

  async function saveSupabaseChristmasQuestion(userId, question) {
    if (!supabase || !question) return;
    const { error } = await supabase.from('christmas_user_questions').upsert({
      user_id: userId,
      day_number: question.day_number,
      question_id: question.question_id,
      wheel_slot: question.wheel_slot,
      status: question.status,
      options_order: parseJsonValue(question.options_order),
      questions_data_json: parseJsonValue(question.questions_data_json, {}),
      assigned_at: question.assigned_at,
      started_at: question.started_at,
      finished_at: question.finished_at,
      selected_option_id: question.selected_option_id,
      is_correct: question.is_correct === null || question.is_correct === undefined
        ? null
        : Boolean(question.is_correct),
      points_awarded: question.points_awarded || 0
    }, { onConflict: 'user_id,day_number' });
    if (error) throw error;
  }

  async function recalculateSupabaseTotalScore(userId) {
    const [attemptResult, christmasResult] = await Promise.all([
      supabase.from('quiz_attempts').select('score').eq('user_id', userId),
      supabase.from('christmas_user_questions')
        .select('points_awarded')
        .eq('user_id', userId)
        .eq('status', 'finished')
    ]);
    if (attemptResult.error) throw attemptResult.error;
    if (christmasResult.error) throw christmasResult.error;

    const chapterScore = (attemptResult.data || []).reduce((sum, attempt) => sum + Number(attempt.score || 0), 0);
    const christmasScore = (christmasResult.data || []).reduce((sum, result) => sum + Number(result.points_awarded || 0), 0);
    const totalScore = chapterScore + christmasScore;
    const { error } = await supabase.from('user_progress').upsert({
      user_id: userId,
      total_score: totalScore,
      updated_at: new Date().toISOString()
    }, { onConflict: 'user_id' });
    if (error) throw error;
    return totalScore;
  }

  async function getSupabaseWheelResult(userId, dayNumber, localUserId = userId) {
    if (!supabase) return getLocalWheelResult(localUserId, dayNumber);
    const { data, error } = await supabase
      .from('christmas_wheel_results')
      .select('*')
      .eq('user_id', userId)
      .eq('day_number', dayNumber)
      .maybeSingle();
    if (error) throw error;
    return data ? {
      user_id: data.user_id,
      day_number: data.day_number,
      wheel_slot: data.wheel_slot,
      reward_type: data.reward_type,
      reward_message: data.reward_message,
      bonus_amount: data.bonus_amount,
      unlock_day_number: data.unlock_day_number,
      recharge_amount: data.recharge_amount,
      bonus_claimed: Boolean(data.bonus_claimed),
      unlock_used: Boolean(data.unlock_used),
      question_ids: Array.isArray(data.question_ids) ? data.question_ids : []
    } : null;
  }

  function saveLocalWheelResult(localUserId, dayNumber, result) {
    db.prepare(`
      INSERT INTO christmas_wheel_results (
        user_id, day_number, wheel_slot, reward_type, reward_message,
        bonus_amount, unlock_day_number, recharge_amount,
        bonus_claimed, unlock_used
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)
      ON CONFLICT(user_id, day_number) DO UPDATE SET
        wheel_slot = excluded.wheel_slot,
        reward_type = excluded.reward_type,
        reward_message = excluded.reward_message,
        bonus_amount = excluded.bonus_amount,
        unlock_day_number = excluded.unlock_day_number,
        recharge_amount = excluded.recharge_amount
    `).run(
      localUserId,
      dayNumber,
      result.wheel_slot,
      result.reward_type,
      result.reward_message,
      result.bonus_amount || 0,
      result.unlock_day_number || null,
      result.recharge_amount || 0
    );
  }

  async function saveSupabaseWheelResult(userId, dayNumber, result) {
    if (!supabase) return null;
    const payload = {
      user_id: userId,
      day_number: dayNumber,
      wheel_slot: result.wheel_slot,
      reward_type: result.reward_type,
      reward_message: result.reward_message,
      bonus_amount: result.bonus_amount || 0,
      unlock_day_number: result.unlock_day_number || null,
      recharge_amount: result.recharge_amount || 0,
      question_ids: result.question_ids || []
    };
    let { error } = await supabase.from('christmas_wheel_results').upsert(
      payload,
      { onConflict: 'user_id,day_number', ignoreDuplicates: true }
    );
    if (error && ['PGRST204', '42703'].includes(error.code) && /question_ids/i.test(error.message || '')) {
      const { question_ids, ...legacyPayload } = payload;
      ({ error } = await supabase.from('christmas_wheel_results').upsert(
        legacyPayload,
        { onConflict: 'user_id,day_number', ignoreDuplicates: true }
      ));
    }
    if (error) throw error;
    return getSupabaseWheelResult(userId, dayNumber);
  }

  function ensureLocalQuestionForWheelResult(localUserId, dayNumber, result) {
    const existing = db.prepare(`
      SELECT * FROM christmas_user_questions WHERE user_id = ? AND day_number = ?
    `).get(localUserId, dayNumber);
    if (existing) return existing;

    let questionIds = Array.isArray(result.question_ids) ? result.question_ids : [];
    questionIds = questionIds.filter(id => db.prepare(
      'SELECT 1 FROM christmas_questions WHERE id = ? AND is_active = 1'
    ).get(id));

    if (questionIds.length === 0) {
      questionIds = db.prepare(`
        SELECT id FROM christmas_questions
        WHERE is_active = 1 AND day_number = ?
        ORDER BY id ASC
      `).all(dayNumber).map(question => question.id);
    }

    if (questionIds.length === 0) {
      questionIds = db.prepare(`
        SELECT id FROM christmas_questions
        WHERE is_active = 1 AND day_number IS NULL
          AND id NOT IN (SELECT question_id FROM christmas_user_questions WHERE user_id = ?)
        ORDER BY id ASC
      `).all(localUserId).map(question => question.id);
    }

    if (questionIds.length === 0) return null;

    const questionData = {
      question_ids: questionIds,
      wheel_slot: result.wheel_slot,
      reward_type: result.reward_type,
      reward_message: result.reward_message,
      bonus_amount: result.bonus_amount || 0,
      unlock_day_number: result.unlock_day_number || null,
      recharge_amount: result.recharge_amount || 0
    };
    db.prepare(`
      INSERT OR IGNORE INTO christmas_user_questions (
        user_id, day_number, question_id, wheel_slot, status, questions_data_json, assigned_at
      ) VALUES (?, ?, ?, ?, 'assigned', ?, CURRENT_TIMESTAMP)
    `).run(localUserId, dayNumber, questionIds[0], result.wheel_slot, JSON.stringify(questionData));

    const restored = db.prepare(`
      SELECT * FROM christmas_user_questions WHERE user_id = ? AND day_number = ?
    `).get(localUserId, dayNumber);
    if (restored) saveLocalWheelResult(localUserId, dayNumber, result);
    return restored || null;
  }

  async function isWheelUnlockActive(userId, dayNumber, localUserId = userId) {
    if (supabase) {
      const { data, error } = await supabase
        .from('christmas_wheel_results')
        .select('id')
        .eq('user_id', userId)
        .eq('unlock_day_number', dayNumber)
        .eq('unlock_used', false)
        .maybeSingle();
      if (!error) return Boolean(data);
    }
    return Boolean(db.prepare(`
      SELECT 1 FROM christmas_wheel_results
      WHERE user_id = ? AND unlock_day_number = ? AND unlock_used = 0
    `).get(localUserId, dayNumber));
  }

  function getLocalChristmasConfig() {
    const days = db.prepare(`
      SELECT d.day_number, d.title, d.subtitle, d.text_content, d.video_url, d.video_title,
             s.is_open, s.answers_open
      FROM christmas_days d
      JOIN christmas_day_settings s ON s.day_number = d.day_number
      ORDER BY d.day_number ASC
    `).all();
    const questions = db.prepare('SELECT * FROM christmas_questions ORDER BY id ASC').all().map(question => ({
      id: question.id,
      day_number: question.day_number,
      text: question.text,
      options: JSON.parse(question.options_json),
      correct_option_id: question.correct_option_id,
      points: question.points,
      is_active: Boolean(question.is_active)
    }));

    return normalizeChristmasConfig({
      christmas_enabled: isChristmasEnabled(),
      days: days.map(day => ({
        ...day,
        is_open: Boolean(day.is_open),
        answers_open: Boolean(day.answers_open)
      })),
      questions
    });
  }

  function normalizeChristmasConfig(rawConfig) {
    if (!rawConfig || typeof rawConfig !== 'object' || typeof rawConfig.christmas_enabled !== 'boolean') {
      throw new Error('إعدادات الكريسماس غير صالحة');
    }
    if (!Array.isArray(rawConfig.days) || rawConfig.days.length !== 7 || !Array.isArray(rawConfig.questions)) {
      throw new Error('يجب حفظ إعدادات الأيام السبعة وبنك الأسئلة معاً');
    }

    const daysByNumber = new Map();
    for (const rawDay of rawConfig.days) {
      const dayNumber = parseDayNumber(rawDay?.day_number);
      if (!dayNumber || daysByNumber.has(dayNumber)) throw new Error('بيانات أحد أيام الكريسماس غير صالحة');
      const title = String(rawDay.title || '').trim();
      const textContent = String(rawDay.text_content || '');
      if (!title || !textContent.trim()) throw new Error(`عنوان ونص اليوم ${dayNumber} مطلوبان`);
      if (typeof rawDay.is_open !== 'boolean' || typeof rawDay.answers_open !== 'boolean') {
        throw new Error(`إعدادات فتح اليوم ${dayNumber} غير صالحة`);
      }
      daysByNumber.set(dayNumber, {
        day_number: dayNumber,
        title,
        subtitle: String(rawDay.subtitle || '').trim(),
        text_content: textContent,
        video_url: String(rawDay.video_url || '').trim(),
        video_title: String(rawDay.video_title || '').trim(),
        is_open: rawDay.is_open,
        answers_open: rawDay.answers_open
      });
    }
    if (daysByNumber.size !== 7) throw new Error('يجب حفظ الأيام السبعة كاملة');

    const usedIds = new Set();
    const questions = rawConfig.questions.map(rawQuestion => {
      const rawId = Number(rawQuestion?.id);
      const hasProvidedId = Number.isSafeInteger(rawId) && rawId > 0;
      let id = hasProvidedId ? rawId : Date.now() * 1000 + crypto.randomInt(1000);
      if (hasProvidedId && usedIds.has(id)) throw new Error('يوجد أكثر من سؤال له نفس المعرّف');
      while (usedIds.has(id)) id += 1;
      usedIds.add(id);

      const dayNumber = rawQuestion.day_number === null || rawQuestion.day_number === undefined || rawQuestion.day_number === ''
        ? null
        : parseDayNumber(rawQuestion.day_number);
      const text = String(rawQuestion.text || '').trim();
      const options = Array.isArray(rawQuestion.options)
        ? rawQuestion.options.map((option, index) => ({
          id: String(option?.id || ['a', 'b', 'c', 'd'][index] || ''),
          text: String(option?.text || '').trim()
        }))
        : [];
      const points = Number(rawQuestion.points);
      const correctOptionId = String(rawQuestion.correct_option_id || '');

      if ((rawQuestion.day_number !== null && rawQuestion.day_number !== undefined && rawQuestion.day_number !== '' && !dayNumber)
        || !text
        || options.length !== 4
        || options.some(option => !option.id || !option.text)
        || new Set(options.map(option => option.id)).size !== 4
        || !options.some(option => option.id === correctOptionId)
        || !Number.isInteger(points)
        || points < 1) {
        throw new Error('بيانات أحد أسئلة الكريسماس غير صالحة');
      }

      return {
        id,
        day_number: dayNumber,
        text,
        options,
        correct_option_id: correctOptionId,
        points,
        is_active: rawQuestion.is_active !== false
      };
    });

    if (new Set(questions.map(question => question.id)).size !== questions.length) {
      throw new Error('يوجد أكثر من سؤال له نفس المعرّف');
    }

    return {
      christmas_enabled: rawConfig.christmas_enabled,
      days: [...daysByNumber.values()].sort((a, b) => a.day_number - b.day_number),
      questions
    };
  }

  function keepQuestionsUsedByContestants(config) {
    const includedIds = new Set(config.questions.map(question => question.id));
    const existingQuestions = db.prepare('SELECT * FROM christmas_questions').all();
    for (const question of existingQuestions) {
      if (includedIds.has(question.id)) continue;
      const usage = db.prepare('SELECT COUNT(*) AS count FROM christmas_user_questions WHERE question_id = ?').get(question.id);
      if (!usage?.count) continue;

      config.questions.push({
        id: question.id,
        day_number: question.day_number,
        text: question.text,
        options: JSON.parse(question.options_json),
        correct_option_id: question.correct_option_id,
        points: question.points,
        is_active: false
      });
      includedIds.add(question.id);
    }
    return config;
  }

  function applyChristmasConfigToLocalDb(config) {
    const requestedIds = new Set(config.questions.map(question => question.id));
    const apply = db.transaction(() => {
      setSetting('christmas_enabled', config.christmas_enabled ? 'true' : 'false');

      const upsertDay = db.prepare(`
        INSERT INTO christmas_days (day_number, title, subtitle, text_content, video_url, video_title, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(day_number) DO UPDATE SET
          title = excluded.title,
          subtitle = excluded.subtitle,
          text_content = excluded.text_content,
          video_url = excluded.video_url,
          video_title = excluded.video_title,
          updated_at = CURRENT_TIMESTAMP
      `);
      const upsertDaySettings = db.prepare(`
        INSERT INTO christmas_day_settings (day_number, is_open, answers_open, updated_at)
        VALUES (?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(day_number) DO UPDATE SET
          is_open = excluded.is_open,
          answers_open = excluded.answers_open,
          updated_at = CURRENT_TIMESTAMP
      `);
      for (const day of config.days) {
        upsertDay.run(day.day_number, day.title, day.subtitle, day.text_content, day.video_url, day.video_title);
        upsertDaySettings.run(day.day_number, day.is_open ? 1 : 0, day.answers_open ? 1 : 0);
      }

      const removeQuestion = db.prepare('DELETE FROM christmas_questions WHERE id = ?');
      const disableQuestion = db.prepare('UPDATE christmas_questions SET is_active = 0 WHERE id = ?');
      for (const question of db.prepare('SELECT id FROM christmas_questions').all()) {
        if (requestedIds.has(question.id)) continue;
        const usage = db.prepare('SELECT COUNT(*) AS count FROM christmas_user_questions WHERE question_id = ?').get(question.id);
        if (usage?.count) disableQuestion.run(question.id);
        else removeQuestion.run(question.id);
      }

      const upsertQuestion = db.prepare(`
        INSERT INTO christmas_questions (id, day_number, text, options_json, correct_option_id, points, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          day_number = excluded.day_number,
          text = excluded.text,
          options_json = excluded.options_json,
          correct_option_id = excluded.correct_option_id,
          points = excluded.points,
          is_active = excluded.is_active
      `);
      for (const question of config.questions) {
        upsertQuestion.run(
          question.id,
          question.day_number,
          question.text,
          JSON.stringify(question.options),
          question.correct_option_id,
          question.points,
          question.is_active ? 1 : 0
        );
      }
    });
    apply();
  }

  function christmasConfigStorageError(error) {
    if (['PGRST205', '42P01'].includes(error?.code)) {
      return 'جدول إعدادات الكريسماس غير موجود في Supabase. شغّل supabase_migrations/20261219_christmas_admin_config.sql في SQL Editor ثم أعد المحاولة.';
    }
    if (error?.code === '42501') {
      return 'لا توجد صلاحية لحفظ إعدادات الكريسماس. تأكد من ضبط SUPABASE_SERVICE_ROLE_KEY في Vercel.';
    }
    if (error?.code === 'CHRISTMAS_STORE_UNCONFIGURED') {
      return 'قاعدة البيانات الدائمة غير مضبوطة على Vercel. أضف إعدادات Supabase إلى Environment Variables.';
    }
    return null;
  }

  let appliedConfigVersion = null;
  async function storeChristmasConfig(config) {
    if (process.env.VERCEL && !supabase) {
      const error = new Error('Persistent Christmas storage is not configured.');
      error.code = 'CHRISTMAS_STORE_UNCONFIGURED';
      throw error;
    }
    let updatedAt = null;
    if (supabase) {
      updatedAt = new Date().toISOString();
      const { error } = await supabase.from('christmas_admin_config').upsert({
        id: 1,
        config_json: config,
        updated_at: updatedAt
      }, { onConflict: 'id' });
      if (error) throw error;
    }
    applyChristmasConfigToLocalDb(config);
    if (updatedAt) appliedConfigVersion = updatedAt;
  }

  app.use('/api/christmas', async (req, res, next) => {
    if (!supabase) {
      if (process.env.VERCEL) {
        const error = new Error('Persistent Christmas storage is not configured.');
        error.code = 'CHRISTMAS_STORE_UNCONFIGURED';
        return res.status(503).json({ error: christmasConfigStorageError(error) });
      }
      req.christmasConfigStorage = 'local';
      return next();
    }

    try {
      const { data, error } = await supabase
        .from('christmas_admin_config')
        .select('config_json, updated_at')
        .eq('id', 1)
        .maybeSingle();
      if (error) throw error;

      let config;
      let version;
      if (data) {
        config = normalizeChristmasConfig(data.config_json);
        version = data.updated_at || JSON.stringify(config);
      } else {
        config = getLocalChristmasConfig();
        const createdAt = new Date().toISOString();
        const { error: insertError } = await supabase.from('christmas_admin_config').insert({
          id: 1,
          config_json: config,
          updated_at: createdAt
        });
        if (insertError && insertError.code !== '23505') throw insertError;
        version = insertError ? null : createdAt;
        if (insertError) {
          const { data: latest, error: latestError } = await supabase
            .from('christmas_admin_config')
            .select('config_json, updated_at')
            .eq('id', 1)
            .single();
          if (latestError) throw latestError;
          config = normalizeChristmasConfig(latest.config_json);
          version = latest.updated_at || JSON.stringify(config);
        }
      }

      if (version !== appliedConfigVersion) {
        config = keepQuestionsUsedByContestants(config);
        applyChristmasConfigToLocalDb(config);
        appliedConfigVersion = version;
      }
      req.christmasConfigStorage = 'supabase';
      next();
    } catch (error) {
      console.error('Christmas config load error:', error);
      if (['PGRST205', '42P01'].includes(error?.code)) {
        req.christmasConfigStorage = 'unavailable';
        return next();
      }
      const storageMessage = christmasConfigStorageError(error);
      res.status(storageMessage ? 503 : 500).json({
        error: storageMessage || 'تعذر تحميل إعدادات الكريسماس من قاعدة البيانات'
      });
    }
  });

  async function getChristmasSoundUrl() {
    if (!supabase) return getSetting('christmas_sound_url', '');

    const bucket = supabase.storage.from(SOUND_BUCKET);
    const { data, error } = await bucket.list('christmas-sound', { search: 'background', limit: 1 });
    if (error) throw error;
    if (!data?.some(file => file.name === 'background')) return '';

    const publicUrl = bucket.getPublicUrl(SOUND_OBJECT_PATH).data.publicUrl;
    const file = data.find(item => item.name === 'background');
    const version = file.updated_at || file.created_at;
    return version ? `${publicUrl}?v=${encodeURIComponent(version)}` : publicUrl;
  }

  function isChristmasEnabled() {
    return getSetting('christmas_enabled', 'true') === 'true';
  }

  function logAdmin(user, action, details = {}) {
    try {
      db.prepare(`
        INSERT INTO christmas_admin_log (admin_user_id, admin_username, action, details_json)
        VALUES (?, ?, ?, ?)
      `).run(user?.id || null, user?.username || 'admin', action, JSON.stringify(details));
    } catch (e) {
      console.warn('Christmas admin log note:', e.message);
    }
  }

  function getNextPlayableDay(currentDay, userId) {
    const settings = db.prepare('SELECT day_number, is_open, answers_open FROM christmas_day_settings ORDER BY day_number ASC').all();
    const userRows = userId
      ? db.prepare('SELECT day_number, status FROM christmas_user_questions WHERE user_id = ?').all(userId)
      : [];
    const statusMap = new Map(userRows.map(r => [r.day_number, r.status]));

    // Prefer days strictly after currentDay first
    for (const s of settings) {
      if (s.day_number > currentDay && s.is_open && s.answers_open && statusMap.get(s.day_number) !== 'finished') {
        return s.day_number;
      }
    }
    // Otherwise any open+playable day other than currentDay
    for (const s of settings) {
      if (s.day_number !== currentDay && s.is_open && s.answers_open && statusMap.get(s.day_number) !== 'finished') {
        return s.day_number;
      }
    }
    return null;
  }

  function parseDayNumber(raw) {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 7) return null;
    return n;
  }

  function recalculateLocalTotalScore(localUserId) {
    const bestAttempts = db.prepare(`
      SELECT chapter_id, MAX(score) as best_score, MIN(time_spent_seconds) as best_time
      FROM quiz_attempts
      WHERE user_id = ?
      GROUP BY chapter_id
    `).all(localUserId);

    const chaptersScore = bestAttempts.reduce((sum, a) => sum + (a.best_score || 0), 0);
    const chaptersTime = bestAttempts.reduce((sum, a) => sum + (a.best_time || 0), 0);
    const completedCount = bestAttempts.length;

    const xmasRow = db.prepare(`
      SELECT COALESCE(SUM(points_awarded), 0) as xmas_score
      FROM christmas_user_questions
      WHERE user_id = ? AND status = 'finished'
    `).get(localUserId);

    const totalScore = chaptersScore + (xmasRow?.xmas_score || 0);

    db.prepare(`
      INSERT INTO user_progress (user_id, last_chapter_id, total_score, total_time_seconds, completed_chapters_count, updated_at)
      VALUES (?, 1, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(user_id) DO UPDATE SET
        total_score = excluded.total_score,
        total_time_seconds = excluded.total_time_seconds,
        completed_chapters_count = excluded.completed_chapters_count,
        updated_at = CURRENT_TIMESTAMP
    `).run(localUserId, totalScore, chaptersTime, completedCount);

    return { totalScore, chaptersScore, xmasScore: xmasRow?.xmas_score || 0 };
  }

  // Public/auth status check so Navbar knows if Christmas feature is enabled
  app.get('/api/christmas/status', async (req, res) => {
    noStore(res);
    res.json({
      christmas_enabled: isChristmasEnabled(),
      sound_url: await getChristmasSoundUrl()
    });
  });

  // GET /api/christmas/days
  app.get('/api/christmas/days', requireAuth, async (req, res) => {
    noStore(res);
    if (!isChristmasEnabled()) {
      return res.json({ christmas_enabled: false, sound_url: '', days: [] });
    }

    const soundUrl = await getChristmasSoundUrl();
    const localUserId = ensureLocalUser(req.user);
    const days = db.prepare(`
      SELECT d.day_number, d.title, d.subtitle, s.is_open, s.answers_open
      FROM christmas_days d
      JOIN christmas_day_settings s ON s.day_number = d.day_number
      ORDER BY d.day_number ASC
    `).all();

    if (supabase) {
      const { data: savedQuestions, error: savedQuestionsError } = await supabase
        .from('christmas_user_questions')
        .select('*')
        .eq('user_id', req.user.id);
      if (savedQuestionsError) throw savedQuestionsError;
      for (const question of savedQuestions || []) {
        syncLocalChristmasQuestion(localUserId, question);
      }

      const { data, error } = await supabase
        .from('christmas_wheel_results')
        .select('*')
        .eq('user_id', req.user.id);
      if (error) throw error;
      for (const result of data || []) {
        ensureLocalQuestionForWheelResult(localUserId, result.day_number, {
          ...result,
          question_ids: Array.isArray(result.question_ids) ? result.question_ids : []
        });
      }
    }

    const userRows = db.prepare(`
      SELECT day_number, status, is_correct, points_awarded
      FROM christmas_user_questions
      WHERE user_id = ?
    `).all(localUserId);
    const uMap = new Map(userRows.map(r => [r.day_number, r]));

    let unlockedDayNumbers = new Set();
    if (supabase) {
      const { data } = await supabase
        .from('christmas_wheel_results')
        .select('unlock_day_number')
        .eq('user_id', req.user.id)
        .eq('unlock_used', false)
        .not('unlock_day_number', 'is', null);
      unlockedDayNumbers = new Set((data || []).map(row => row.unlock_day_number).filter(Boolean));
    } else {
      const rows = db.prepare(`
        SELECT unlock_day_number FROM christmas_wheel_results
        WHERE user_id = ? AND unlock_used = 0 AND unlock_day_number IS NOT NULL
      `).all(localUserId);
      unlockedDayNumbers = new Set(rows.map(row => row.unlock_day_number).filter(Boolean));
    }

    res.json({
      christmas_enabled: true,
      sound_url: soundUrl,
      days: days.map(d => {
        const uq = uMap.get(d.day_number);
        const status = uq ? uq.status : 'unspun';
        const isMissed = Boolean(d.is_open && !d.answers_open && status !== 'finished');
        return {
          day_number: d.day_number,
          title: d.title,
          subtitle: d.subtitle,
          is_open: Boolean(d.is_open) || unlockedDayNumbers.has(d.day_number),
          answers_open: Boolean(d.answers_open) || unlockedDayNumbers.has(d.day_number),
          user_status: status,
          is_missed: isMissed,
          is_correct: uq && uq.status === 'finished' ? Boolean(uq.is_correct) : null,
          points_awarded: uq && uq.status === 'finished' ? uq.points_awarded : 0
        };
      })
    });
  });

  // GET /api/christmas/days/:n
  app.get('/api/christmas/days/:n', requireAuth, async (req, res) => {
    noStore(res);
    if (!isChristmasEnabled()) {
      return res.status(403).json({ error: 'ميزة أيام الكريسماس متوقفة حالياً', christmas_enabled: false });
    }

    const dayNumber = parseDayNumber(req.params.n);
    if (!dayNumber) {
      return res.status(400).json({ error: 'رقم اليوم غير صحيح (يجب أن يكون من ١ إلى ٧)' });
    }

    const localUserId = ensureLocalUser(req.user);
    await restoreSupabaseChristmasQuestion(req.user.id, localUserId, dayNumber);
    const day = db.prepare('SELECT * FROM christmas_days WHERE day_number = ?').get(dayNumber);
    const setting = db.prepare('SELECT * FROM christmas_day_settings WHERE day_number = ?').get(dayNumber);

    if (!day || !setting) {
      return res.status(404).json({ error: 'اليوم غير موجود' });
    }

    const soundUrl = await getChristmasSoundUrl();
    let wheelReward = null;
    const uqBeforeReward = db.prepare(`
      SELECT questions_data_json FROM christmas_user_questions
      WHERE user_id = ? AND day_number = ?
    `).get(localUserId, dayNumber);
    if (uqBeforeReward?.questions_data_json) {
      try {
        const qData = JSON.parse(uqBeforeReward.questions_data_json);
        wheelReward = qData.wheel_slot !== undefined ? qData : null;
      } catch {}
    }
    if (!wheelReward) {
      wheelReward = await getSupabaseWheelResult(req.user.id, dayNumber, localUserId);
    }
    if (wheelReward) {
      ensureLocalQuestionForWheelResult(localUserId, dayNumber, wheelReward);
    }

    const unlockedByWheel = await (async () => {
      if (!supabase) {
        return db.prepare(`
          SELECT 1 FROM christmas_wheel_results
          WHERE unlock_day_number = ? AND unlock_used = 0
            AND user_id = ?
        `).get(dayNumber, localUserId);
      }
      const { data } = await supabase
        .from('christmas_wheel_results')
        .select('unlock_day_number, unlock_used')
        .eq('user_id', req.user.id)
        .eq('unlock_day_number', dayNumber)
        .eq('unlock_used', false)
        .maybeSingle();
      return data;
    })();
    const isOpen = Boolean(setting.is_open) || Boolean(unlockedByWheel);
    const answersOpen = Boolean(setting.answers_open) || Boolean(unlockedByWheel);
    const nextPlayableDay = getNextPlayableDay(dayNumber, localUserId);

    // Closed day: do not leak verses, video, or question
    if (!isOpen) {
      return res.json({
        christmas_enabled: true,
        sound_url: soundUrl,
        day_number: dayNumber,
        day_open: false,
        answers_open: answersOpen,
        status: 'closed',
        next_playable_day: nextPlayableDay
      });
    }

    const uq = db.prepare(`
      SELECT * FROM christmas_user_questions
      WHERE user_id = ? AND day_number = ?
    `).get(localUserId, dayNumber);

    const status = uq ? uq.status : 'unspun';

    // Answers stopped and user hasn't finished -> "missed" screen without verses or quiz
    if (!answersOpen && status !== 'finished') {
      return res.json({
        christmas_enabled: true,
        sound_url: soundUrl,
        day_number: dayNumber,
        day_open: true,
        answers_open: false,
        status: 'missed',
        is_missed: true,
        next_playable_day: nextPlayableDay
      });
    }

    const basePayload = {
      christmas_enabled: true,
      sound_url: soundUrl,
      day_number: dayNumber,
      day_open: true,
      answers_open: answersOpen,
      status,
      wheel_reward: wheelReward,
      is_missed: false,
      next_playable_day: nextPlayableDay
    };

    if (status === 'unspun') {
      return res.json(basePayload);
    }

    // Verses & Video are visible for assigned, in_progress, finished
    basePayload.day = {
      day_number: day.day_number,
      title: day.title,
      subtitle: day.subtitle,
      text_content: day.text_content,
      video_url: day.video_url || '',
      video_title: day.video_title || ''
    };
    basePayload.wheel_slot = uq.wheel_slot;

    if (status === 'assigned') {
      // Do NOT send question text yet!
      return res.json(basePayload);
    }

    const syncDayQuestionsForUnfinishedRow = (uq) => {
      const dayQuestions = db.prepare(`
        SELECT id FROM christmas_questions
        WHERE is_active = 1 AND day_number = ?
        ORDER BY id ASC
      `).all(dayNumber);

      if (dayQuestions.length === 0) return uq;

      const dayQIds = dayQuestions.map(q => q.id);
      const qData = uq.questions_data_json ? JSON.parse(uq.questions_data_json) : {};
      const currentIds = Array.isArray(qData.question_ids) ? qData.question_ids : [uq.question_id];

      const same = currentIds.length === dayQIds.length && currentIds.every((id, i) => id === dayQIds[i]);
      if (!same) {
        const nextData = JSON.stringify({ ...qData, question_ids: dayQIds });
        db.prepare(`
          UPDATE christmas_user_questions
          SET questions_data_json = ?
          WHERE id = ? AND status IN ('assigned', 'in_progress')
        `).run(nextData, uq.id);
        return { ...uq, questions_data_json: nextData };
      }
      return uq;
    };

    const buildQuestionsForUserRow = (uq) => {
      const syncedUq = syncDayQuestionsForUnfinishedRow(uq);
      const qData = syncedUq.questions_data_json ? JSON.parse(syncedUq.questions_data_json) : {};
      const qIds = Array.isArray(qData.question_ids) && qData.question_ids.length > 0
        ? qData.question_ids
        : [syncedUq.question_id];

      const rawOrder = syncedUq.options_order ? JSON.parse(syncedUq.options_order) : null;
      const orderMap = Array.isArray(rawOrder)
        ? { [syncedUq.question_id]: rawOrder }
        : (rawOrder && typeof rawOrder === 'object' ? { ...rawOrder } : {});

      let orderChanged = false;
      const questions = [];
      for (const qId of qIds) {
        const q = db.prepare('SELECT id, text, options_json, points FROM christmas_questions WHERE id = ?').get(qId);
        if (!q) continue;
        const rawOptions = JSON.parse(q.options_json);
        let order = orderMap[qId];
        if (!Array.isArray(order) || order.length !== rawOptions.length) {
          order = shuffleArray(rawOptions).map(o => o.id);
          orderMap[qId] = order;
          orderChanged = true;
        }
        const optMap = new Map(rawOptions.map(o => [o.id, o]));
        const orderedOptions = order.map(id => optMap.get(id)).filter(Boolean);
        questions.push({
          id: q.id,
          text: q.text,
          points: q.points,
          options: orderedOptions // Never includes correct_option_id
        });
      }
      if (orderChanged && syncedUq.status === 'in_progress') {
        db.prepare('UPDATE christmas_user_questions SET options_order = ? WHERE id = ?').run(JSON.stringify(orderMap), syncedUq.id);
      }
      return questions;
    };

    if (status === 'in_progress') {
      const questions = buildQuestionsForUserRow(uq);
      basePayload.questions = questions;
      basePayload.question = questions[0] || null;
      return res.json(basePayload);
    }

    if (status === 'finished') {
      const qData = uq.questions_data_json ? JSON.parse(uq.questions_data_json) : {};
      basePayload.result = {
        is_correct: Boolean(uq.is_correct),
        points_awarded: uq.points_awarded,
        selected_option_id: uq.selected_option_id,
        correct_count: qData.correct_count ?? (uq.is_correct ? 1 : 0),
        total_questions: qData.total_questions ?? 1,
        max_points: qData.max_points ?? uq.points_awarded,
        finished_at: uq.finished_at
      };
      return res.json(basePayload);
    }

    return res.json(basePayload);
  });

  // POST /api/christmas/days/:n/spin
  app.post('/api/christmas/days/:n/spin', requireAuth, async (req, res) => {
    noStore(res);
    if (!isChristmasEnabled()) {
      return res.status(403).json({ error: 'ميزة أيام الكريسماس متوقفة حالياً' });
    }

    const dayNumber = parseDayNumber(req.params.n);
    if (!dayNumber) return res.status(400).json({ error: 'رقم اليوم غير صحيح' });

    const localUserId = ensureLocalUser(req.user);
    if (!checkRateLimit(localUserId, 'spin')) {
      return res.status(429).json({ error: 'محاولات كثيرة جداً، انتظر دقيقة ثم حاول مجدداً' });
    }
    const wheelUnlocked = await isWheelUnlockActive(req.user.id, dayNumber, localUserId);

    try {
      const savedQuestion = await restoreSupabaseChristmasQuestion(req.user.id, localUserId, dayNumber);
      const persistedWheelResult = await getSupabaseWheelResult(req.user.id, dayNumber, localUserId);
      if (supabase && (persistedWheelResult || savedQuestion)) {
        const setting = db.prepare('SELECT is_open, answers_open FROM christmas_day_settings WHERE day_number = ?').get(dayNumber);
        if (!setting || (!setting.is_open && !wheelUnlocked)) {
          return res.status(403).json({ error: 'هذه الصفحة مقفولة حالياً' });
        }
        if (!setting.answers_open && !wheelUnlocked) {
          return res.status(403).json({ error: 'الحل متوقف لهذا اليوم' });
        }
        const savedQuestionData = savedQuestion
          ? parseJsonValue(savedQuestion.questions_data_json, {})
          : {};
        const canonicalResult = persistedWheelResult || {
          wheel_slot: savedQuestion?.wheel_slot,
          reward_type: savedQuestionData.reward_type,
          reward_message: savedQuestionData.reward_message,
          bonus_amount: savedQuestionData.bonus_amount || 0,
          unlock_day_number: savedQuestionData.unlock_day_number || null,
          recharge_amount: savedQuestionData.recharge_amount || 0,
          question_ids: savedQuestionData.question_ids || []
        };
        const restored = persistedWheelResult
          ? ensureLocalQuestionForWheelResult(localUserId, dayNumber, persistedWheelResult)
          : savedQuestion;
        if (!persistedWheelResult && savedQuestion && savedQuestionData.wheel_slot !== undefined) {
          await saveSupabaseWheelResult(req.user.id, dayNumber, canonicalResult);
        }
        res.json({
          wheel_slot: canonicalResult.wheel_slot,
          status: restored?.status || 'assigned',
          already_spun: true,
          wheel_reward: {
            reward_type: canonicalResult.reward_type,
            reward_message: canonicalResult.reward_message,
            bonus_amount: canonicalResult.bonus_amount || 0,
            unlock_day_number: canonicalResult.unlock_day_number || null,
            recharge_amount: canonicalResult.recharge_amount || 0
          }
        });
        return;
      }

      const result = db.transaction(() => {
        const setting = db.prepare('SELECT is_open, answers_open FROM christmas_day_settings WHERE day_number = ?').get(dayNumber);
        if (!setting || (!setting.is_open && !wheelUnlocked)) {
          const err = new Error('هذه الصفحة مقفولة حالياً');
          err.statusCode = 403;
          throw err;
        }
        if (!setting.answers_open && !wheelUnlocked) {
          const err = new Error('الحل متوقف لهذا اليوم');
          err.statusCode = 403;
          throw err;
        }

        const existing = db.prepare('SELECT * FROM christmas_user_questions WHERE user_id = ? AND day_number = ?').get(localUserId, dayNumber);
        if (existing) {
          let existingReward = null;
          try {
            const existingData = existing.questions_data_json ? JSON.parse(existing.questions_data_json) : {};
            existingReward = existingData.wheel_slot !== undefined ? existingData : null;
          } catch {}
          return {
            wheel_slot: existing.wheel_slot,
            status: existing.status,
            already_spun: true,
            wheel_reward: existingReward ? {
              reward_type: existingReward.reward_type,
              reward_message: existingReward.reward_message,
              bonus_amount: existingReward.bonus_amount || 0,
              unlock_day_number: existingReward.unlock_day_number || null,
              recharge_amount: existingReward.recharge_amount || 0,
              question_ids: existingData.question_ids || []
            } : null
          };
        }

        // Pick ALL active questions for this specific day (fallback to 1 random general if none tagged for this day)
        let dayQuestions = db.prepare(`
          SELECT id FROM christmas_questions
          WHERE is_active = 1 AND day_number = ?
          ORDER BY id ASC
        `).all(dayNumber);

        let chosenIds = dayQuestions.map(q => q.id);

        if (chosenIds.length === 0) {
          const generalAvailable = db.prepare(`
            SELECT id FROM christmas_questions
            WHERE is_active = 1
              AND day_number IS NULL
              AND id NOT IN (SELECT question_id FROM christmas_user_questions WHERE user_id = ?)
          `).all(localUserId);

          if (generalAvailable.length === 0) {
            const err = new Error('لا توجد أسئلة متاحة حالياً لهذا اليوم. يرجى إبلاغ المسؤول.');
            err.statusCode = 409;
            throw err;
          }
          const picked = generalAvailable[crypto.randomInt(0, generalAvailable.length)];
          chosenIds = [picked.id];
        }

        const wheelSlot = crypto.randomInt(0, 7);
        const reward = rewardForWheelSlot(wheelSlot, req.user?.full_name || req.user?.username);
        let unlockDayNumber = null;
        if (reward.reward_type === 'unlock_day') {
          const missedDay = db.prepare(`
            SELECT s.day_number
            FROM christmas_day_settings s
            WHERE s.is_open = 0 OR s.answers_open = 0
            ORDER BY s.day_number ASC
            LIMIT 1
          `).get();
          unlockDayNumber = missedDay?.day_number || null;
          if (!unlockDayNumber) {
            for (let candidate = 1; candidate <= 7; candidate += 1) {
              const row = db.prepare('SELECT status FROM christmas_user_questions WHERE user_id = ? AND day_number = ?').get(localUserId, candidate);
              if (!row || row.status !== 'finished') {
                unlockDayNumber = candidate;
                break;
              }
            }
          }
          reward.unlock_day_number = unlockDayNumber;
        }
        const questionsDataJson = JSON.stringify({
          question_ids: chosenIds,
          wheel_slot: wheelSlot,
          ...reward
        });

        try {
          db.prepare(`
            INSERT INTO christmas_user_questions (user_id, day_number, question_id, wheel_slot, status, questions_data_json, assigned_at)
            VALUES (?, ?, ?, ?, 'assigned', ?, CURRENT_TIMESTAMP)
          `).run(localUserId, dayNumber, chosenIds[0], wheelSlot, questionsDataJson);
        } catch (insertErr) {
          // Concurrent double-click / two tabs fallback
          const concurrent = db.prepare('SELECT * FROM christmas_user_questions WHERE user_id = ? AND day_number = ?').get(localUserId, dayNumber);
          if (concurrent) {
            return {
              wheel_slot: concurrent.wheel_slot,
              status: concurrent.status,
              already_spun: true,
              wheel_reward: getLocalWheelResult(localUserId, dayNumber)
            };
          }
          throw insertErr;
        }

        return {
          wheel_slot: wheelSlot,
          status: 'assigned',
          already_spun: false,
          wheel_reward: {
            reward_type: reward.reward_type,
            reward_message: reward.reward_message,
            bonus_amount: reward.bonus_amount || 0,
            unlock_day_number: unlockDayNumber,
            recharge_amount: reward.recharge_amount || 0
          },
          question_ids: chosenIds
        };
      })();

      const assigned = db.prepare(`
        SELECT * FROM christmas_user_questions
        WHERE user_id = ? AND day_number = ?
      `).get(localUserId, dayNumber);
      const assignedData = assigned?.questions_data_json ? JSON.parse(assigned.questions_data_json) : {};
      await saveSupabaseChristmasQuestion(req.user.id, assigned);
      saveLocalWheelResult(localUserId, dayNumber, {
        wheel_slot: result.wheel_slot,
        ...(result.wheel_reward || {}),
        question_ids: result.question_ids || assignedData.question_ids || []
      });
      const savedWheelResult = await saveSupabaseWheelResult(req.user.id, dayNumber, {
        wheel_slot: result.wheel_slot,
        ...(result.wheel_reward || {}),
        question_ids: result.question_ids || assignedData.question_ids || []
      });
      if (savedWheelResult) {
        ensureLocalQuestionForWheelResult(localUserId, dayNumber, savedWheelResult);
      }
      const { question_ids, ...response } = result;
      res.json(savedWheelResult ? {
        ...response,
        wheel_slot: savedWheelResult.wheel_slot,
        wheel_reward: {
          reward_type: savedWheelResult.reward_type,
          reward_message: savedWheelResult.reward_message,
          bonus_amount: savedWheelResult.bonus_amount || 0,
          unlock_day_number: savedWheelResult.unlock_day_number || null,
          recharge_amount: savedWheelResult.recharge_amount || 0
        }
      } : response);
    } catch (err) {
      console.error('Christmas spin error:', err);
      res.status(err.statusCode || 500).json({ error: err.message || 'حدث خطأ أثناء تدوير العجلة' });
    }
  });

  // POST /api/christmas/days/:n/start
  app.post('/api/christmas/days/:n/start', requireAuth, async (req, res) => {
    noStore(res);
    if (!isChristmasEnabled()) {
      return res.status(403).json({ error: 'ميزة أيام الكريسماس متوقفة حالياً' });
    }

    const dayNumber = parseDayNumber(req.params.n);
    if (!dayNumber) return res.status(400).json({ error: 'رقم اليوم غير صحيح' });

    const localUserId = ensureLocalUser(req.user);
    if (!checkRateLimit(localUserId, 'start')) {
      return res.status(429).json({ error: 'محاولات كثيرة جداً، انتظر دقيقة ثم حاول مجدداً' });
    }
    const wheelUnlocked = await isWheelUnlockActive(req.user.id, dayNumber, localUserId);

    try {
      await restoreSupabaseChristmasQuestion(req.user.id, localUserId, dayNumber);
      const savedWheelResult = await getSupabaseWheelResult(req.user.id, dayNumber, localUserId);
      if (savedWheelResult) ensureLocalQuestionForWheelResult(localUserId, dayNumber, savedWheelResult);

      const result = db.transaction(() => {
        const setting = db.prepare('SELECT is_open, answers_open FROM christmas_day_settings WHERE day_number = ?').get(dayNumber);
        if (!setting || (!setting.is_open && !wheelUnlocked)) {
          const err = new Error('هذه الصفحة مقفولة حالياً');
          err.statusCode = 403;
          throw err;
        }
        if (!setting.answers_open && !wheelUnlocked) {
          const err = new Error('الحل اتقفل لهذا اليوم');
          err.statusCode = 403;
          throw err;
        }

        const uq = db.prepare('SELECT * FROM christmas_user_questions WHERE user_id = ? AND day_number = ?').get(localUserId, dayNumber);
        if (!uq) {
          const err = new Error('يرجى تدوير العجلة أولاً');
          err.statusCode = 400;
          throw err;
        }

        if (uq.status === 'finished') {
          const qData = uq.questions_data_json ? JSON.parse(uq.questions_data_json) : {};
          return {
            status: 'finished',
            result: {
              is_correct: Boolean(uq.is_correct),
              points_awarded: uq.points_awarded,
              selected_option_id: uq.selected_option_id,
              correct_count: qData.correct_count ?? (uq.is_correct ? 1 : 0),
              total_questions: qData.total_questions ?? 1,
              max_points: qData.max_points ?? uq.points_awarded,
              finished_at: uq.finished_at
            }
          };
        }

        const dayQuestions = db.prepare(`
          SELECT id FROM christmas_questions
          WHERE is_active = 1 AND day_number = ?
          ORDER BY id ASC
        `).all(dayNumber);

        const qData = uq.questions_data_json ? JSON.parse(uq.questions_data_json) : {};
        const qIds = dayQuestions.length > 0
          ? dayQuestions.map(q => q.id)
          : (Array.isArray(qData.question_ids) && qData.question_ids.length > 0 ? qData.question_ids : [uq.question_id]);

        const rawOrder = uq.options_order ? JSON.parse(uq.options_order) : null;
        let orderMap = Array.isArray(rawOrder)
          ? { [uq.question_id]: rawOrder }
          : (rawOrder && typeof rawOrder === 'object' ? { ...rawOrder } : {});

        let orderChanged = false;
        for (const qId of qIds) {
          if (!Array.isArray(orderMap[qId])) {
            const q = db.prepare('SELECT options_json FROM christmas_questions WHERE id = ?').get(qId);
            if (!q) continue;
            orderMap[qId] = shuffleArray(JSON.parse(q.options_json)).map(o => o.id);
            orderChanged = true;
          }
        }

        if (uq.status === 'assigned' || orderChanged) {
          const nextQData = JSON.stringify({ ...qData, question_ids: qIds });
          db.prepare(`
            UPDATE christmas_user_questions
            SET status = 'in_progress',
                started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
                options_order = ?,
                questions_data_json = ?
            WHERE id = ?
          `).run(JSON.stringify(orderMap), nextQData, uq.id);
        }

        const questions = [];
        for (const qId of qIds) {
          const q = db.prepare('SELECT id, text, options_json, points FROM christmas_questions WHERE id = ?').get(qId);
          if (!q) continue;
          const rawOptions = JSON.parse(q.options_json);
          const optMap = new Map(rawOptions.map(o => [o.id, o]));
          const orderedOptions = (orderMap[qId] || []).map(id => optMap.get(id)).filter(Boolean);
          questions.push({
            id: q.id,
            text: q.text,
            points: q.points,
            options: orderedOptions.length === rawOptions.length ? orderedOptions : rawOptions
          });
        }

        return {
          status: 'in_progress',
          questions,
          question: questions[0] || null
        };
      })();

      const startedQuestion = db.prepare(`
        SELECT * FROM christmas_user_questions WHERE user_id = ? AND day_number = ?
      `).get(localUserId, dayNumber);
      await saveSupabaseChristmasQuestion(req.user.id, startedQuestion);
      res.json(result);
    } catch (err) {
      console.error('Christmas start error:', err);
      res.status(err.statusCode || 500).json({ error: err.message || 'حدث خطأ أثناء بدء الاختبار' });
    }
  });

  // POST /api/christmas/days/:n/finish
  app.post('/api/christmas/days/:n/finish', requireAuth, async (req, res) => {
    noStore(res);
    if (!isChristmasEnabled()) {
      return res.status(403).json({ error: 'ميزة أيام الكريسماس متوقفة حالياً' });
    }

    const dayNumber = parseDayNumber(req.params.n);
    if (!dayNumber) return res.status(400).json({ error: 'رقم اليوم غير صحيح' });

    const answersBody = req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : null;
    const singleOptionId = req.body?.option_id;
    if (!answersBody && (!singleOptionId || typeof singleOptionId !== 'string')) {
      return res.status(400).json({ error: 'يرجى اختيار إجابة قبل الإنهاء' });
    }

    const localUserId = ensureLocalUser(req.user);
    if (!checkRateLimit(localUserId, 'finish')) {
      return res.status(429).json({ error: 'محاولات كثيرة جداً، انتظر دقيقة ثم حاول مجدداً' });
    }
    const wheelUnlocked = await isWheelUnlockActive(req.user.id, dayNumber, localUserId);

    try {
      await restoreSupabaseChristmasQuestion(req.user.id, localUserId, dayNumber);
      const outcome = db.transaction(() => {
        const setting = db.prepare('SELECT is_open, answers_open FROM christmas_day_settings WHERE day_number = ?').get(dayNumber);
        if (!setting || (!setting.is_open && !wheelUnlocked)) {
          const err = new Error('هذه الصفحة مقفولة حالياً');
          err.statusCode = 403;
          throw err;
        }

        const uq = db.prepare('SELECT * FROM christmas_user_questions WHERE user_id = ? AND day_number = ?').get(localUserId, dayNumber);
        if (!uq) {
          const err = new Error('لم تبدأ الاختبار بعد');
          err.statusCode = 400;
          throw err;
        }

        // Idempotent: already finished returns exact stored result without extra points
        if (uq.status === 'finished') {
          const qData = uq.questions_data_json ? JSON.parse(uq.questions_data_json) : {};
          return {
            already_finished: true,
            is_correct: Boolean(uq.is_correct),
            points_awarded: uq.points_awarded,
            selected_option_id: uq.selected_option_id,
            correct_count: qData.correct_count ?? (uq.is_correct ? 1 : 0),
            total_questions: qData.total_questions ?? 1,
            max_points: qData.max_points ?? uq.points_awarded,
            finished_at: uq.finished_at
          };
        }

        if (!setting.answers_open && !wheelUnlocked) {
          const err = new Error('الحل اتقفل');
          err.statusCode = 403;
          err.answers_closed = true;
          throw err;
        }

        if (uq.status !== 'in_progress') {
          const err = new Error('يجب الضغط على «ابدأ الاختبار» أولاً');
          err.statusCode = 400;
          throw err;
        }

        const qData = uq.questions_data_json ? JSON.parse(uq.questions_data_json) : {};
        const qIds = Array.isArray(qData.question_ids) && qData.question_ids.length > 0
          ? qData.question_ids
          : [uq.question_id];

        const submittedAnswers = answersBody || { [uq.question_id]: singleOptionId };

        let pointsAwarded = 0;
        let maxPoints = 0;
        let correctCount = 0;
        const cleanAnswers = {};
        let wheelBonusAmount = 0;
        try {
          const wheelData = uq.questions_data_json ? JSON.parse(uq.questions_data_json) : {};
          if (wheelData.reward_type === 'bonus' && wheelData.bonus_amount > 0) {
            wheelBonusAmount = Number(wheelData.bonus_amount);
          }
        } catch {}
        pointsAwarded += wheelBonusAmount;

        for (const qId of qIds) {
          const q = db.prepare('SELECT id, options_json, correct_option_id, points FROM christmas_questions WHERE id = ?').get(qId);
          if (!q) continue;
          const options = JSON.parse(q.options_json);
          const chosenOpt = submittedAnswers[qId] ?? submittedAnswers[String(qId)];
          if (!chosenOpt || !options.some(o => o.id === chosenOpt)) {
            const err = new Error('يرجى الإجابة على جميع الأسئلة قبل الإنهاء');
            err.statusCode = 400;
            throw err;
          }
          cleanAnswers[qId] = chosenOpt;
          const qPts = q.points || 10;
          maxPoints += qPts;
          if (chosenOpt === q.correct_option_id) {
            pointsAwarded += qPts;
            correctCount += 1;
          }
        }

        const isAllOrAnyCorrect = correctCount > 0;
        const updatedQData = JSON.stringify({
          ...qData,
          question_ids: qIds,
          answers: cleanAnswers,
          correct_count: correctCount,
          total_questions: qIds.length,
          max_points: maxPoints
        });

        const updateRes = db.prepare(`
          UPDATE christmas_user_questions
          SET status = 'finished',
              finished_at = CURRENT_TIMESTAMP,
              selected_option_id = ?,
              is_correct = ?,
              points_awarded = ?,
              questions_data_json = ?
          WHERE id = ? AND status = 'in_progress'
        `).run(cleanAnswers[uq.question_id] || null, isAllOrAnyCorrect ? 1 : 0, pointsAwarded, updatedQData, uq.id);

        if (updateRes.changes === 0) {
          const recheck = db.prepare('SELECT * FROM christmas_user_questions WHERE id = ?').get(uq.id);
          const reData = recheck.questions_data_json ? JSON.parse(recheck.questions_data_json) : {};
          return {
            already_finished: true,
            is_correct: Boolean(recheck.is_correct),
            points_awarded: recheck.points_awarded,
            selected_option_id: recheck.selected_option_id,
            correct_count: reData.correct_count ?? (recheck.is_correct ? 1 : 0),
            total_questions: reData.total_questions ?? 1,
            max_points: reData.max_points ?? recheck.points_awarded,
            finished_at: recheck.finished_at
          };
        }

        const totals = recalculateLocalTotalScore(localUserId);
        const updatedRow = db.prepare('SELECT finished_at FROM christmas_user_questions WHERE id = ?').get(uq.id);

        return {
          already_finished: false,
          is_correct: isAllOrAnyCorrect,
          points_awarded: pointsAwarded,
          selected_option_id: cleanAnswers[uq.question_id] || null,
          correct_count: correctCount,
          total_questions: qIds.length,
          max_points: maxPoints,
          finished_at: updatedRow.finished_at,
          new_total_score: totals.totalScore
        };
      })();

      const finishedQuestion = db.prepare(`
        SELECT * FROM christmas_user_questions WHERE user_id = ? AND day_number = ?
      `).get(localUserId, dayNumber);
      await saveSupabaseChristmasQuestion(req.user.id, finishedQuestion);
      if (supabase) {
        outcome.new_total_score = await recalculateSupabaseTotalScore(req.user.id);
      } else {
        outcome.new_total_score = recalculateLocalTotalScore(localUserId).totalScore;
      }

      if (supabase && !outcome.already_finished) {
        await supabase
          .from('christmas_wheel_results')
          .update({ bonus_claimed: true })
          .eq('user_id', req.user.id)
          .eq('day_number', dayNumber)
          .not('bonus_amount', 'eq', 0);
        db.prepare(`
          UPDATE christmas_wheel_results
          SET bonus_claimed = 1
          WHERE user_id = ? AND day_number = ? AND bonus_amount > 0
        `).run(localUserId, dayNumber);
      }

      if (!outcome.already_finished) {
        db.prepare(`
          UPDATE christmas_wheel_results
          SET unlock_used = 1
          WHERE user_id = ? AND unlock_day_number = ?
        `).run(localUserId, dayNumber);
        if (supabase) {
          await supabase
            .from('christmas_wheel_results')
            .update({ unlock_used: true })
            .eq('user_id', req.user.id)
            .eq('unlock_day_number', dayNumber);
        }
      }

      res.json({
        status: 'finished',
        is_correct: outcome.is_correct,
        points_awarded: outcome.points_awarded,
        selected_option_id: outcome.selected_option_id,
        correct_count: outcome.correct_count,
        total_questions: outcome.total_questions,
        max_points: outcome.max_points,
        finished_at: outcome.finished_at
      });
    } catch (err) {
      console.error('Christmas finish error:', err);
      res.status(err.statusCode || 500).json({
        error: err.message || 'حدث خطأ أثناء إنهاء الاختبار',
        answers_closed: Boolean(err.answers_closed)
      });
    }
  });

  // ==========================================
  // ADMIN ROUTES
  // ==========================================

  app.put('/api/christmas/admin/settings', requireAdmin, async (req, res) => {
    noStore(res);
    let config;
    try {
      config = keepQuestionsUsedByContestants(normalizeChristmasConfig(req.body?.config));
    } catch (error) {
      return res.status(400).json({ error: error.message || 'إعدادات الكريسماس غير صالحة' });
    }

    try {
      await storeChristmasConfig(config);
      logAdmin(req.user, 'حفظ إعدادات الكريسماس');
      res.json({
        message: 'تم حفظ جميع إعدادات الكريسماس في قاعدة البيانات',
        config_storage: supabase ? 'supabase' : 'local'
      });
    } catch (error) {
      console.error('Christmas config save error:', error);
      const storageMessage = christmasConfigStorageError(error);
      res.status(storageMessage ? 503 : 500).json({
        error: storageMessage || 'تعذر حفظ إعدادات الكريسماس في قاعدة البيانات'
      });
    }
  });

  app.get('/api/christmas/admin/overview', requireAdmin, async (req, res) => {
    noStore(res);
    const soundUrl = await getChristmasSoundUrl();
    const days = db.prepare(`
      SELECT d.*, s.is_open, s.answers_open
      FROM christmas_days d
      JOIN christmas_day_settings s ON s.day_number = d.day_number
      ORDER BY d.day_number ASC
    `).all();

    const statsRows = db.prepare(`
      SELECT
        day_number,
        COUNT(*) as spun_count,
        SUM(CASE WHEN status IN ('in_progress', 'finished') THEN 1 ELSE 0 END) as started_count,
        SUM(CASE WHEN status = 'finished' THEN 1 ELSE 0 END) as finished_count
      FROM christmas_user_questions
      GROUP BY day_number
    `).all();
    const statsMap = new Map(statsRows.map(r => [r.day_number, r]));

    const questions = db.prepare('SELECT * FROM christmas_questions ORDER BY id DESC').all().map(q => ({
      ...q,
      options: JSON.parse(q.options_json),
      is_active: Boolean(q.is_active)
    }));

    const activeQuestionsCount = questions.filter(q => q.is_active).length;
    const logs = db.prepare('SELECT * FROM christmas_admin_log ORDER BY id DESC LIMIT 30').all().map(l => ({
      ...l,
      details: l.details_json ? JSON.parse(l.details_json) : {}
    }));

    res.json({
      christmas_enabled: isChristmasEnabled(),
      config_storage: req.christmasConfigStorage || (supabase ? 'supabase' : 'local'),
      sound_url: soundUrl,
      active_questions_count: activeQuestionsCount,
      days: days.map(d => {
        const st = statsMap.get(d.day_number) || { spun_count: 0, started_count: 0, finished_count: 0 };
        return {
          ...d,
          is_open: Boolean(d.is_open),
          answers_open: Boolean(d.answers_open),
          spun_count: st.spun_count || 0,
          started_count: st.started_count || 0,
          finished_count: st.finished_count || 0
        };
      }),
      questions,
      logs
    });
  });

  app.put('/api/christmas/admin/enabled', requireAdmin, async (req, res) => {
    noStore(res);
    const enabled = Boolean(req.body?.enabled);
    setSetting('christmas_enabled', enabled ? 'true' : 'false');
    try {
      await storeChristmasConfig(keepQuestionsUsedByContestants(getLocalChristmasConfig()));
    } catch (error) {
      console.error('Christmas feature toggle save error:', error);
      return res.status(503).json({ error: christmasConfigStorageError(error) || 'تعذر حفظ إعدادات الكريسماس' });
    }
    logAdmin(req.user, enabled ? 'تفعيل ميزة الكريسماس' : 'إيقاف ميزة الكريسماس', { enabled });
    res.json({ christmas_enabled: enabled });
  });

  app.put('/api/christmas/admin/days/bulk-answers', requireAdmin, async (req, res) => {
    noStore(res);
    const answersOpen = Boolean(req.body?.answers_open);
    db.prepare('UPDATE christmas_day_settings SET answers_open = ?, updated_at = CURRENT_TIMESTAMP').run(answersOpen ? 1 : 0);
    try {
      await storeChristmasConfig(keepQuestionsUsedByContestants(getLocalChristmasConfig()));
    } catch (error) {
      console.error('Christmas bulk answers save error:', error);
      return res.status(503).json({ error: christmasConfigStorageError(error) || 'تعذر حفظ إعدادات الكريسماس' });
    }
    logAdmin(req.user, answersOpen ? 'تشغيل الحل لكل الأيام السبعة' : 'إيقاف الحل لكل الأيام السبعة', { answers_open: answersOpen });
    res.json({ answers_open: answersOpen });
  });

  app.put('/api/christmas/admin/days/:n', requireAdmin, async (req, res) => {
    noStore(res);
    const dayNumber = parseDayNumber(req.params.n);
    if (!dayNumber) return res.status(400).json({ error: 'رقم اليوم غير صحيح' });

    const { is_open, answers_open, title, subtitle, text_content, video_url, video_title } = req.body || {};

    if (is_open !== undefined || answers_open !== undefined) {
      const current = db.prepare('SELECT * FROM christmas_day_settings WHERE day_number = ?').get(dayNumber);
      const nextIsOpen = is_open !== undefined ? (is_open ? 1 : 0) : current.is_open;
      // Default decision #2: opening a day keeps answers_open as configured (or ON when first opened if explicitly desired)
      const nextAnswersOpen = answers_open !== undefined ? (answers_open ? 1 : 0) : current.answers_open;

      db.prepare(`
        UPDATE christmas_day_settings
        SET is_open = ?, answers_open = ?, updated_at = CURRENT_TIMESTAMP
        WHERE day_number = ?
      `).run(nextIsOpen, nextAnswersOpen, dayNumber);

      if (is_open !== undefined && Boolean(is_open) !== Boolean(current.is_open)) {
        logAdmin(req.user, is_open ? `فتح صفحة اليوم ${dayNumber}` : `قفل صفحة اليوم ${dayNumber}`, { day_number: dayNumber, is_open: Boolean(is_open) });
      }
      if (answers_open !== undefined && Boolean(answers_open) !== Boolean(current.answers_open)) {
        logAdmin(req.user, answers_open ? `تشغيل الحل لليوم ${dayNumber}` : `إيقاف الحل لليوم ${dayNumber}`, { day_number: dayNumber, answers_open: Boolean(answers_open) });
      }
    }

    if (title !== undefined || text_content !== undefined) {
      const currentDay = db.prepare('SELECT * FROM christmas_days WHERE day_number = ?').get(dayNumber);
      db.prepare(`
        UPDATE christmas_days
        SET title = ?, subtitle = ?, text_content = ?, video_url = ?, video_title = ?, updated_at = CURRENT_TIMESTAMP
        WHERE day_number = ?
      `).run(
        title !== undefined ? String(title).trim() : currentDay.title,
        subtitle !== undefined ? String(subtitle).trim() : currentDay.subtitle,
        text_content !== undefined ? String(text_content) : currentDay.text_content,
        video_url !== undefined ? String(video_url).trim() : currentDay.video_url,
        video_title !== undefined ? String(video_title).trim() : currentDay.video_title,
        dayNumber
      );
      logAdmin(req.user, `تحديث محتوى اليوم ${dayNumber}`, { day_number: dayNumber });
    }

    try {
      await storeChristmasConfig(keepQuestionsUsedByContestants(getLocalChristmasConfig()));
    } catch (error) {
      console.error('Christmas day settings save error:', error);
      return res.status(503).json({ error: christmasConfigStorageError(error) || 'تعذر حفظ إعدادات الكريسماس' });
    }
    res.json({ message: 'تم التحديث بنجاح' });
  });

  app.post('/api/christmas/admin/questions', requireAdmin, async (req, res) => {
    noStore(res);
    const { day_number, text, options, correct_option_id, points, is_active } = req.body || {};
    const dayNum = day_number ? parseDayNumber(day_number) : null;
    if (day_number !== undefined && day_number !== null && day_number !== '' && !dayNum) {
      return res.status(400).json({ error: 'رقم اليوم غير صحيح (١ إلى ٧)' });
    }
    if (!text || !Array.isArray(options) || options.length !== 4 || !correct_option_id) {
      return res.status(400).json({ error: 'يرجى إدخال نص السؤال و٤ اختيارات وتحديد الإجابة الصحيحة' });
    }
    const cleanOptions = options.map((o, idx) => ({
      id: o.id || ['a', 'b', 'c', 'd'][idx],
      text: String(o.text || '').trim()
    }));
    if (cleanOptions.some(o => !o.text)) {
      return res.status(400).json({ error: 'جميع الاختيارات الأربعة مطلوبة' });
    }
    if (!cleanOptions.some(o => o.id === correct_option_id)) {
      return res.status(400).json({ error: 'الإجابة الصحيحة غير مطابقة للاختيارات' });
    }

    const info = db.prepare(`
      INSERT INTO christmas_questions (day_number, text, options_json, correct_option_id, points, is_active)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(dayNum, String(text).trim(), JSON.stringify(cleanOptions), correct_option_id, Number(points) || 10, is_active === false ? 0 : 1);

    try {
      await storeChristmasConfig(keepQuestionsUsedByContestants(getLocalChristmasConfig()));
    } catch (error) {
      console.error('Christmas question save error:', error);
      return res.status(503).json({ error: christmasConfigStorageError(error) || 'تعذر حفظ إعدادات الكريسماس' });
    }
    logAdmin(req.user, 'إضافة سؤال كريسماس جديد', { question_id: info.lastInsertRowid, day_number: dayNum });
    res.json({ id: info.lastInsertRowid, message: 'تمت إضافة السؤال بنجاح' });
  });

  app.put('/api/christmas/admin/questions/:id', requireAdmin, async (req, res) => {
    noStore(res);
    const qId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM christmas_questions WHERE id = ?').get(qId);
    if (!existing) return res.status(404).json({ error: 'السؤال غير موجود' });

    const { day_number, text, options, correct_option_id, points, is_active } = req.body || {};
    const nextDayNum = day_number !== undefined ? (day_number ? parseDayNumber(day_number) : null) : existing.day_number;
    const nextOptions = Array.isArray(options) && options.length === 4
      ? options.map((o, idx) => ({ id: o.id || ['a', 'b', 'c', 'd'][idx], text: String(o.text || '').trim() }))
      : JSON.parse(existing.options_json);

    db.prepare(`
      UPDATE christmas_questions
      SET day_number = ?, text = ?, options_json = ?, correct_option_id = ?, points = ?, is_active = ?
      WHERE id = ?
    `).run(
      nextDayNum,
      text !== undefined ? String(text).trim() : existing.text,
      JSON.stringify(nextOptions),
      correct_option_id !== undefined ? correct_option_id : existing.correct_option_id,
      points !== undefined ? Number(points) : existing.points,
      is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
      qId
    );

    try {
      await storeChristmasConfig(keepQuestionsUsedByContestants(getLocalChristmasConfig()));
    } catch (error) {
      console.error('Christmas question update error:', error);
      return res.status(503).json({ error: christmasConfigStorageError(error) || 'تعذر حفظ إعدادات الكريسماس' });
    }
    logAdmin(req.user, `تعديل سؤال كريسماس #${qId}`, { question_id: qId });
    res.json({ message: 'تم تعديل السؤال بنجاح' });
  });

  app.delete('/api/christmas/admin/questions/:id', requireAdmin, async (req, res) => {
    noStore(res);
    const qId = Number(req.params.id);
    const used = db.prepare('SELECT COUNT(*) as cnt FROM christmas_user_questions WHERE question_id = ?').get(qId);
    if (used && used.cnt > 0) {
      db.prepare('UPDATE christmas_questions SET is_active = 0 WHERE id = ?').run(qId);
      try {
        await storeChristmasConfig(keepQuestionsUsedByContestants(getLocalChristmasConfig()));
      } catch (error) {
        console.error('Christmas question disable error:', error);
        return res.status(503).json({ error: christmasConfigStorageError(error) || 'تعذر حفظ إعدادات الكريسماس' });
      }
      logAdmin(req.user, `تعطيل سؤال كريسماس #${qId} (مستخدم مسبقاً)`, { question_id: qId });
      return res.json({ message: 'تم تعطيل السؤال لأنه مخصص لمتسابقين سابقين' });
    }
    db.prepare('DELETE FROM christmas_questions WHERE id = ?').run(qId);
    try {
      await storeChristmasConfig(keepQuestionsUsedByContestants(getLocalChristmasConfig()));
    } catch (error) {
      console.error('Christmas question delete error:', error);
      return res.status(503).json({ error: christmasConfigStorageError(error) || 'تعذر حفظ إعدادات الكريسماس' });
    }
    logAdmin(req.user, `حذف سؤال كريسماس #${qId}`, { question_id: qId });
    res.json({ message: 'تم حذف السؤال' });
  });

  // Upload sound (.mp3 or .ogg, max 3MB, verified by magic bytes)
  app.post('/api/christmas/admin/sound', requireAdmin, async (req, res) => {
    noStore(res);
    try {
      const { filename, dataBase64 } = req.body || {};
      if (!filename || !dataBase64 || typeof dataBase64 !== 'string') {
        return res.status(400).json({ error: 'يرجى اختيار ملف صوتي صالح' });
      }

      const ext = path.extname(String(filename)).toLowerCase().replace('.', '');
      if (ext !== 'mp3' && ext !== 'ogg') {
        return res.status(400).json({ error: 'الأنواع المسموحة هي mp3 أو ogg فقط' });
      }

      const cleanB64 = dataBase64.replace(/^data:[^;]+;base64,/, '');
      const buffer = Buffer.from(cleanB64, 'base64');

      if (buffer.length === 0 || buffer.length > MAX_SOUND_BYTES) {
        return res.status(400).json({ error: 'حجم الملف يجب ألا يتجاوز ٣ ميجابايت' });
      }

      if (!verifyAudioMagicBytes(buffer, ext)) {
        return res.status(400).json({ error: 'محتوى الملف لا يطابق صيغة صوتية صالحة (mp3/ogg)' });
      }

      const randomName = `${crypto.randomUUID()}.${ext}`;
      let soundUrl;

      if (supabase) {
        const bucket = supabase.storage.from(SOUND_BUCKET);
        const { error: uploadError } = await bucket.upload(SOUND_OBJECT_PATH, buffer, {
          cacheControl: '0',
          contentType: ext === 'mp3' ? 'audio/mpeg' : 'audio/ogg',
          upsert: true
        });
        if (uploadError) throw uploadError;

        soundUrl = `${bucket.getPublicUrl(SOUND_OBJECT_PATH).data.publicUrl}?v=${Date.now()}`;
      } else {
        const prevSetting = getSetting('christmas_sound_url', '');
        ensureUploadDir();
        const localSoundUrl = `/uploads/christmas/${randomName}?v=${Date.now()}`;
        fs.writeFileSync(path.join(UPLOAD_DIR, randomName), buffer);
        setSetting('christmas_sound_url', localSoundUrl);

        const prevName = path.basename(prevSetting.split('?')[0]);
        const prevPath = path.join(UPLOAD_DIR, prevName);
        if (prevSetting && fs.existsSync(prevPath)) fs.unlinkSync(prevPath);
        soundUrl = localSoundUrl;
      }

      logAdmin(req.user, 'رفع ملف صوتي للكريسماس', { filename: randomName, size: buffer.length });

      res.json({ sound_url: soundUrl, message: 'تم رفع الصوت بنجاح' });
    } catch (err) {
      console.error('Upload sound error:', err);
      res.status(500).json({ error: 'فشل رفع الملف الصوتي' });
    }
  });

  app.delete('/api/christmas/admin/sound', requireAdmin, async (req, res) => {
    noStore(res);
    try {
      if (supabase) {
        const { error } = await supabase.storage.from(SOUND_BUCKET).remove([SOUND_OBJECT_PATH]);
        if (error) throw error;
      } else {
        const prevSetting = getSetting('christmas_sound_url', '');
        const prevName = path.basename(prevSetting.split('?')[0]);
        const prevPath = path.join(UPLOAD_DIR, prevName);
        if (fs.existsSync(prevPath)) fs.unlinkSync(prevPath);
        setSetting('christmas_sound_url', '');
      }

      logAdmin(req.user, 'حذف الصوت الخلفي للكريسماس');
      res.json({ sound_url: '', message: 'تم حذف الصوت' });
    } catch (err) {
      console.error('Delete sound error:', err);
      res.status(500).json({ error: 'فشل حذف الملف الصوتي' });
    }
  });

  return { recalculateLocalTotalScore };
}

module.exports = { registerChristmasRoutes };
