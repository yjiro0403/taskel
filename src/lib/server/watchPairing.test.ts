import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
    normalizeWatchUserCode,
    WATCH_USER_CODE_PATTERN,
    watchPairConfirmSchema,
    watchPairStartSchema,
} from '@/lib/validations/watch';
import { generateWatchUserCode, isCrossOriginRequest } from './watchPairing';

describe('watch pairing validations and helpers', () => {
    it('generates 6-character unambiguous uppercase alphanumeric codes', () => {
        for (let i = 0; i < 50; i += 1) {
            const code = generateWatchUserCode();
            expect(code).toMatch(WATCH_USER_CODE_PATTERN);
            expect(code).not.toMatch(/[01ILO]/);
        }
    });

    it('normalizes userCode with spaces, hyphens, and lowercase letters', () => {
        expect(normalizeWatchUserCode('k7p 4qx')).toBe('K7P4QX');
        expect(normalizeWatchUserCode(' k7p-4qx ')).toBe('K7P4QX');
        expect(watchPairConfirmSchema.parse({ userCode: 'k7p 4qx' })).toEqual({
            userCode: 'K7P4QX',
        });
        expect(() => watchPairConfirmSchema.parse({ userCode: 'SHORT' })).toThrow();
        expect(() => watchPairConfirmSchema.parse({ userCode: 'ABC!23' })).toThrow();
    });

    it('validates and lowercases 64-char hex secretHash', () => {
        const upperHash = 'A1B2C3D4'.repeat(8);
        expect(
            watchPairStartSchema.parse({ secretHash: upperHash, deviceName: ' Pixel Watch 3 ' })
        ).toEqual({
            secretHash: upperHash.toLowerCase(),
            deviceName: 'Pixel Watch 3',
        });
        expect(
            watchPairStartSchema.parse({ secretHash: upperHash, deviceName: '   ' })
        ).toEqual({
            secretHash: upperHash.toLowerCase(),
            deviceName: null,
        });
        expect(() => watchPairStartSchema.parse({ secretHash: 'not-a-hash' })).toThrow();
        expect(() => watchPairStartSchema.parse({ secretHash: 'a'.repeat(63) })).toThrow();
    });

    it('detects cross-origin browser requests', () => {
        const sameOrigin = new Request('https://taskel.vercel.app/api/watch/pair/confirm', {
            method: 'POST',
            headers: {
                host: 'taskel.vercel.app',
                origin: 'https://taskel.vercel.app',
            },
        });
        expect(isCrossOriginRequest(sameOrigin)).toBe(false);

        const noOrigin = new Request('https://taskel.vercel.app/api/watch/pair/confirm', {
            method: 'POST',
        });
        expect(isCrossOriginRequest(noOrigin)).toBe(false);

        const crossOrigin = new Request('https://taskel.vercel.app/api/watch/pair/confirm', {
            method: 'POST',
            headers: {
                host: 'taskel.vercel.app',
                origin: 'https://evil.example',
            },
        });
        expect(isCrossOriginRequest(crossOrigin)).toBe(true);
    });
});

describe('watch pairing migration SQL contract', () => {
    const migrationPath = path.resolve(
        process.cwd(),
        'supabase/migrations/20261219153000_watch_pairing.sql'
    );
    const sql = readFileSync(migrationPath, 'utf8');

    it('locks down watch_pairings and watch_pair_confirm_limits to service_role only', () => {
        expect(sql).toContain('alter table public.watch_pairings enable row level security;');
        expect(sql).toContain('revoke all on table public.watch_pairings from public, anon, authenticated;');
        expect(sql).toContain('grant all on table public.watch_pairings to service_role;');

        expect(sql).toContain('alter table public.watch_pair_confirm_limits enable row level security;');
        expect(sql).toContain(
            'revoke all on table public.watch_pair_confirm_limits from public, anon, authenticated;'
        );
        expect(sql).toContain('grant all on table public.watch_pair_confirm_limits to service_role;');
    });

    it('adds device_tokens.platform and persistent confirm rate limit RPC', () => {
        expect(sql).toContain("add column platform text not null default 'android'");
        expect(sql).toContain("check (platform in ('android', 'wear_os'))");
        expect(sql).toContain('create or replace function public.watch_pair_confirm');
        expect(sql).toContain('for update;');
        expect(sql).toContain("interval '1 minute'");
        expect(sql).toContain('v_window_attempts >= 5');
        expect(sql).toContain('v_consecutive_failures >= 5');
        expect(sql).toContain("interval '10 minutes'");
        expect(sql).toContain(
            'revoke execute on function public.watch_pair_confirm(uuid, text) from public, anon, authenticated;'
        );
        expect(sql).toContain(
            'grant execute on function public.watch_pair_confirm(uuid, text) to service_role;'
        );
    });
});
