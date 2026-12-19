import { ZodType } from 'zod';

import { ApiError } from '@/lib/api/errors';

/**
 * 時計からの POST は body が空のことがある（開始に occurrenceDate が不要な場合など）。
 * 空 body は {} として検証する以外は parseJsonBody と同じ。
 */
export async function parseWatchJsonBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
    const text = await req.text();
    if (text.trim() === '') {
        return schema.parse({});
    }

    let body: unknown;
    try {
        body = JSON.parse(text);
    } catch {
        throw new ApiError(400, 'Invalid JSON body');
    }
    return schema.parse(body);
}
