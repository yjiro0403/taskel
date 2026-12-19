/**
 * Pixel Watch API のレスポンス形。
 *
 * 時計側の共通契約:
 * - 時刻は epoch ms。scheduledStart だけは Web 準拠の "HH:mm" 文字列。
 * - 仮想（ルーチン由来・未実体化）タスクには occurrenceDate (YYYY-MM-DD) を付加し、
 *   時計はそれを start/complete の body にそのまま返す。
 * - checklist は [{id, text, checked}]（内部の ChecklistItem.name を text に写す）。
 * - memo は Markdown 記法を外した文字だけを送る（時計はレンダラを持たない）。
 */

import type { ChecklistItem, Task, TaskStatus } from '@/types';
// Relative runtime import: the vitest "unit" project does not resolve the `@/` alias.
import { normalizeTimeOfDay } from '../alarmTime';

export interface WatchTaskSummary {
    id: string;
    title: string;
    status: TaskStatus;
    /** "HH:mm"（Supabase の "HH:mm:ss" もここで正規化）。予定なしは null。 */
    scheduledStart: string | null;
    estimatedMinutes: number;
    actualMinutes: number;
    /** epoch ms。実施中でなければ null。 */
    startedAt: number | null;
    isVirtual: boolean;
    routineId: string | null;
    /** 仮想タスクのみ: その出現日 (YYYY-MM-DD)。start/complete の body に返す。 */
    occurrenceDate?: string;
}

export interface WatchChecklistItem {
    id: string;
    text: string;
    checked: boolean;
}

export interface WatchTaskDetail extends WatchTaskSummary {
    /** Markdown を外した本文のみ。メモ無しは null。 */
    memo: string | null;
    checklist: WatchChecklistItem[];
    sectionName: string | null;
}

function wholeMinutes(value: number | undefined): number {
    const numeric = Number(value ?? 0);
    return Number.isFinite(numeric) && numeric > 0 ? Math.round(numeric) : 0;
}

export function toWatchTaskSummary(task: Task): WatchTaskSummary {
    const summary: WatchTaskSummary = {
        id: task.id,
        title: task.title,
        status: task.status,
        scheduledStart: task.scheduledStart ? normalizeTimeOfDay(task.scheduledStart) : null,
        estimatedMinutes: wholeMinutes(task.estimatedMinutes),
        actualMinutes: wholeMinutes(task.actualMinutes),
        startedAt: typeof task.startedAt === 'number' && Number.isFinite(task.startedAt) ? task.startedAt : null,
        isVirtual: task.isVirtual === true,
        routineId: task.routineId ?? null,
    };
    if (task.isVirtual === true && task.date) {
        summary.occurrenceDate = task.date;
    }
    return summary;
}

export function toWatchChecklist(items: ChecklistItem[] | undefined): WatchChecklistItem[] {
    return (items ?? []).map((item) => ({
        id: item.id,
        text: item.name,
        checked: item.checked === true,
    }));
}

export function toWatchTaskDetail(task: Task, sectionName: string | null): WatchTaskDetail {
    return {
        ...toWatchTaskSummary(task),
        memo: task.memo ? markdownToPlainText(task.memo) : null,
        checklist: toWatchChecklist(task.checklist),
        sectionName,
    };
}

/**
 * Markdown のメモを時計で読める素の文字列に落とす。
 * 完全なパーサではなく、見出し・強調・リンク等の記法を取り除き本文と改行だけを残す
 * 保守的な変換。崩れた入力でも例外を出さない。
 */
export function markdownToPlainText(markdown: string): string {
    let text = markdown.replace(/\r\n?/g, '\n');

    // フェンス行（``` / ~~~）はマーカー行を改行ごと落とし、コード本文は残す
    text = text.replace(/^[ \t]*(`{3,}|~{3,})[^\n]*$\n?/gm, '');
    // 画像は alt、リンクはラベルを残す
    text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
    text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    // オートリンクは URL を残す
    text = text.replace(/<(https?:\/\/[^>\s]+)>/g, '$1');
    // HTML タグは落とす
    text = text.replace(/<\/?[a-zA-Z][^>]*>/g, '');
    // 水平線（- / * / _ を3つ以上だけの行）は改行ごと落とす。リスト記号の除去より先に行う。
    text = text.replace(/^[ \t]{0,3}([-*_])[ \t]*(?:\1[ \t]*){2,}$\n?/gm, '');
    // 見出し・引用・リスト記号（チェックボックス含む）・番号付きリスト
    text = text.replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '');
    text = text.replace(/^[ \t]{0,3}(?:>[ \t]?)+/gm, '');
    text = text.replace(/^([ \t]*)[-*+][ \t]+(?:\[[ xX]\][ \t]+)?/gm, '$1');
    text = text.replace(/^([ \t]*)\d{1,3}[.)][ \t]+/gm, '$1');
    // 強調・打ち消し・インラインコード
    text = text.replace(/(\*\*\*|___)([^*_]+)\1/g, '$2');
    text = text.replace(/(\*\*|__)([^*_]+)\1/g, '$2');
    text = text.replace(/(\*|_)([^*_\n]+)\1/g, '$2');
    text = text.replace(/~~([^~]+)~~/g, '$1');
    text = text.replace(/`([^`\n]*)`/g, '$1');
    // 空行の連続は1つに畳む
    text = text.replace(/\n{3,}/g, '\n\n');

    return text.trim();
}
