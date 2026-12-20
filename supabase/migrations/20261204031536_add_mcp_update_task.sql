-- Add the explicit update scope without changing any existing token. Tokens
-- must be reissued with tasks:update before they can use the new tool.
alter table public.mcp_tokens drop constraint mcp_tokens_scopes_check;
alter table public.mcp_tokens add constraint mcp_tokens_scopes_check check (
    cardinality(scopes) between 1 and 3
    and scopes <@ array['tasks:read', 'tasks:create', 'tasks:update']
);

create or replace function public.mcp_issue_token(
    p_user_id uuid,
    p_name text,
    p_token_hash text,
    p_token_prefix text,
    p_scopes text[],
    p_expires_days integer,
    p_timezone text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_now timestamptz := now();
    v_name text := btrim(coalesce(p_name, ''));
    v_active integer;
    v_token public.mcp_tokens;
begin
    if p_user_id is null then
        raise exception 'MCP_USER_REQUIRED' using errcode = '22023';
    end if;

    if char_length(v_name) not between 1 and 60
        or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
        or p_token_prefix is null or p_token_prefix !~ '^tsk_mcp_[A-Za-z0-9_-]{8}$'
        or p_scopes is null
        or cardinality(p_scopes) not between 1 and 3
        or not (p_scopes <@ array['tasks:read', 'tasks:create', 'tasks:update'])
        or cardinality(p_scopes) <> (select count(distinct s) from unnest(p_scopes) as s)
        or p_expires_days is null or p_expires_days not between 1 and 365
        or p_timezone is null or char_length(p_timezone) not between 1 and 64
        or not exists (
            select 1 from pg_catalog.pg_timezone_names z where z.name = p_timezone
        )
    then
        return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
    end if;

    perform pg_advisory_xact_lock(hashtextextended('mcp_issue_token:' || p_user_id::text, 0));

    select count(*) into v_active
    from public.mcp_tokens t
    where t.user_id = p_user_id
      and t.revoked_at is null
      and t.expires_at > now();

    if v_active >= 5 then
        return jsonb_build_object('ok', false, 'code', 'TOKEN_LIMIT');
    end if;

    insert into public.mcp_tokens (
        user_id, name, token_prefix, token_hash, scopes, timezone, created_at, expires_at
    ) values (
        p_user_id, v_name, p_token_prefix, p_token_hash, p_scopes, p_timezone,
        v_now, v_now + make_interval(days => p_expires_days)
    ) returning * into v_token;

    perform public.mcp_write_audit(
        p_user_id, v_token.id, v_token.token_prefix, 'token_issued', null, true, null, null, null, null
    );

    delete from public.mcp_audit_logs a
    where a.user_id = p_user_id
      and a.created_at < now() - interval '180 days';

    return jsonb_build_object(
        'ok', true,
        'token', jsonb_build_object(
            'id', v_token.id,
            'name', v_token.name,
            'prefix', v_token.token_prefix,
            'scopes', v_token.scopes,
            'timezone', v_token.timezone,
            'created_at', v_token.created_at,
            'expires_at', v_token.expires_at,
            'last_used_at', v_token.last_used_at,
            'revoked_at', v_token.revoked_at,
            'revoked_via', v_token.revoked_via
        )
    );
end;
$$;

revoke execute on function public.mcp_issue_token(uuid, text, text, text, text[], integer, text)
    from public, anon, authenticated;
grant execute on function public.mcp_issue_token(uuid, text, text, text, text[], integer, text)
    to service_role;

create or replace function public.mcp_update_task(
    p_user_id uuid,
    p_token_id uuid,
    p_request_id text,
    p_task_id uuid,
    p_arg_keys text[],
    p_title text,
    p_date date,
    p_scheduled_start time,
    p_estimated_minutes integer,
    p_set_title boolean,
    p_set_date boolean,
    p_set_scheduled_start boolean,
    p_set_estimated_minutes boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_token public.mcp_tokens;
    v_title text := btrim(coalesce(p_title, ''));
    v_task public.tasks;
begin
    v_token := public.mcp_require_token(p_user_id, p_token_id, 'tasks:update');

    if p_task_id is null
        or not (coalesce(p_set_title, false) or coalesce(p_set_date, false)
            or coalesce(p_set_scheduled_start, false) or coalesce(p_set_estimated_minutes, false))
        or (coalesce(p_set_title, false) and char_length(v_title) not between 1 and 200)
        or (coalesce(p_set_date, false) and p_date is null)
        or (coalesce(p_set_scheduled_start, false) and p_scheduled_start is null)
        or (coalesce(p_set_estimated_minutes, false) and (p_estimated_minutes is null or p_estimated_minutes not between 0 and 1440))
    then
        perform public.mcp_write_audit(
            p_user_id, p_token_id, v_token.token_prefix, 'tool_call', 'taskel_update_task',
            false, 'INVALID_INPUT', p_task_id, p_arg_keys, p_request_id
        );
        return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
    end if;

    update public.tasks t
    set title = case when coalesce(p_set_title, false) then v_title else t.title end,
        date = case when coalesce(p_set_date, false) then p_date else t.date end,
        scheduled_start = case when coalesce(p_set_scheduled_start, false) then p_scheduled_start else t.scheduled_start end,
        estimated_minutes = case when coalesce(p_set_estimated_minutes, false) then p_estimated_minutes else t.estimated_minutes end
    where t.id = p_task_id
      and t.user_id = p_user_id
      and t.status <> 'skipped'
      and public.mcp_in_scope(p_user_id, t.project_id)
    returning t.* into v_task;

    if not found then
        perform public.mcp_write_audit(
            p_user_id, p_token_id, v_token.token_prefix, 'tool_call', 'taskel_update_task',
            false, 'NOT_FOUND', p_task_id, p_arg_keys, p_request_id
        );
        return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
    end if;

    perform public.mcp_write_audit(
        p_user_id, p_token_id, v_token.token_prefix, 'tool_call', 'taskel_update_task',
        true, null, p_task_id, p_arg_keys, p_request_id
    );

    return jsonb_build_object('ok', true, 'task', public.mcp_task_json(v_task.id));
end;
$$;

revoke execute on function public.mcp_update_task(
    uuid, uuid, text, uuid, text[], text, date, time, integer, boolean, boolean, boolean, boolean
) from public, anon, authenticated;
grant execute on function public.mcp_update_task(
    uuid, uuid, text, uuid, text[], text, date, time, integer, boolean, boolean, boolean, boolean
) to service_role;
