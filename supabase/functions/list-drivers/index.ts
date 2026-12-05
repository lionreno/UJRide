import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const secretRaw = Deno.env.get('SUPABASE_SECRET_KEYS');
  const publishableRaw = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
  if (!url || !secretRaw || !publishableRaw) return json({ error: 'Server configuration is incomplete.' }, 500);

  let secretKey: string, publishableKey: string;
  try {
    secretKey = JSON.parse(secretRaw).default;
    publishableKey = JSON.parse(publishableRaw).default;
  } catch {
    return json({ error: 'Server key configuration is invalid.' }, 500);
  }
  if (!secretKey || !publishableKey) return json({ error: 'Supabase API keys are unavailable.' }, 500);

  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\\s+/i, '');
  if (!token) return json({ error: 'يجب تسجيل الدخول بحساب المشرفة.' }, 401);

  const userClient = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  if (authError || !authData.user) return json({ error: 'انتهت جلسة الدخول. سجّلي الدخول مرة أخرى.' }, 401);

  const admin = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: supervisor, error: supervisorError } = await admin.from('profiles')
    .select('role, approval_status').eq('id', authData.user.id).maybeSingle();
  if (supervisorError) {
    console.error('SUPERVISOR PROFILE ERROR:', supervisorError);
    return json({ error: 'تعذر التحقق من صلاحية حساب المشرفة.' }, 500);
  }
  if (!supervisor || supervisor.role !== 'supervisor' || supervisor.approval_status !== 'approved') {
    return json({ error: 'هذه الصفحة متاحة لحساب المشرفة المعتمد فقط.' }, 403);
  }

  const { data: rows, error } = await admin.from('drivers')
    .select('profile_id, profiles!inner(login_identifier, full_name, role, approval_status)')
    .eq('profiles.role', 'driver').order('created_at', { ascending: true });
  if (error) {
    console.error('DRIVERS QUERY ERROR:', error);
    return json({ error: 'تعذر جلب كشف السائقين من قاعدة البيانات.' }, 500);
  }
  const drivers = (rows || []).map((row: any) => ({
    id: row.profiles?.login_identifier || '',
    name: row.profiles?.full_name || '',
    approvalStatus: row.profiles?.approval_status || 'pending',
  }));
  return json({ ok: true, drivers });
});
