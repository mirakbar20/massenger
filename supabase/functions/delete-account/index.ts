import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const authorization = req.headers.get('Authorization');
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!authorization || !supabaseUrl || !anonKey || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: 'Account deletion is not configured' }), {
        status: 503,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // Remove the user's uploaded objects before deleting the account. The
    // profile/message cascade removes database rows, but storage is independent.
    for (const bucket of ['chat-media', 'avatars', 'covers']) {
      try {
        let offset = 0;
        while (true) {
          const { data: objects, error: listError } = await adminClient.storage
            .from(bucket)
            .list(user.id, { limit: 100, offset });
          if (listError) {
            console.warn(`[delete-account] ${bucket} list failed:`, listError.message);
            break;
          }
          if (!objects || objects.length === 0) break;
          const paths = objects.map((object) => `${user.id}/${object.name}`);
          const { error: removeError } = await adminClient.storage.from(bucket).remove(paths);
          if (removeError) {
            console.warn(`[delete-account] ${bucket} remove failed:`, removeError.message);
            break;
          }
          if (objects.length < 100) break;
          offset += objects.length;
        }
      } catch (error) {
        console.warn(`[delete-account] ${bucket} cleanup crashed:`, error);
      }
    }

    const { error } = await adminClient.auth.admin.deleteUser(user.id);
    if (error) throw error;

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error: any) {
    console.error('[delete-account]', error);
    return new Response(JSON.stringify({ error: 'Unable to delete account' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
