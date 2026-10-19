import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  getHeaderSecret,
  hmacSha256Hex,
  stripSignaturePrefix,
  timingSafeEqual,
} from '../_shared/webhookAuth.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-webhook-secret, linear-signature, authorization',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })

// Initialize Supabase Client
const supabaseUrl = Deno.env.get('SUPABASE_URL') as string
const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') as string
const supabase = createClient(supabaseUrl, supabaseServiceRoleKey)

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405)
  }

  const configuredSecret = Deno.env.get('LINEAR_WEBHOOK_SECRET')
  if (!configuredSecret) {
    return json({ error: 'Unauthorized webhook' }, 401)
  }

  // Linear signs the raw body with HMAC-SHA256 and sends the hex digest in
  // Linear-Signature. The shared-secret fallback is kept for manual testing.
  const rawBody = await req.text()
  const signatureHeader = req.headers.get('linear-signature')
  let authorized = false

  if (signatureHeader) {
    const supplied = stripSignaturePrefix(signatureHeader)
    const expected = await hmacSha256Hex(configuredSecret, rawBody)
    authorized = timingSafeEqual(supplied, expected)
  } else {
    const suppliedSecret = getHeaderSecret(req, ['x-webhook-secret'])
    authorized =
      !!suppliedSecret && timingSafeEqual(suppliedSecret, configuredSecret)
  }

  if (!authorized) {
    return json({ error: 'Unauthorized webhook' }, 401)
  }

  try {
    const payload = JSON.parse(rawBody)

    // Linear webhook sends action `create`, `update`, `remove` and type `Issue`
    const action = payload.action
    const type = payload.type

    if (!action || !type) {
      return json({ error: 'Invalid Linear webhook payload' }, 400)
    }

    if (type === 'Issue') {
      // Broadcast over Realtime. The channel send falls back to the Realtime
      // REST endpoint when the function has no websocket connection.
      const result = await supabase
        .channel('integrations')
        .send({
          type: 'broadcast',
          event: 'linear_update',
          payload: {
            issueId: payload.data?.id,
            action: action
          }
        })

      if (result !== 'ok') {
        console.error('[linear-webhook] broadcast failed:', result)
        return json({ error: 'Failed to broadcast update' }, 500)
      }
    }

    return json({ success: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return json({ error: message }, 400)
  }
})
