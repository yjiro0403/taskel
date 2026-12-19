-- 20261219153000_watch_pairing.sql
-- Pixel Watch (Wear OS) pairing, authentication, and persistent confirm rate limits.
--
-- Tables:
--   1. public.watch_pairings:
--      Stores pairing sessions and active/revoked watch device secrets (SHA-256 hex only).
--      A watch becomes usable as soon as approved_at is set (even before an FCM token is
--      registered in device_tokens). Unlinking sets revoked_at and deletes matching
--      device_tokens rows; secret_hash remains unique so a revoked secret cannot be reused
--      to bypass unlinking.
--   2. public.watch_pair_confirm_limits:
--      Persistent per-user rate limit (5 attempts / minute) and brute-force lockout
--      (10 minutes after 5 consecutive failed attempts) for POST /api/watch/pair/confirm.
--   3. public.device_tokens.platform:
--      Distinguishes 'android' and 'wear_os' push tokens.
--
-- Security:
--   * 010_api_role_grants.sql grants default CRUD on new public tables to authenticated.
--     We explicitly revoke all privileges from public, anon, and authenticated on the
--     new tables and RPC so only service_role (Next.js API routes) can access them.

create table public.watch_pairings (
    id uuid primary key default gen_random_uuid(),
    user_code text not null check (user_code ~ '^[A-Z0-9]{6}$'),
    secret_hash text not null unique check (secret_hash ~ '^[0-9a-f]{64}$'),
    device_name text check (device_name is null or char_length(device_name) between 1 and 200),
    user_id uuid references auth.users (id) on delete cascade,
    expires_at timestamptz not null,
    approved_at timestamptz,
    revoked_at timestamptz,
    created_at timestamptz not null default timezone('utc', now()),
    constraint watch_pairings_approval_consistency check (
        (approved_at is null and user_id is null)
        or (approved_at is not null and user_id is not null)
    )
);

comment on table public.watch_pairings is
    'Pixel Watch pairing codes and active/revoked device secrets (SHA-256 hex only). Accessed via service_role only.';

-- Active pending codes must be unique while waiting for confirmation.
create unique index watch_pairings_active_code
    on public.watch_pairings (user_code)
    where approved_at is null and revoked_at is null;

-- Fast listing of a user''s currently paired watches in Web settings.
create index watch_pairings_user_active_idx
    on public.watch_pairings (user_id, approved_at desc)
    where approved_at is not null and revoked_at is null;

alter table public.watch_pairings enable row level security;
revoke all on table public.watch_pairings from public, anon, authenticated;
grant all on table public.watch_pairings to service_role;

create table public.watch_pair_confirm_limits (
    user_id uuid primary key references auth.users (id) on delete cascade,
    window_started_at timestamptz not null default timezone('utc', now()),
    window_attempts integer not null default 0 check (window_attempts >= 0),
    consecutive_failures integer not null default 0 check (consecutive_failures >= 0),
    locked_until timestamptz,
    updated_at timestamptz not null default timezone('utc', now())
);

comment on table public.watch_pair_confirm_limits is
    'Persistent per-user rate limit and lockout state for watch pairing code confirmation.';

alter table public.watch_pair_confirm_limits enable row level security;
revoke all on table public.watch_pair_confirm_limits from public, anon, authenticated;
grant all on table public.watch_pair_confirm_limits to service_role;

-- Device platform for push routing (Android phone vs Wear OS watch).
alter table public.device_tokens
    add column platform text not null default 'android'
    check (platform in ('android', 'wear_os'));

comment on column public.device_tokens.platform is
    'Device platform for push notifications: android or wear_os.';

create index device_tokens_user_platform_idx
    on public.device_tokens (user_id, platform);

-- Atomic confirmation with persistent per-user rate limit (5/min) and 10-minute lockout
-- after 5 consecutive misses. Uses FOR UPDATE on the user''s limit row to serialize
-- concurrent confirm attempts from the same user.
create or replace function public.watch_pair_confirm(
    p_user_id uuid,
    p_user_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_now timestamptz := timezone('utc', now());
    v_limit public.watch_pair_confirm_limits%rowtype;
    v_window_started_at timestamptz;
    v_window_attempts integer;
    v_consecutive_failures integer;
    v_locked_until timestamptz;
    v_retry_after integer;
    v_pairing record;
begin
    if p_user_id is null then
        raise exception 'UNAUTHORIZED' using errcode = '42501';
    end if;

    insert into public.watch_pair_confirm_limits (
        user_id,
        window_started_at,
        window_attempts,
        consecutive_failures,
        locked_until,
        updated_at
    )
    values (p_user_id, v_now, 0, 0, null, v_now)
    on conflict (user_id) do nothing;

    select *
    into v_limit
    from public.watch_pair_confirm_limits
    where user_id = p_user_id
    for update;

    if v_limit.locked_until is not null and v_limit.locked_until > v_now then
        v_retry_after := greatest(1, ceil(extract(epoch from (v_limit.locked_until - v_now)))::integer);
        return jsonb_build_object(
            'status', 'locked',
            'retry_after_seconds', v_retry_after,
            'locked_until', v_limit.locked_until
        );
    end if;

    v_window_started_at := v_limit.window_started_at;
    v_window_attempts := v_limit.window_attempts;
    v_consecutive_failures := v_limit.consecutive_failures;
    v_locked_until := v_limit.locked_until;

    if v_locked_until is not null and v_locked_until <= v_now then
        v_consecutive_failures := 0;
        v_locked_until := null;
    end if;

    if v_window_started_at + interval '1 minute' <= v_now then
        v_window_started_at := v_now;
        v_window_attempts := 0;
    end if;

    if v_window_attempts >= 5 then
        update public.watch_pair_confirm_limits
        set window_started_at = v_window_started_at,
            window_attempts = v_window_attempts,
            consecutive_failures = v_consecutive_failures,
            locked_until = v_locked_until,
            updated_at = v_now
        where user_id = p_user_id;

        v_retry_after := greatest(1, ceil(extract(epoch from ((v_window_started_at + interval '1 minute') - v_now)))::integer);
        return jsonb_build_object(
            'status', 'rate_limited',
            'retry_after_seconds', v_retry_after
        );
    end if;

    v_window_attempts := v_window_attempts + 1;

    update public.watch_pairings
    set user_id = p_user_id,
        approved_at = v_now
    where user_code = p_user_code
      and approved_at is null
      and revoked_at is null
      and expires_at > v_now
    returning id, device_name, approved_at
    into v_pairing;

    if found then
        update public.watch_pair_confirm_limits
        set window_started_at = v_window_started_at,
            window_attempts = v_window_attempts,
            consecutive_failures = 0,
            locked_until = null,
            updated_at = v_now
        where user_id = p_user_id;

        return jsonb_build_object(
            'status', 'approved',
            'pairing_id', v_pairing.id,
            'device_name', v_pairing.device_name,
            'approved_at', v_pairing.approved_at
        );
    end if;

    v_consecutive_failures := v_consecutive_failures + 1;
    if v_consecutive_failures >= 5 then
        v_locked_until := v_now + interval '10 minutes';
    end if;

    update public.watch_pair_confirm_limits
    set window_started_at = v_window_started_at,
        window_attempts = v_window_attempts,
        consecutive_failures = v_consecutive_failures,
        locked_until = v_locked_until,
        updated_at = v_now
    where user_id = p_user_id;

    if v_locked_until is not null then
        v_retry_after := greatest(1, ceil(extract(epoch from (v_locked_until - v_now)))::integer);
        return jsonb_build_object(
            'status', 'locked',
            'retry_after_seconds', v_retry_after,
            'locked_until', v_locked_until
        );
    end if;

    return jsonb_build_object(
        'status', 'invalid_code',
        'remaining_attempts', greatest(0, 5 - v_consecutive_failures)
    );
end;
$$;

revoke execute on function public.watch_pair_confirm(uuid, text) from public, anon, authenticated;
grant execute on function public.watch_pair_confirm(uuid, text) to service_role;
