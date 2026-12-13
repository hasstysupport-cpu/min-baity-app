#!/usr/bin/env bash
# Take the AI driver demo out, completely, in one command.
#
#   SUPABASE_DB_URL=postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
#   SUPABASE_ACCESS_TOKEN=sbp_...
#   PROJECT_REF=<ref>
#   ./scripts/demo-cleanup.sh
#
# It turns the one flag off, deletes the demo accounts and everything they own
# (their rides, offers, chat, negotiations, driver rows and logins), drops the
# negotiation tables and triggers, removes the vault secret the triggers used,
# deletes the ride-negotiation function and its GEMINI_API_KEY.
#
# Nothing here touches a real rider's ride, the admin account, or any account
# outside the fence (public.demo_fence).
set -euo pipefail

: "${SUPABASE_DB_URL:?set SUPABASE_DB_URL to the project Postgres URL}"
: "${SUPABASE_ACCESS_TOKEN:?set SUPABASE_ACCESS_TOKEN to a Supabase personal access token}"
: "${PROJECT_REF:?set PROJECT_REF to the project ref}"

echo "1/5 turning the flag off"
psql "$SUPABASE_DB_URL" -X -q -v ON_ERROR_STOP=1 \
  -c "update public.app_settings set value = '{\"enabled\": false}'::jsonb, updated_at = now() where key = 'ai_negotiation_enabled';"

echo "2/5 deleting the demo accounts and everything they own"
psql "$SUPABASE_DB_URL" -X -q -v ON_ERROR_STOP=1 -f "$(dirname "$0")/demo-cleanup-accounts.sql"

echo "3/5 dropping the negotiation triggers, tables and helpers"
psql "$SUPABASE_DB_URL" -X -q -v ON_ERROR_STOP=1 -f "$(dirname "$0")/demo-cleanup-schema.sql"

echo "4/5 deleting the function"
curl -sS -o /dev/null -w "  function delete: HTTP %{http_code}\n" \
  -X DELETE "https://api.supabase.com/v1/projects/${PROJECT_REF}/functions/ride-negotiation" \
  -H "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN}"

echo "5/5 deleting the Gemini key from the function environment"
curl -sS -o /dev/null -w "  secret delete: HTTP %{http_code}\n" \
  -X DELETE "https://api.supabase.com/v1/projects/${PROJECT_REF}/secrets" \
  -H "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN}" \
  -H "Content-Type: application/json" \
  --data-binary '{"name":"GEMINI_API_KEY"}'

echo "done: the demo accounts, the AI driver and its key are gone."
