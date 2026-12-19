require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const isProduction = process.env.NODE_ENV === 'production';
const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabaseKey = serviceRoleKey || (!isProduction ? process.env.SUPABASE_KEY : null);

let supabase = null;

if (isProduction && (
  !supabaseUrl
  || supabaseUrl.includes('your-project-id')
  || !serviceRoleKey
)) {
  throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before starting the production server.');
}

if (supabaseUrl && supabaseKey && !supabaseUrl.includes('your-project-id')) {
  supabase = createClient(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  });
  console.log('✅ تم تفعيل الربط السحابي مع Supabase بنجاح باستخدام المفتاح السري!');
} else {
  console.log('ℹ️ لم يتم العثور على مفاتيح Supabase في .env - التطبيق يعمل على قاعدة البيانات المحلية SQLite.');
}

module.exports = supabase;
