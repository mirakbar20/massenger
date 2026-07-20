// ============================================================
// Supabase Edge Function: Auto-Delete Inactive Accounts
// ============================================================
// Runs on a schedule (e.g., daily via pg_cron or external cron)
// Deletes accounts inactive for 3, 6, 9, or 12 months
// ============================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // Create Supabase client with service role key
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Fail CLOSED: this function performs mass account deletion, so it must
    // refuse to run unless CRON_SECRET is configured AND matches. A missing
    // secret previously skipped the check entirely (fail-open).
    const authHeader = req.headers.get("Authorization");
    const cronSecret = Deno.env.get("CRON_SECRET");

    if (!cronSecret) {
      return new Response(
        JSON.stringify({ error: "Server not configured (CRON_SECRET missing)" }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    if (authHeader !== `Bearer ${cronSecret}`) {
      return new Response(
        JSON.stringify({ error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const results = {
      timestamp: new Date().toISOString(),
      deleted: [] as any[],
      errors: [] as string[],
    };

    // Delete inactive accounts for each threshold
    const thresholds = [3, 6, 9, 12];

    for (const months of thresholds) {
      try {
        const { data, error } = await supabase.rpc("delete_inactive_accounts", {
          months_threshold: months,
        });

        if (error) {
          results.errors.push(`Error for ${months} months: ${error.message}`);
        } else if (data && data.length > 0) {
          results.deleted.push({
            threshold_months: months,
            count: data.length,
            users: data.map((u: any) => ({
              id: u.deleted_user_id,
              username: u.deleted_username,
              last_seen: u.last_seen_at,
            })),
          });
        }
      } catch (err: any) {
        results.errors.push(`Exception for ${months} months: ${err.message}`);
      }
    }

    // Log the results
    console.log("[Auto-Delete] Results:", JSON.stringify(results));

    return new Response(JSON.stringify(results), {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
      },
    });
  } catch (error: any) {
    console.error("[Auto-Delete] Fatal error:", error);

    return new Response(
      JSON.stringify({ error: error.message }),
      {
        status: 500,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
        },
      }
    );
  }
});
