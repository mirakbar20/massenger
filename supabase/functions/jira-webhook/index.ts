import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// Initialize Supabase Client
const supabaseUrl = Deno.env.get('SUPABASE_URL') as string
const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') as string
const supabase = createClient(supabaseUrl, supabaseServiceRoleKey)

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, x-webhook-secret' } })
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } })
  }

  const configuredSecret = Deno.env.get('JIRA_WEBHOOK_SECRET')
  const suppliedSecret = req.headers.get('x-webhook-secret')
  if (!configuredSecret || suppliedSecret !== configuredSecret) {
    return new Response(JSON.stringify({ error: 'Unauthorized webhook' }), { status: 401, headers: { 'Content-Type': 'application/json' } })
  }

  try {
    const payload = await req.json()
    if (!payload?.webhookEvent || !payload?.issue?.key) {
      return new Response(JSON.stringify({ error: 'Invalid Jira webhook payload' }), { status: 400, headers: { 'Content-Type': 'application/json' } })
    }

    // Jira webhook sends `webhookEvent: "jira:issue_updated"` etc.
    const event = payload.webhookEvent

    // Broadcast over Realtime
    await supabase
      .channel('integrations')
      .send({
        type: 'broadcast',
        event: 'jira_update',
        payload: {
          issueKey: payload.issue?.key,
          event: event
        }
      })

    return new Response(JSON.stringify({ success: true }), {
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }
})
