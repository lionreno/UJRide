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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const secretKeysRaw = Deno.env.get('SUPABASE_SECRET_KEYS');
  const publishableKeysRaw = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
  if (!url || !secretKeysRaw || !publishableKeysRaw) {
    return json({ error: 'Server configuration is incomplete.' }, 500);
  }

  let secretKey: string;
  let publishableKey: string;
  try {
    secretKey = JSON.parse(secretKeysRaw).default;
    publishableKey = JSON.parse(publishableKeysRaw).default;
  } catch {
    return json({ error: 'Server key configuration is invalid.' }, 500);
  }
  if (!secretKey || !publishableKey) return json({ error: 'Supabase API keys are unavailable.' }, 500);

  const authHeader = req.headers.get('Authorization') || '';
  const accessToken = authHeader.replace(/^Bearer\s+/i, '');
  if (!accessToken) return json({ error: 'يجب تسجيل الدخول بحساب المشرفة.' }, 401);

  const userClient = createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser(accessToken);
  if (userError || !userData.user) return json({ error: 'انتهت جلسة الدخول. سجّلي الدخول مرة أخرى.' }, 401);

  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: supervisor, error: supervisorError } = await admin
    .from('profiles')
    .select('role, approval_status')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (supervisorError) {
    console.error('SUPERVISOR PROFILE ERROR:', supervisorError);
    return json({ error: 'تعذر التحقق من صلاحية حساب المشرفة.' }, 500);
  }
  if (!supervisor || supervisor.role !== 'supervisor' || supervisor.approval_status !== 'approved') {
    return json({ error: 'هذه الصفحة متاحة لحساب المشرفة المعتمد فقط.' }, 403);
  }

  const { data: rows, error: studentsError } = await admin
    .from('students')
    .select(`
      profile_id,
      campus_branch,
      district,
      home_address,
      latitude,
      longitude,
      schedule_storage_path,
      profiles!inner (
        login_identifier,
        full_name,
        role,
        approval_status
      )
    `)
    .eq('profiles.role', 'student');

  if (studentsError) {
    console.error('STUDENTS QUERY ERROR:', studentsError);
    return json({ error: 'تعذر جلب سجل الطالبات من قاعدة البيانات.' }, 500);
  }

  const students = await Promise.all((rows || []).map(async (row: any) => {
    let scheduleUrl: string | null = null;
    let scheduleName: string | null = null;
    if (row.schedule_storage_path) {
      const path = String(row.schedule_storage_path);
      const { data: signed, error: signedError } = await admin.storage
        .from('student-schedules')
        .createSignedUrl(path, 300);
      if (!signedError && signed?.signedUrl) {
        scheduleUrl = signed.signedUrl;
        scheduleName = path.split('/').pop() || 'schedule';
      } else {
        console.error('SCHEDULE SIGNED URL ERROR:', signedError);
      }
    }
    return {
      id: row.profiles?.login_identifier || '',
      name: row.profiles?.full_name || '',
      campusBranch: row.campus_branch || '',
      district: row.district || '',
      homeAddress: row.home_address || '',
      latitude: row.latitude,
      longitude: row.longitude,
      scheduleUrl,
      scheduleName,
    };
  }));

  return json({ ok: true, students });
});
