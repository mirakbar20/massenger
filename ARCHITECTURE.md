# Architecture — target and current transition

## Current layers

```text
Expo Router screens
  → UI components
  → Zustand stores/hooks
  → Supabase client / LiveKit client
  → Supabase Auth, Postgres, Realtime, Storage, Edge Functions
```

## Target message flow

```text
Composer
  → MessageCommand (client_message_id)
  → local optimistic state
  → durable outbox
  → upload worker (if attachment)
  → idempotent server insert
  → realtime event
  → dedupe/reconcile
  → delivered/read state
```

## Transport abstraction

Current release uses `OnlineTransport` through Supabase. Future offline transport must implement a separate interface; it must not be mixed into current UI code. Possible future transports include Bluetooth, Wi-Fi Direct or external modems, but none is part of P0.

## Data ownership

- UI owns presentation state only.
- Store owns optimistic state, reconciliation and outbox orchestration.
- Supabase owns authorization, canonical data and server timestamps.
- Storage owns binary media; message rows own metadata and references.
- Edge Functions own privileged notifications, moderation jobs and cleanup.

## Canonical message contract

Required fields for the first migration:

```text
id UUID
chat_id UUID
sender_id UUID
client_message_id TEXT
content TEXT
type TEXT
metadata JSONB
status TEXT
created_at TIMESTAMPTZ
edited_at TIMESTAMPTZ NULL
deleted_at TIMESTAMPTZ NULL
```

The exact database names must be verified against the linked Supabase project before migration is applied. Do not make the client support two schemas forever; compatibility fallback is only temporary and must have a removal issue.

## Realtime rules

- Subscribe only to authorized message events.
- Deduplicate by database id and client id.
- Reconcile optimistic rows instead of appending copies.
- Handle insert/update/delete uniformly for all message types.
- Treat reconnect as a sync boundary: fetch changes since cursor, then resume realtime.
