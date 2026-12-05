import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

const normalizeId = (value: unknown) => String(value ?? '').trim().toLowerCase();
const authEmailFor = (identifier: string) => `${encodeURIComponent(identifier)}@login.ujride.invalid`;
const allowedTypes = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'application/pdf',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv'
]);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const secretKeysRaw = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (!url || !secretKeysRaw) return json({ error: 'Server configuration is incomplete.' }, 500);

  let secretKey: string;
  try {
    const secretKeys = JSON.parse(secretKeysRaw);
    secretKey = secretKeys.default;
  } catch {
    return json({ error: 'Server key configuration is invalid.' }, 500);
  }
  if (!secretKey) return json({ error: 'Default Supabase secret key is unavailable.' }, 500);

  let userId: string | null = null;
  let uploadedPath: string | null = null;
  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  try {
    const contentType = req.headers.get('content-type') || '';
    let body: Record<string, unknown>;
    let scheduleFile: File | null = null;

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      body = Object.fromEntries(
        [...form.entries()].filter(([key, value]) => key !== 'scheduleFile' && typeof value === 'string')
      );
      const fileValue = form.get('scheduleFile');
      if (fileValue instanceof File && fileValue.size > 0) scheduleFile = fileValue;
    } else {
      body = await req.json();
    }

    const loginIdentifier = normalizeId(body.loginIdentifier);
    const password = String(body.password ?? '');
    const fullName = String(body.fullName ?? '').trim();
    const role = String(body.role ?? '');

    if (!loginIdentifier || !fullName || password.length < 8) {
      return json({ error: 'أدخلي جميع البيانات، ويجب ألا تقل كلمة المرور عن 8 أحرف.' }, 400);
    }
    if (!['student', 'driver', 'supervisor'].includes(role)) {
      return json({ error: 'نوع الحساب غير صحيح.' }, 400);
    }

    if (scheduleFile) {
      const mime = scheduleFile.type || 'application/octet-stream';
      if (!allowedTypes.has(mime)) return json({ error: 'صيغة ملف الجدول الدراسي غير مدعومة.' }, 400);
      if (scheduleFile.size > 10 * 1024 * 1024) return json({ error: 'حجم ملف الجدول الدراسي يتجاوز 10 ميجابايت.' }, 400);
    }

    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: authEmailFor(loginIdentifier),
      password,
      email_confirm: true,
      user_metadata: { login_identifier: loginIdentifier, role, full_name: fullName },
    });

    if (createError || !created.user) {
      const duplicate = createError?.message?.toLowerCase().includes('already');
      return json({ error: duplicate ? 'رقم الدخول مستخدم مسبقًا.' : 'تعذر إنشاء الحساب.' }, duplicate ? 409 : 400);
    }

    userId = created.user.id;
    const approval_status = role === 'student' ? 'approved' : 'pending';

    const { error: profileError } = await admin.from('profiles').insert({
      id: userId, login_identifier: loginIdentifier, full_name: fullName, role, approval_status,
    });
    if (profileError) throw new Error('تعذر حفظ بيانات الحساب. تأكدي من إعداد قاعدة البيانات.');

    let roleError: { message: string } | null = null;
    if (role === 'student') {
      let schedule_storage_path: string | null = null;

      if (scheduleFile) {
        const safeName = scheduleFile.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-100) || 'schedule-file';
        uploadedPath = `${userId}/${Date.now()}_${safeName}`;
        const { error: uploadError } = await admin.storage
          .from('student-schedules')
          .upload(uploadedPath, scheduleFile, {
            contentType: scheduleFile.type || 'application/octet-stream',
            upsert: false
          });
        if (uploadError) throw new Error('تعذر رفع الجدول الدراسي إلى التخزين الخاص.');
        schedule_storage_path = uploadedPath;
      }

      const { error } = await admin.from('students').insert({
        profile_id: userId,
        campus_branch: body.campusBranch || null,
        district: body.district || null,
        home_address: body.homeAddress || null,
        latitude: body.latitude !== undefined ? Number(body.latitude) : null,
        longitude: body.longitude !== undefined ? Number(body.longitude) : null,
        schedule_storage_path
      });
      roleError = error;
    } else if (role === 'driver') {
      const { error } = await admin.from('drivers').insert({ profile_id: userId });
      roleError = error;
    } else {
      const { error } = await admin.from('supervisors').insert({ profile_id: userId, zone: body.zone || null });
      roleError = error;
    }

    if (roleError) throw new Error('تعذر حفظ بيانات نوع الحساب.');

    return json({
      ok: true,
      approval_status,
      message: role === 'student'
        ? 'تم إنشاء حساب الطالبة.'
        : 'تم إرسال طلب التسجيل وبانتظار موافقة فريق المشروع.'
    }, 201);
  } catch (error) {
    if (uploadedPath) {
      await admin.storage.from('student-schedules').remove([uploadedPath]).catch(() => {});
    }
    if (userId) {
      await admin.from('profiles').delete().eq('id', userId);
      await admin.auth.admin.deleteUser(userId);
    }
    return json({ error: error instanceof Error ? error.message : 'تعذر معالجة طلب التسجيل.' }, 400);
  }
});
