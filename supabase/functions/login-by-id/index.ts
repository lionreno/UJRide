import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});
const normalizeId = (value: unknown) => String(value ?? '').trim().toLowerCase();
const authEmailFor = (identifier: string) => `${encodeURIComponent(identifier)}@login.ujride.invalid`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const publishableKeysRaw = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
  const secretKeysRaw = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (!url || !publishableKeysRaw || !secretKeysRaw) {
    return json({ error: 'Server configuration is incomplete.' }, 500);
  }

  let publishableKey: string;
  let secretKey: string;
  try {
    const publishableKeys = JSON.parse(publishableKeysRaw);
    const secretKeys = JSON.parse(secretKeysRaw);
    publishableKey = publishableKeys.default;
    secretKey = secretKeys.default;
  } catch {
    return json({ error: 'Server key configuration is invalid.' }, 500);
  }
  if (!publishableKey || !secretKey) {
    return json({ error: 'Default Supabase API keys are unavailable.' }, 500);
  }

  try {
    const body = await req.json();
    const loginIdentifier = normalizeId(body.loginIdentifier);
    const password = String(body.password ?? '');
    const role = String(body.role ?? '');
    if (!loginIdentifier || !password || !['student', 'driver', 'supervisor'].includes(role)) {
      return json({ error: 'رقم الدخول أو كلمة المرور غير صحيحة.' }, 400);
    }

    // Authenticate first so the endpoint does not reveal whether an ID exists
    // or whether its account is approved when the password is incorrect.
    const publicClient = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await publicClient.auth.signInWithPassword({
      email: authEmailFor(loginIdentifier), password,
    });
    if (error || !data.user || !data.session) {
      return json({ error: 'رقم الدخول أو كلمة المرور غير صحيحة.' }, 401);
    }

    // Only after proving possession of the password do we disclose approval state.
    const admin = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('id, role, approval_status')
      .eq('id', data.user.id)
      .maybeSingle();

    if (profileError || !profile || profile.role !== role) {
      return json({ error: 'رقم الدخول أو كلمة المرور غير صحيحة.' }, 401);
    }
    if (profile.approval_status !== 'approved') {
      return json({
        error: profile.approval_status === 'rejected'
          ? 'تم رفض طلب الحساب. تواصلي مع فريق المشروع.'
          : 'حسابك بانتظار موافقة فريق المشروع.'
      }, 403);
    }

    return json({ ok: true, session: data.session });
  } catch (_error) {
    return json({ error: 'تعذر تسجيل الدخول حاليًا.' }, 400);
  }
});
