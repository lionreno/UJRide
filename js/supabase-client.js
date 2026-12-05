/*
 * UJRide - Supabase browser client configuration
 * Primary project: UJRide-Database.
 * The publishable key is intended for browser use.
 * Never place a Supabase secret/service-role key in this file.
 */
(function (global) {
  'use strict';

  const SUPABASE_URL = 'https://apcxbnnnsfdunzvebhnd.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_BxeyFkWKiQy184c_KvYrxQ_vHyU5tQ1';

  global.UJRIDE_SUPABASE_URL = SUPABASE_URL;
  global.UJRIDE_SUPABASE_ANON_KEY = SUPABASE_PUBLISHABLE_KEY;

  if (!global.supabase || typeof global.supabase.createClient !== 'function') {
    console.error('[UJRide] Supabase JS library is not loaded. Load the Supabase v2 UMD bundle before js/supabase-client.js.');
    global.UJRideSupabase = null;
    return;
  }

  if (!global.UJRideSupabase) {
    global.UJRideSupabase = global.supabase.createClient(
      SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      }
    );
  }
})(window);
