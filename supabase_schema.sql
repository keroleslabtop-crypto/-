-- ================================================================
-- سكريبت إنشاء جداول المسابقة الدينية على Supabase (PostgreSQL)
-- انسخ هذا الكود بالكامل، وافتحه في:
-- Supabase Dashboard -> SQL Editor -> New Query -> Paste -> Run
-- ================================================================

-- 1. جدول المستخدمين (المتسابقين والأدمن)
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  church TEXT,
  phone TEXT,
  password_hash TEXT NOT NULL,
  role TEXT DEFAULT 'contestant', -- 'admin' or 'contestant'
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. جدول الأصحاحات الـ 21
CREATE TABLE IF NOT EXISTS chapters (
  id INT PRIMARY KEY, -- 1 إلى 21
  number INT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  text_content TEXT NOT NULL,
  video_url TEXT,
  video_title TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. جدول أسئلة الاختبارات لكل أصحاح
CREATE TABLE IF NOT EXISTS questions (
  id BIGSERIAL PRIMARY KEY,
  chapter_id INT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  question_text TEXT NOT NULL,
  options_json JSONB NOT NULL, -- مصفوفة الخيارات ["خيار 1", "خيار 2", ...]
  correct_index INT NOT NULL, -- مؤشر الإجابة الصحيحة (0, 1, 2, 3)
  explanation TEXT,
  points INT DEFAULT 10
);

-- 4. جدول محاولات ونتائج الاختبارات
CREATE TABLE IF NOT EXISTS quiz_attempts (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chapter_id INT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  score INT NOT NULL,
  max_score INT NOT NULL,
  time_spent_seconds INT NOT NULL,
  answers_json JSONB,
  completed_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. جدول تقدم المتسابقين وترتيبهم (الدرجات والسرعة)
CREATE TABLE IF NOT EXISTS user_progress (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_chapter_id INT DEFAULT 1,
  total_score INT DEFAULT 0,
  total_time_seconds INT DEFAULT 0,
  completed_chapters_count INT DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- فهارس لتحسين سرعة لوحة المتصدرين والبحث
CREATE INDEX IF NOT EXISTS idx_progress_ranking ON user_progress (total_score DESC, total_time_seconds ASC);
CREATE INDEX IF NOT EXISTS idx_questions_chapter ON questions (chapter_id);
CREATE INDEX IF NOT EXISTS idx_attempts_user_chapter ON quiz_attempts (user_id, chapter_id);

-- ================================================================
-- البيانات الأولية: إدخال حساب الأدمن (admin / admin123)
-- ================================================================
INSERT INTO users (username, full_name, church, phone, password_hash, role)
VALUES (
  'admin', 
  'مسؤول المسابقة (الأدمن)', 
  'كنيسة مارجرجس', 
  '01000000000', 
  '$2b$10$6ROqvr.hyjamvXtKVF6nhOfA2eh0s.vy9bnVqSJlTv6sYjmjP6e9K', 
  'admin'
)
ON CONFLICT (username) DO NOTHING;

-- إصلاح الهاش التجريبي القديم إذا كانت قاعدة Supabase أُنشئت بنسخة سابقة من هذا الملف.
UPDATE users
SET password_hash = '$2b$10$6ROqvr.hyjamvXtKVF6nhOfA2eh0s.vy9bnVqSJlTv6sYjmjP6e9K'
WHERE username = 'admin'
  AND password_hash = '$2a$10$wE1Vp2qC7UoW3sMvO5V8beT6jD4ZtYhU2b9tK5aL1lQeR8fT9jKqS';

-- ================================================================
-- إدخال الأصحاحات الـ 21 كاملة
-- ================================================================
INSERT INTO chapters (id, number, title, subtitle, text_content, video_url, video_title)
VALUES
(1, 1, 'الأصحاح الأول', 'في البدء كان الكلمة، وشهادة المعمدان، ودعوة التلاميذ الأولين', 
'١ فِي الْبَدْءِ كَانَ الْكَلِمَةُ، وَالْكَلِمَةُ كَانَ عِنْدَ اللهِ، وَكَانَ الْكَلِمَةُ اللهَ.
٢ هذَا كَانَ فِي الْبَدْءِ عِنْدَ اللهِ.
٣ كُلُّ شَيْءٍ بِهِ كَانَ، وَبِغَيْرِهِ لَمْ يَكُنْ شَيْءٌ مِمَّا كَانَ.
٤ فِيهِ كَانَتِ الْحَيَاةُ، وَالْحَيَاةُ كَانَتْ نُورَ النَّاسِ،
٥ وَالنُّورُ يُضِيءُ فِي الظُّلْمَةِ، وَالظُّلْمَةُ لَمْ تُدْرِكْهُ.
٦ كَانَ إِنْسَانٌ مُرْسَلٌ مِنَ اللهِ اسْمُهُ يُوحَنَّا.
٧ هذَا جَاءَ لِلشَّهَادَةِ لِيَشْهَدَ لِلنُّورِ، لِكَيْ يُؤْمِنَ الْكُلُّ بِوَاسِطَتِهِ.
٨ لَمْ يَكُنْ هُوَ النُّورَ، بَلْ لِيَشْهَدَ لِلنُّورِ.
٩ كَانَ النُّورُ الْحَقِيقِيُّ الَّذِي يُنِيرُ كُلَّ إِنْسَانٍ آتِيًا إِلَى الْعَالَمِ.
١٠ كَانَ فِي الْعَالَمِ، وَكُوِّنَ الْعَالَمُ بِهِ، وَلَمْ يَعْرِفْهُ الْعَالَمُ.
١١ إِلَى خَاصَّتِهِ جَاءَ، وَخَاصَّتُهُ لَمْ تَقْبَلْهُ.
١٢ وَأَمَّا كُلُّ الَّذِينَ قَبِلُوهُ فَأَعْطَاهُمْ سُلْطَانًا أَنْ يَصِيرُوا أَوْلاَدَ اللهِ، أَيِ الْمُؤْمِنُونَ بِاسْمِهِ.
١٣ اَلَّذِينَ وُلِدُوا لَيْسَ مِنْ دَمٍ، وَلاَ مِنْ مَشِيئَةِ جَسَدٍ، وَلاَ مِنْ مَشِيئَةِ رَجُلٍ، بَلْ مِنَ اللهِ.
١٤ وَالْكَلِمَةُ صَارَ جَسَدًا وَحَلَّ بَيْنَنَا، وَرَأَيْنَا مَجْدَهُ، مَجْدًا كَمَا لِوَحِيدٍ مِنَ الآبِ، مَمْلُوءًا نِعْمَةً وَحَقًّا.',
'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'شرح وتأمل روحي في الأصحاح الأول'),

(2, 2, 'الأصحاح الثاني', 'عرس قانا الجليل، وتطهير الهيكل',
'١ وَفِي الْيَوْمِ الثَّالِثِ كَانَ عُرْسٌ فِي قَانَا الْجَلِيلِ، وَكَانَتْ أُمُّ يَسُوعَ هُنَاكَ.
٢ وَدُعِيَ أَيْضًا يَسُوعُ وَتَلاَمِيذُهُ إِلَى الْعُرْسِ.
٣ وَلَمَّا فَرَغَتِ الْخَمْرُ، قَالَتْ أُمُّ يَسُوعَ لَهُ: «لَيْسَ لَهُمْ خَمْرٌ».
٤ قَالَ لَهَا يَسُوعُ: «مَا لِي وَلَكِ يَا امْرَأَةُ؟ لَمْ تَأْتِ سَاعَتِي بَعْدُ».
٥ قَالَتْ أُمُّهُ لِلْخُدَّامِ: «مَهْمَا قَالَ لَكُمْ فَافْعَلُوهُ».
٦ وَكَانَتْ هُنَاكَ سِتَّةُ أَجْرَانٍ مِنْ حِجَارَةٍ مَوْضُوعَةً حَسَبَ تَطْهِيرِ الْيَهُودِ، يَسَعُ كُلُّ وَاحِدٍ مِطْرَيْنِ أَوْ ثَلاَثَةً.
٧ قَالَ لَهُمْ يَسُوعُ: «امْلأُوا الأَجْرَانَ مَاءً». فَمَلأُوهَا إِلَى فَوْقُ.
٨ ثُمَّ قَالَ لَهُمُ: «اسْتَقُوا الآنَ وَقَدِّمُوا إِلَى رَئِيسِ الْمُتَّكَإِ». فَقَدَّمُوا.
٩ فَلَمَّا ذَاقَ رَئِيسُ الْمُتَّكَإِ الْمَاءَ الْمُتَحَوِّلَ خَمْرًا، دَعَا الْعَرِيسَ
١٠ وَقَالَ لَهُ: «كُلُّ إِنْسَانٍ إِنَّمَا يَضَعُ الْخَمْرَ الْجَيِّدَةَ أَوَّلاً، وَمَتَى سَكِرُوا فَحِينَئِذٍ الدُّونَ. أَمَّا أَنْتَ فَقَدْ حَفِظْتَ الْخَمْرَ الْجَيِّدَةَ إِلَى الآنَ!».
١١ هذِهِ بِدَايَةُ الآيَاتِ فَعَلَهَا يَسُوعُ فِي قَانَا الْجَلِيلِ، وَأَظْهَرَ مَجْدَهُ، فَآمَنَ بِهِ تَلاَمِيذُهُ.',
'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'شرح وتأمل روحي في الأصحاح الثاني'),

(3, 3, 'الأصحاح الثالث', 'حديث الرب يسوع مع نيقوديموس، وولادة الروح',
'١ كَانَ إِنْسَانٌ مِنَ الْفَرِّيسِيِّينَ اسْمُهُ نِيقُودِيمُوسُ، رَئِيسٌ لِلْيَهُودِ.
٢ هذَا جَاءَ إِلَى يَسُوعَ لَيْلاً وَقَالَ لَهُ: «يَا مُعَلِّمُ، نَعْلَمُ أَنَّكَ قَدْ أَتَيْتَ مِنَ اللهِ مُعَلِّمًا، لأَنَّ لَيْسَ أَحَدٌ يَقْدِرُ أَنْ يَعْمَلَ هذِهِ الآيَاتِ الَّتِي أَنْتَ تَعْمَلُ إِنْ لَمْ يَكُنِ اللهُ مَعَهُ».
٣ أَجَابَ يَسُوعُ وَقَالَ لَهُ: «الْحَقَّ الْحَقَّ أَقُولُ لَكَ: إِنْ كَانَ أَحَدٌ لاَ يُولَدُ مِنْ فَوْقُ لاَ يَقْدِرُ أَنْ يَرَى مَلَكُوتَ اللهِ».
١٦ لأَنَّهُ هكَذَا أَحَبَّ اللهُ الْعَالَمَ حَتَّى بَذَلَ ابْنَهُ الْوَحِيدَ، لِكَيْ لاَ يَهْلِكَ كُلُّ مَنْ يُؤْمِنُ بِهِ، بَلْ تَكُونُ لَهُ الْحَيَاةُ الأَبَدِيَّةُ.
١٧ لأَنَّهُ لَمْ يُرْسِلِ اللهُ ابْنَهُ إِلَى الْعَالَمِ لِيَدِينَ الْعَالَمَ، بَلْ لِيَخْلُصَ بِهِ الْعَالَمُ.',
'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'شرح وتأمل روحي في الأصحاح الثالث')
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  subtitle = EXCLUDED.subtitle,
  text_content = EXCLUDED.text_content,
  video_url = EXCLUDED.video_url;

-- إضافة باقي الأصحاحات من 4 إلى 21
INSERT INTO chapters (id, number, title, subtitle, text_content, video_url, video_title)
VALUES
(4, 4, 'الأصحاح الرابع', 'المسيح والسامرية عند بئر يعقوب، وشفاء ابن خادم الملك', 'نص الأصحاح الرابع المبارك: حديث المسيح مع المرأة السامرية عن ماء الحياة والسجود بالروح والحق.', '', ''),
(5, 5, 'الأصحاح الخامس', 'شفاء مريض بركة بيت حسدا يوم السبت، وسلطان الابن', 'نص الأصحاح الخامس المبارك: معجزة بركة بيت حسدا وشفاء المريض بعد ٣٨ سنة.', '', ''),
(6, 6, 'الأصحاح السادس', 'معجزة إشباع الخمسة آلاف، والمسيح خبز الحياة', 'نص الأصحاح السادس المبارك: إشباع الجموع من خمس خبزات وسمكتين، وأنا هو خبز الحياة النازل من السماء.', '', ''),
(7, 7, 'الأصحاح السابع', 'يسوع في عيد المظال: إن عطش أحد فليقبل إليّ ويشرب', 'نص الأصحاح السابع المبارك: تعليم الرب يسوع في الهيكل ودعوته لكل عطشان.', '', ''),
(8, 8, 'الأصحاح الثامن', 'المرأة الممسكة في زنا، وأنا هو نور العالم والحق يحرركم', 'نص الأصحاح الثامن المبارك: من كان منكم بلا خطية فليرمها أولاً بحجر، وأنا هو نور العالم.', '', ''),
(9, 9, 'الأصحاح التاسع', 'شفاء المولود أعمى عند بركة سلوام', 'نص الأصحاح التاسع المبارك: معجزة فتح عيني المولود أعمى واعترافه بالمسيح.', '', ''),
(10, 10, 'الأصحاح العاشر', 'أنا هو الراعي الصالح، والراعي يبذل نفسه عن الخراف', 'نص الأصحاح العاشر المبارك: خرافي تسمع صوتي وأنا أعرفها فتتبعني وأنا أعطيها حياة أبدية.', '', ''),
(11, 11, 'الأصحاح الحادي عشر', 'إقامة لعازر من بين الأموات بعد أربعة أيام', 'نص الأصحاح الحادي عشر المبارك: أنا هو القيامة والحياة، من آمن بي ولو مات فسيحيا.', '', ''),
(12, 12, 'الأصحاح الثاني عشر', 'سكب الطيب في بيت عنيا، ودخول أورشليم الانتصاري', 'نص الأصحاح الثاني عشر المبارك: مريم تدهن قدمي يسوع بالطيب، ودخول المسيح أورشليم ملكاً وادعاً.', '', ''),
(13, 13, 'الأصحاح الثالث عشر', 'غسل أرجل التلاميذ في العلية، ووصية المحبة الجديدة', 'نص الأصحاح الثالث عشر المبارك: يسوع يغسل أرجل تلاميذه معطياً مثالاً في التواضع والمحبة.', '', ''),
(14, 14, 'الأصحاح الرابع عشر', 'أنا هو الطريق والحق والحياة، والوعد بالمعزي الروح القدس', 'نص الأصحاح الرابع عشر المبارك: لا تضطرب قلوبكم.. أنا هو الطريق والحق والحياة.', '', ''),
(15, 15, 'الأصحاح الخامس عشر', 'أنا الكرمة الحقيقية وأنتم الأغصان، اثبتوا فيّ', 'نص الأصحاح الخامس عشر المبارك: الثبات في المسيح الكرمة الحقيقية لإعطاء ثمر يدوم.', '', ''),
(16, 16, 'الأصحاح السادس عشر', 'عمل الروح القدس في العالم وفي الكنيسة، وثقة الغلبة', 'نص الأصحاح السادس عشر المبارك: في العالم سيكون لكم ضيق، ولكن ثقوا: أنا قد غلبت العالم.', '', ''),
(17, 17, 'الأصحاح السابع عشر', 'الصلاة الشفاعية الوداعية للرب يسوع المسيح', 'نص الأصحاح السابع عشر المبارك: صلاة السيد المسيح لكي يكون الجميع واحداً كما أنت أيها الآب فيّ وأنا فيك.', '', ''),
(18, 18, 'الأصحاح الثامن عشر', 'القبض على يسوع في البستان، ومحاكمته أمام قيافا وبيلاطس', 'نص الأصحاح الثامن عشر المبارك: تسليم المسيح ومحاكمته واعترافه: مملكتي ليست من هذا العالم.', '', ''),
(19, 19, 'الأصحاح التاسع عشر', 'صلب السيد المسيح، وموته المحيي، ودفنه في القبر الجديد', 'نص الأصحاح التاسع عشر المبارك: آلام الصلب وكلمة الخلاص «قد أُكْمِلَ»، ودفنه بإكرام.', '', ''),
(20, 20, 'الأصحاح العشرون', 'قيامة المسيح المجيدة، وظهوره لمريم المجدلية وللتلاميذ ولتوما', 'نص الأصحاح العشرون المبارك: نصرة القيامة، وسلام لكم، وإيمان توما: «ربي وإلهي».', '', ''),
(21, 21, 'الأصحاح الحادي والعشرون', 'ظهور الرب عند بحيرة طبرية، وسؤال بطرس: أتحبني؟ ورعاية الخراف', 'نص الأصحاح الحادي والعشرون المبارك: صيد السمك الوفير، وحديث المحبة مع بطرس: «ارع غنمي».', '', '')
ON CONFLICT (id) DO NOTHING;

-- ================================================================
-- أسئلة اختبار الأصحاحات
-- ================================================================
INSERT INTO questions (chapter_id, question_text, options_json, correct_index, explanation, points)
VALUES
(1, 'في مطلع الأصحاح الأول: «في البدء كان الكلمة، والكلمة كان عند الله، وكان الكلمة...»؟', '["نبياً", "اللهَ", "ملاكاً", "إنساناً"]'::jsonb, 1, 'يوحنا ١: ١ - وكان الكلمة الله', 10),
(1, 'ماذا كانت الحياة بالنسبة للناس في الأصحاح الأول؟', '["طعام الناس", "نور الناس", "قوة الناس", "فرح الناس"]'::jsonb, 1, 'يوحنا ١: ٤ - فِيهِ كَانَتِ الْحَيَاةُ، وَالْحَيَاةُ كَانَتْ نُورَ النَّاسِ', 10),
(1, 'من هو الإنسان المرسل من الله الذي جاء ليشهد للنور؟', '["بطرس", "يوحنا المعمدان", "أندراوس", "نيقوديموس"]'::jsonb, 1, 'يوحنا ١: ٦ - كَانَ إِنْسَانٌ مُرْسَلٌ مِنَ اللهِ اسْمُهُ يُوحَنَّا', 10),
(2, 'أين حدثت معجزة تحويل الماء إلى خمر؟', '["في أورشليم", "في قانا الجليل", "في كفرناحوم", "في بيت عنيا"]'::jsonb, 1, 'يوحنا ٢: ١ - كَانَ عُرْسٌ فِي قَانَا الْجَلِيلِ', 10),
(2, 'ماذا قالت القديسة العذراء مريم للخدام في عرس قانا الجليل؟', '["اذهبوا واشتروا خمراً", "مهما قال لكم فافعلوه", "لا تقلقوا ولا تخافوا", "أخبروا رئيس المتكإ"]'::jsonb, 1, 'يوحنا ٢: ٥ - قَالَتْ أُمُّهُ لِلْخُدَّامِ: «مَهْمَا قَالَ لَكُمْ فَافْعَلُوهُ»', 10),
(3, 'من هو رئيس اليهود الذي جاء إلى يسوع ليلاً؟', '["قيافا", "حنانيا", "نيقوديموس", "غمالائيل"]'::jsonb, 2, 'يوحنا ٣: ١ - كَانَ إِنْسَانٌ مِنَ الْفَرِّيسِيِّينَ اسْمُهُ نِيقُودِيمُوسُ', 10),
(3, '«لأَنَّهُ هكَذَا أَحَبَّ اللهُ الْعَالَمَ حَتَّى بَذَلَ...»؟', '["ملاكه الشديد", "ابْنَهُ الْوَحِيدَ", "أنبياءه ورسله", "خيرات الأرض"]'::jsonb, 1, 'يوحنا ٣: ١٦ - حَتَّى بَذَلَ ابْنَهُ الْوَحِيدَ لِكَيْ لاَ يَهْلِكَ كُلُّ مَنْ يُؤْمِنُ بِهِ', 10);\n\n-- Private application settings; access is limited to the server service role.\nCREATE TABLE IF NOT EXISTS app_settings (\n  setting_key TEXT PRIMARY KEY,\n  setting_value TEXT\n);\nALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;\n

CREATE TABLE IF NOT EXISTS public.christmas_user_questions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  day_number INT NOT NULL CHECK (day_number BETWEEN 1 AND 7),
  question_id BIGINT NOT NULL,
  wheel_slot INT NOT NULL CHECK (wheel_slot BETWEEN 0 AND 6),
  status TEXT NOT NULL DEFAULT 'assigned'
    CHECK (status IN ('assigned', 'in_progress', 'finished')),
  options_order JSONB,
  questions_data_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  selected_option_id TEXT,
  is_correct BOOLEAN,
  points_awarded INT NOT NULL DEFAULT 0,
  UNIQUE (user_id, day_number)
);
CREATE INDEX IF NOT EXISTS idx_christmas_user_questions_user_status
  ON public.christmas_user_questions (user_id, status);
ALTER TABLE public.christmas_user_questions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.christmas_wheel_results (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  day_number INT NOT NULL CHECK (day_number BETWEEN 1 AND 7),
  wheel_slot INT NOT NULL CHECK (wheel_slot BETWEEN 0 AND 6),
  reward_type TEXT NOT NULL,
  reward_message TEXT NOT NULL,
  bonus_amount INT NOT NULL DEFAULT 0,
  unlock_day_number INT CHECK (unlock_day_number BETWEEN 1 AND 7),
  recharge_amount INT NOT NULL DEFAULT 0,
  bonus_claimed BOOLEAN NOT NULL DEFAULT FALSE,
  unlock_used BOOLEAN NOT NULL DEFAULT FALSE,
  question_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, day_number)
);
ALTER TABLE public.christmas_wheel_results ENABLE ROW LEVEL SECURITY;\n

-- Christmas admin configuration is private and is accessed through the server.
CREATE TABLE IF NOT EXISTS public.christmas_admin_config (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  config_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.christmas_admin_config ENABLE ROW LEVEL SECURITY;

-- Per-exam open and close windows; managed through the authenticated admin API.
CREATE TABLE IF NOT EXISTS public.quiz_exam_periods (
  chapter_id INT PRIMARY KEY REFERENCES public.chapters(id) ON DELETE CASCADE,
  opens_at TIMESTAMPTZ,
  closes_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT quiz_exam_periods_valid_range
    CHECK (opens_at IS NULL OR closes_at IS NULL OR opens_at < closes_at)
);

ALTER TABLE public.quiz_exam_periods ENABLE ROW LEVEL SECURITY;