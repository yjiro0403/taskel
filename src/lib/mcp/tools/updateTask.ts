import { isCivilDate } from '@/lib/mcp/dates';
import { mcpToolSuccess } from '@/lib/mcp/errors';
import { cleanTaskTitle } from '@/lib/mcp/sanitize';
import { mcpUpdateTaskSchema } from '@/lib/validations/mcp';

import { invalidInput, toolFailure, toTaskItem, type McpToolModule } from './shared';

export const updateTaskTool: McpToolModule = {
    definition: {
        name: 'taskel_update_task',
        description:
            'Update only the supplied fields of one saved personal task. The id must come from a Taskel read result. Virtual routine occurrences and shared-project tasks are not editable and appear as not found. This tool does not change status, project, section, memo, checklist or tags. ' +
            '保存済みの個人タスク 1 件について、指定した項目だけを更新します。id は Taskel の読み取り結果から取得してください。仮想ルーチン予定と共有プロジェクトのタスクは編集できず、見つからないものとして扱います。ステータス、プロジェクト、セクション、メモ、チェックリスト、タグは変更しません。',
        inputSchema: {
            type: 'object',
            properties: {
                id: { type: 'string', format: 'uuid' },
                title: { type: 'string', minLength: 1, maxLength: 200 },
                date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
                scheduled_start: { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' },
                estimated_minutes: { type: 'integer', minimum: 0, maximum: 1440 },
            },
            required: ['id'],
            additionalProperties: false,
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },

    async handle(args, ctx) {
        const parsed = mcpUpdateTaskSchema.safeParse(args);
        if (!parsed.success) {
            return invalidInput();
        }
        const input = parsed.data;
        if (input.date !== undefined && !isCivilDate(input.date)) {
            return invalidInput();
        }
        const setTitle = input.title !== undefined;
        const cleaned = setTitle ? cleanTaskTitle(input.title as string) : null;
        if (cleaned !== null && !cleaned.ok) {
            return invalidInput();
        }

        const result = await ctx.db.updateTask({
            taskId: input.id.toLowerCase(),
            argKeys: Object.keys(input),
            title: cleaned?.title ?? null,
            date: input.date ?? null,
            scheduledStart: input.scheduled_start ?? null,
            estimatedMinutes: input.estimated_minutes ?? null,
            setTitle,
            setDate: input.date !== undefined,
            setScheduledStart: input.scheduled_start !== undefined,
            setEstimatedMinutes: input.estimated_minutes !== undefined,
        });

        if (!result.ok) {
            return toolFailure(result.code);
        }
        return mcpToolSuccess({ task: toTaskItem(result.task) });
    },
};
