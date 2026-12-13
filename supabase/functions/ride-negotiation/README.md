# The AI driver

A demo driver is an AI agent, not a rule. When a rider asks for a ride, the
nearest demo driver decides whether he wants it and what he charges, and answers
with his own price and a line in his own voice. The rider answers with a number
in the field the app already has («سعر تقترحه» → «حدّث»), they go a few rounds,
and when they agree the ride is accepted and carries on like any other ride.

Nothing here takes the ride on the rider's behalf, and nothing here sets a fare
from the platform: the number is the driver's, and the rider can always leave it.

## How it is wired

    rides INSERT (status requested)
      └─ trigger rides_ai_driver_offer ──┐
    rides UPDATE (offered_price)         ├─ pg_net ─► edge function ride-negotiation
      └─ trigger rides_ai_driver_counter ┤                │
    ride_messages INSERT (customer)      │                ├─ Gemini: the driver's price and words
      └─ trigger ride_messages_ai_driver_reply ───────────┤
                                                          └─ ride_offers, ride_messages,
                                                             ride_negotiations, rides

Everything the app shows already existed: it polls `ride_offers` every three
seconds while the ride is open, subscribes to `ride_messages` and to the ride
row. The only app change is a card on the ride screen that shows the driver's
last line and opens the thread, so the haggling reads as a conversation while it
is happening.

The function only accepts the service role, which is what the triggers send, so
the app cannot call it with its own token.

## The model

`gemini-4-hydrogen`, the newest Gemini generation's fast model, through the
Interactions API:

- models and model codes: https://ai.google.dev/gemini-api/docs/models
- endpoint and request body: https://ai.google.dev/api/interactions
  (`POST https://generativelanguage.googleapis.com/v1beta/interactions`,
  `x-goog-api-key` header)
- structured output (`response_format` + JSON schema):
  https://ai.google.dev/gemini-api/docs/structured-output

`gemini-4-neon` and `gemini-4-carbon` are in the same generation but this key's
free tier refuses them (`limit: 0 requests per day` and `0 input tokens per
minute`), and the older `gemini-3.8-flash` answered in about 32 seconds on the
same prompt, so the fast one is the right pick for a live conversation.

The model is asked for JSON (`wants_ride`, `floor_price`, `price`, `eta_min`,
`message` on an offer; `action`, `price`, `message` on a counter). The function
keeps the driver honest around it: his floor is his own number, he moves one
small step down per round, never below the floor, never above his last number,
and after four rounds he stops moving.

The newest generation is sometimes busy (`service_unavailable`). The function
retries twice, and if the model still will not answer the driver still answers:
the server writes his line and moves the number by the numbers, so a rider never
sits in front of a dead screen.

## The fence

`public.demo_fence` holds the only accounts the simulation may act for: the ten
demo drivers, the five demo customers, and his own two accounts. A ride from any
other customer is left alone; an admin account is never a driver here.

## The one flag

`app_settings.ai_negotiation_enabled` (`{"enabled": true|false}`) turns the whole
thing off. Every trigger and the function read it first. The older
`demo_sim_enabled` key is off and now drives nothing: it used to wake the silent
auto-accept, which is gone.

## Taking it out

    SUPABASE_DB_URL=... SUPABASE_ACCESS_TOKEN=... PROJECT_REF=... ./scripts/demo-cleanup.sh

Turns the flag off, deletes the demo accounts and everything they own, drops the
tables, triggers and helpers, unschedules the retry job, removes the vault secret
the triggers used, and deletes the function with its `GEMINI_API_KEY`.
