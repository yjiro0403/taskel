export type TaskStatus = 'open' | 'in_progress' | 'done' | 'skipped';

export type GoalType = 'yearly' | 'monthly' | 'weekly';
export type GoalStatus = 'pending' | 'in_progress' | 'achieved' | 'missed' | 'cancelled';

export interface Goal {
    id: string; // UUID
    userId: string;
    type: GoalType;
    title: string;
    description?: string; // Markdown supported

    // Scope / Period
    assignedYear: string; // "2024"
    assignedMonth?: string; // "2024-01" (Required for Monthly/Weekly)
    assignedWeek?: string; // "2024-W01" (Required for Weekly)

    // Status & Progress
    status: GoalStatus;
    progress: number; // 0-100 (Auto-calculated from sub-items or Manual)

    // Relations
    parentGoalId?: string; // Weekly -> Monthly -> Yearly
    projectId?: string;

    // AI & Metadata
    priority: 1 | 2 | 3 | 4 | 5; // 5 = Highest
    tags?: string[];

    // Reflection & AI Analysis
    reflection?: string; // User's self-review after period ends
    aiAnalysis?: {
        complexity?: 'high' | 'medium' | 'low'; // AI estimated difficulty
        feedback?: string; // AI coaching comment
        suggestedBreakdown?: string[]; // AI proposed sub-goals/tasks
        keyResults?: string[]; // Success criteria
    };

    createdAt: number;
    updatedAt: number;
}


export type HubRole = 'owner' | 'admin' | 'member' | 'viewer';

export interface Task {
    id: string;
    userId: string;
    title: string;
    assigneeId?: string; // NEW: User assigned to the task
    reporterId?: string; // NEW: User who created the task (if different from userId/owner)
    sectionId: string;
    date: string;
    status: TaskStatus;
    estimatedMinutes: number;
    actualMinutes: number;
    /** Closed minutes within actualMinutes that AI worked. */
    aiMinutes?: number;
    /** AI minutes finished in the current run, folded into aiMinutes on stop. */
    segmentAiMinutes?: number;
    /** Who the current or next timer segment belongs to. */
    workActor?: 'human' | 'ai';
    /** When the current open segment started. */
    actorSince?: number;
    startedAt?: number; // timestamp
    completedAt?: number; // timestamp
    scheduledStart?: string; // HH:mm
    externalLink?: string;
    parentGoalId?: string; // NEW: Link to a Weekly Goal (Execution contributes to Goal)
    aiTags?: string[]; // NEW: AI automatically assigned tags
    projectId?: string; // NEW: Link to Project
    milestoneId?: string; // NEW: Link to Project Milestone
    routineId?: string; // NEW: Link to source Routine (for virtual task matching)
    assignedWeek?: string; // NEW: YYYY-Www for Weekly Goals
    assignedMonth?: string; // NEW: YYYY-MM for Monthly Goals
    assignedYear?: string; // NEW: YYYY for Yearly Goals
    assignedDate?: string; // NEW: YYYY-MM-DD for Daily Goals
    score?: number; // Priority Score
    order: number;
    tags?: string[];
    memo?: string;
    checklist?: ChecklistItem[]; // 持ち物リスト（NEW）
    attachments?: Attachment[];
    createdAt?: number;
    updatedAt?: number;
    // Taskel AI (ai-workspace)
    aiStatus?: 'pending' | 'processing' | 'completed' | 'error';
    aiError?: string;
    aiCompletedAt?: number;
    commentCount?: number;
    isVirtual?: boolean;
}

// 持ち物リストの1項目。タスクの checklist (jsonb) に配列で保持され、並び順は配列順。
export interface ChecklistItem {
    id: string; // UUID（配列内での識別用。DBのPKではない）
    name: string;
    checked: boolean;
}

// 「毎回持っていくもの」のテンプレート。タスクへは適用時にコピーされる。
export interface ItemTemplate {
    id: string; // UUID
    userId: string;
    name: string;
    items: string[]; // 持ち物名のリスト（チェック状態は持たない）
    createdAt: number;
    updatedAt: number;
}

export interface TaskComment {
    id: string;
    taskId: string;
    userId: string;
    authorType: 'user' | 'ai';
    authorName?: string;
    content: string; // Markdown
    createdAt: number;
    updatedAt: number;
}

export interface WeeklyNote {
    id: string; // YYYY-Www
    userId: string;
    content: string; // Markdown
    updatedAt: number;
}

export interface MonthlyNote {
    id: string; // YYYY-MM
    userId: string;
    content: string; // Markdown
    updatedAt: number;
}

export interface YearlyNote {
    id: string; // YYYY
    userId: string;
    content: string; // Markdown
    updatedAt: number;
}

export interface Attachment {
    id: string;
    url: string;
    path: string; // Storage path for deletion
    name: string;
    type: 'image' | 'file';
    size?: number; // bytes
    createdAt: number;
}

export interface Section {
    id: string;
    userId: string;
    name: string;
    startTime?: string; // HH:mm
    endTime?: string; // HH:mm (Optional, defines explicit end. If missing, extends to next section)
    order: number;
}

export interface Project {
    id: string;
    userId: string;
    title: string;
    description: string; // Markdown
    ownerId: string; // NEW: Project owner
    memberIds: string[]; // NEW: List of user IDs with access
    roles?: { [userId: string]: HubRole }; // NEW: Mapping of user IDs to their roles
    status: 'active' | 'completed' | 'archived';
    /** Expected duration for the whole project, in minutes. Unset when undefined. */
    expectedMinutes?: number;
    createdAt: number;
    updatedAt: number;
    milestones?: Milestone[];
}

export interface Milestone {
    id: string;
    title: string;
    description?: string;
    startDate?: string; // YYYY-MM-DD
    endDate?: string; // YYYY-MM-DD
    order: number;
    status: 'open' | 'in_progress' | 'done'; // NEW
}

export type Frequency = 'daily' | 'weekly' | 'monthly' | 'custom';

export interface Routine {
    id: string;
    userId: string;
    title: string;
    frequency: Frequency;
    daysOfWeek?: number[]; // 0=Sun, 1=Mon...
    interval?: number; // For custom interval
    startDate: string; // YYYY-MM-DD (When the routine begins)
    nextRun: string; // YYYY-MM-DD. DB NOT NULL。作成時のスナップショット。表示上の次回日は computeNextRun を使う
    startTime?: string; // HH:mm
    sectionId: string;
    estimatedMinutes: number;
    active: boolean;
    projectId?: string; // NEW
    tags?: string[]; // NEW
    memo?: string; // NEW
}

export interface Tag {
    id: string;
    userId: string;
    name: string;
    memo?: string;
    color?: string;
}


export interface DailyNote {
    id: string; // YYYY-MM-DD
    userId: string;
    content: string; // Markdown
    updatedAt: number;
}

export type AlarmStatus = 'scheduled' | 'fired' | 'dismissed';

// 目覚まし型アラーム（Phase A: Web + DB）。
// Supabase を単一の情報源とし、後続フェーズで Capacitor アプリが同期して
// 端末の AlarmManager に登録する。
export interface Alarm {
    id: string;
    userId: string;
    taskId?: string; // 紐付くタスク。undefined = タスクに紐付かない単発アラーム
    label?: string;
    fireAt: number; // timestamp (ms)
    /**
     * タスク開始時刻の何分前か。undefined = 絶対時刻指定（fireAt をそのまま使う）。
     * 設定されている場合、タスクの開始時刻を動かすと fireAt も DB 側で追従する。
     */
    offsetMinutes?: number;
    snoozeMinutes: number;
    status: AlarmStatus;
    /** Set while a device is sounding this alarm. Absent means it is not ringing. */
    ringingAt?: number;
    createdAt: number;
    updatedAt: number;
}

export type DevicePlatform = 'android' | 'wear_os';

// FCM 端末トークン（Android / Wear OS のプッシュ通知用）。
export interface DeviceToken {
    id: string;
    userId: string;
    fcmToken: string;
    deviceName?: string;
    platform: DevicePlatform;
    updatedAt: number;
}

export interface Invitation {
    id: string;
    projectId: string;
    email?: string;
    role: HubRole;
    inviterId: string;
    status: 'pending' | 'accepted' | 'expired';
    createdAt: number;
    expiresAt: number;
    isReusable?: boolean; // NEW: track if it's a reusable link
}
