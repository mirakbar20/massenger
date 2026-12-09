// ============================================================
// Supabase Edge Function: Auto-Delete Inactive Accounts
// ============================================================
// Runs on a schedule (e.g. daily via pg_cron or an external cron).
// Deletes accounts inactive for 3, 6, 9 or 12 months.
// Fails closed: without CRON_SECRET the function refuses to run.
// ============================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

/** Constant-time string comparison to avoid leaking the cron secret by timing. */
function timingSafeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  const length = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < length; i += 1) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  try {
    const cronSecret = Deno.env.get("CRON_SECRET");
    if (!cronSecret) {
      // An unauthenticated destructive endpoint is worse than a disabled job.
      console.error("[Auto-Delete] CRON_SECRET is not configured; refusing to run.");
      return json({ error: "Endpoint is not configured" }, 503);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!timingSafeEqual(authHeader, `Bearer ${cronSecret}`)) {
      return json({ error: "Unauthorized" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !supabaseServiceKey) {
      console.error("[Auto-Delete] Supabase service credentials are missing.");
      return json({ error: "Endpoint is not configured" }, 503);
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const results = {
      timestamp: new Date().toISOString(),
      deletedCounts: {} as Record<string, number>,
      failedThresholds: [] as number[],
    };

    for (const months of [3, 6, 9, 12]) {
      try {
        const { data, error } = await supabase.rpc("delete_inactive_accounts", {
          months_threshold: months,
        });
        if (error) {
          console.error(`[Auto-Delete] ${months} months failed:`, error.message);
          results.failedThresholds.push(months);
          continue;
        }
        results.deletedCounts[String(months)] = Array.isArray(data) ? data.length : 0;
      } catch (error) {
        console.error(`[Auto-Delete] ${months} months crashed:`, error);
        results.failedThresholds.push(months);
      }
    }

    console.log("[Auto-Delete] Results:", JSON.stringify(results));
    return json(results);
  } catch (error) {
    console.error("[Auto-Delete] Fatal error:", error);
    return json({ error: "Internal server error" }, 500);
  }
});
