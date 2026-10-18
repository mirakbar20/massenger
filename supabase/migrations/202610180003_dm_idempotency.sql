-- ============================================================
-- 202610180003_dm_idempotency.sql
-- Фаза 1 (hardening): открытие одного и того же DM не должно создавать
-- дубликаты чатов. Дубликаты ломают дедупликацию списка чатов и deep links
-- из push-уведомлений («Чат не найден»).
--
-- Идемпотентно: можно применять повторно.
-- ============================================================

create or replace function public.create_dm_chat(p_chat_id uuid, p_recipient_id uuid)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_existing_chat_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if p_recipient_id is null or p_recipient_id = auth.uid() then
    raise exception 'Invalid recipient';
  end if;

  -- Сериализуем одновременные вызовы для одной и той же пары пользователей:
  -- два устройства не смогут создать два DM параллельно.
  perform pg_advisory_xact_lock(
    hashtextextended(
      least(auth.uid()::text, p_recipient_id::text)
        || '>' || greatest(auth.uid()::text, p_recipient_id::text),
      0
    )
  );

  -- Берём самый «живой» существующий DM: с последним сообщением, иначе
  -- последний обновлённый/созданный. Это тот же чат, который показывает
  -- дедуплицированный список.
  select c.id
    into v_existing_chat_id
  from public.chats c
  join public.chat_participants me
    on me.chat_id = c.id and me.user_id = auth.uid()
  join public.chat_participants them
    on them.chat_id = c.id and them.user_id = p_recipient_id
  where c.type = 'dm'
    and (select count(*) from public.chat_participants cp where cp.chat_id = c.id) = 2
  order by coalesce(
    (select max(m.created_at) from public.messages m where m.chat_id = c.id),
    c.updated_at,
    c.created_at
  ) desc
  limit 1;

  if v_existing_chat_id is not null then
    return v_existing_chat_id;
  end if;

  insert into public.chats (id, type) values (p_chat_id, 'dm');
  insert into public.chat_participants (chat_id, user_id)
  values (p_chat_id, auth.uid()), (p_chat_id, p_recipient_id);

  return p_chat_id;
end;
$$;

revoke all on function public.create_dm_chat(uuid, uuid) from public;
revoke all on function public.create_dm_chat(uuid, uuid) from anon;
grant execute on function public.create_dm_chat(uuid, uuid) to authenticated;
