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
    const googleApiKey = Deno.env.get('GOOGLE_API_KEY') || Deno.env.get('GEMINI_API_KEY');
    if (!authorization || !supabaseUrl || !anonKey) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!googleApiKey) {
      return new Response(JSON.stringify({ error: 'AI provider is not configured' }), {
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

    const body = await req.json();
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > 16000) {
      return new Response(JSON.stringify({ error: 'Prompt must be 1-16000 characters' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Enforce the workspace plan limit before spending provider tokens.
    let workspaceId = typeof body?.workspaceId === 'string' ? body.workspaceId : null;
    if (!workspaceId) {
      const { data: membership } = await userClient
        .from('workspace_members')
        .select('workspace_id')
        .eq('user_id', user.id)
        .limit(1)
        .maybeSingle();
      workspaceId = membership?.workspace_id || null;
    }
    if (!workspaceId) {
      return new Response(JSON.stringify({ error: 'Создайте рабочее пространство, чтобы использовать AI.' }), {
        status: 402,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: usage, error: usageError } = await userClient.rpc('consume_usage', {
      p_workspace_id: workspaceId,
      p_metric: 'ai_actions',
      p_amount: 1,
    });
    if (usageError) {
      console.error('[ai-chat] usage check failed:', usageError.message);
      return new Response(JSON.stringify({ error: 'Unable to verify AI quota' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const usageRow = Array.isArray(usage) ? usage[0] : usage;
    if (usageRow && usageRow.allowed === false) {
      return new Response(JSON.stringify({
        error: `Лимит AI-действий исчерпан (${usageRow.used}/${usageRow.limit_value}). Обновите тариф.`,
      }), {
        status: 402,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    let providerResponse: Response;
    try {
      providerResponse = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            // Keep the key out of the URL: query strings leak into proxy logs.
            'x-goog-api-key': googleApiKey,
          },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
          signal: controller.signal,
        },
      );
    } finally {
      clearTimeout(timeout);
    }

    const providerBody = await providerResponse.json().catch(() => ({}));
    if (!providerResponse.ok) {
      console.error('[ai-chat] Provider error:', providerResponse.status, providerBody?.error?.message);
      return new Response(JSON.stringify({ error: 'AI provider request failed' }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const text = providerBody?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof text !== 'string' || !text.trim()) {
      return new Response(JSON.stringify({ error: 'AI provider returned an empty response' }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ text: text.trim(), userId: user.id }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error: any) {
    console.error('[ai-chat]', error);
    return new Response(JSON.stringify({ error: 'Unable to process AI request' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
