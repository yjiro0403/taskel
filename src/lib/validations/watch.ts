import { z } from 'zod';

export const WATCH_SECRET_HASH_PATTERN = /^[0-9a-f]{64}$/;
export const WATCH_USER_CODE_PATTERN = /^[A-Z0-9]{6}$/;

export function normalizeWatchUserCode(raw: string): string {
    return raw.replace(/[\s-]+/g, '').toUpperCase();
}

export const watchPairStartSchema = z.object({
    secretHash: z
        .string()
        .trim()
        .transform((value) => value.toLowerCase())
        .refine((value) => WATCH_SECRET_HASH_PATTERN.test(value), {
            message: 'secretHash must be a 64-character hex SHA-256 digest',
        }),
    deviceName: z
        .string()
        .trim()
        .max(200)
        .transform((value) => (value.length > 0 ? value : null))
        .nullable()
        .optional(),
});

export const watchPairConfirmSchema = z.object({
    userCode: z
        .string()
        .transform(normalizeWatchUserCode)
        .refine((value) => WATCH_USER_CODE_PATTERN.test(value), {
            message: 'userCode must be a 6-character alphanumeric code',
        }),
});

export const watchUuidSchema = z.string().uuid();

// --- タスク操作（/api/watch/today, /api/watch/tasks/**） ---

export const WATCH_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const watchDateSchema = z
    .string()
    .regex(WATCH_DATE_PATTERN, { message: 'date must be YYYY-MM-DD' });

/** 仮想（ルーチン由来）タスクの操作は出現日を添えて実体化する。 */
export const watchTaskStartSchema = z.object({
    occurrenceDate: watchDateSchema.optional(),
});

export const watchTaskCompleteSchema = z.object({
    /** 完了対象自身が仮想タスクのときの出現日。 */
    occurrenceDate: watchDateSchema.optional(),
    /** 「完了して次へ」: 続けて開始するタスク。 */
    startNextId: watchUuidSchema.optional(),
    /** startNextId が仮想タスクのときの出現日。 */
    startNextOccurrenceDate: watchDateSchema.optional(),
});

export const watchChecklistPatchSchema = z.object({
    itemId: z.string().min(1).max(200),
    checked: z.boolean(),
    /** 対象が仮想タスクのときの出現日（持ち物があれば実体化してチェックする）。 */
    occurrenceDate: watchDateSchema.optional(),
});
