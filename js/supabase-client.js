/*
 * UJRide - Supabase browser client configuration
 * Staging project: UJRide-Staging.
 * The publishable key is intended for browser use.
 * Never place a Supabase secret/service-role key in this file.
 */
(function (global) {
  'use strict';

  const SUPABASE_URL = 'https://kpffnwoaznrkvkekhmfj.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_k8cdhQ5JtAfFTwK7-BPRkw_rF2NZDwH';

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
          detectSessionInUrl: true,
          // Isolate each portal's auth identity to its browser tab.
          // sessionStorage survives navigation and refresh in this tab only.
          storage: window.sessionStorage
        }
      }
    );
  }
})(window);
