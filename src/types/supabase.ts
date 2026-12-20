export type Json =
    | string
    | number
    | boolean
    | null
    | { [key: string]: Json | undefined }
    | Json[];

export type Database = {
    public: {
        Tables: {
            alarms: {
                Row: {
                    created_at: string;
                    fire_at: string;
                    id: string;
                    label: string | null;
                    offset_minutes: number | null;
                    ringing_at: string | null;
                    snooze_minutes: number;
                    status: string;
                    task_id: string | null;
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    created_at?: string;
                    fire_at: string;
                    id?: string;
                    label?: string | null;
                    offset_minutes?: number | null;
                    ringing_at?: string | null;
                    snooze_minutes?: number;
                    status?: string;
                    task_id?: string | null;
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    created_at?: string;
                    fire_at?: string;
                    id?: string;
                    label?: string | null;
                    offset_minutes?: number | null;
                    ringing_at?: string | null;
                    snooze_minutes?: number;
                    status?: string;
                    task_id?: string | null;
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            device_tokens: {
                Row: {
                    device_name: string | null;
                    device_secret_hash: string | null;
                    fcm_token: string;
                    id: string;
                    platform: string;
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    device_name?: string | null;
                    device_secret_hash?: string | null;
                    fcm_token: string;
                    id?: string;
                    platform?: string;
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    device_name?: string | null;
                    device_secret_hash?: string | null;
                    fcm_token?: string;
                    id?: string;
                    platform?: string;
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            attachments: {
                Row: {
                    created_at: string;
                    file_type: Database['public']['Enums']['attachment_file_type'];
                    id: string;
                    name: string;
                    size: number | null;
                    storage_path: string;
                    task_id: string;
                    uploader_id: string;
                    url: string;
                };
                Insert: {
                    created_at?: string;
                    file_type: Database['public']['Enums']['attachment_file_type'];
                    id?: string;
                    name: string;
                    size?: number | null;
                    storage_path: string;
                    task_id: string;
                    uploader_id?: string;
                    url: string;
                };
                Update: {
                    created_at?: string;
                    file_type?: Database['public']['Enums']['attachment_file_type'];
                    id?: string;
                    name?: string;
                    size?: number | null;
                    storage_path?: string;
                    task_id?: string;
                    uploader_id?: string;
                    url?: string;
                };
                Relationships: [];
            };
            analytics_period_plans: {
                Row: {
                    created_at: string;
                    expected_minutes: number | null;
                    id: string;
                    overall_budget_yen: number | null;
                    period_key: string;
                    period_type: Database['public']['Enums']['analytics_period_type'];
                    reflection: string | null;
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    created_at?: string;
                    expected_minutes?: number | null;
                    id?: string;
                    overall_budget_yen?: number | null;
                    period_key: string;
                    period_type: Database['public']['Enums']['analytics_period_type'];
                    reflection?: string | null;
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    created_at?: string;
                    expected_minutes?: number | null;
                    id?: string;
                    overall_budget_yen?: number | null;
                    period_key?: string;
                    period_type?: Database['public']['Enums']['analytics_period_type'];
                    reflection?: string | null;
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            finance_categories: {
                Row: {
                    created_at: string;
                    id: string;
                    label: string;
                    normalized_label: string;
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    created_at?: string;
                    id?: string;
                    label: string;
                    normalized_label?: string;
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    created_at?: string;
                    id?: string;
                    label?: string;
                    normalized_label?: string;
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            finance_entries: {
                Row: {
                    amount_yen: number;
                    category_id: string;
                    category_label_snapshot: string;
                    created_at: string;
                    entry_type: Database['public']['Enums']['finance_entry_type'];
                    id: string;
                    memo: string | null;
                    occurred_on: string;
                    task_id: string | null;
                    task_title_snapshot: string;
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    amount_yen: number;
                    category_id: string;
                    category_label_snapshot: string;
                    created_at?: string;
                    entry_type: Database['public']['Enums']['finance_entry_type'];
                    id?: string;
                    memo?: string | null;
                    occurred_on: string;
                    task_id?: string | null;
                    task_title_snapshot: string;
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    amount_yen?: number;
                    category_id?: string;
                    category_label_snapshot?: string;
                    created_at?: string;
                    entry_type?: Database['public']['Enums']['finance_entry_type'];
                    id?: string;
                    memo?: string | null;
                    occurred_on?: string;
                    task_id?: string | null;
                    task_title_snapshot?: string;
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            finance_category_budgets: {
                Row: {
                    amount_yen: number;
                    category_id: string;
                    created_at: string;
                    id: string;
                    period_key: string;
                    period_type: Database['public']['Enums']['analytics_period_type'];
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    amount_yen: number;
                    category_id: string;
                    created_at?: string;
                    id?: string;
                    period_key: string;
                    period_type: Database['public']['Enums']['analytics_period_type'];
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    amount_yen?: number;
                    category_id?: string;
                    created_at?: string;
                    id?: string;
                    period_key?: string;
                    period_type?: Database['public']['Enums']['analytics_period_type'];
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            finance_preferences: {
                Row: {
                    created_at: string;
                    enabled: boolean;
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    created_at?: string;
                    enabled?: boolean;
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    created_at?: string;
                    enabled?: boolean;
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            goals: {
                Row: {
                    ai_analysis: Json | null;
                    assigned_month: string | null;
                    assigned_week: string | null;
                    assigned_year: string;
                    created_at: string;
                    description: string | null;
                    id: string;
                    parent_goal_id: string | null;
                    priority: number;
                    progress: number;
                    project_id: string | null;
                    reflection: string | null;
                    status: Database['public']['Enums']['goal_status'];
                    tags: string[];
                    title: string;
                    type: Database['public']['Enums']['goal_type'];
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    ai_analysis?: Json | null;
                    assigned_month?: string | null;
                    assigned_week?: string | null;
                    assigned_year: string;
                    created_at?: string;
                    description?: string | null;
                    id?: string;
                    parent_goal_id?: string | null;
                    priority: number;
                    progress?: number;
                    project_id?: string | null;
                    reflection?: string | null;
                    status?: Database['public']['Enums']['goal_status'];
                    tags?: string[];
                    title: string;
                    type: Database['public']['Enums']['goal_type'];
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    ai_analysis?: Json | null;
                    assigned_month?: string | null;
                    assigned_week?: string | null;
                    assigned_year?: string;
                    created_at?: string;
                    description?: string | null;
                    id?: string;
                    parent_goal_id?: string | null;
                    priority?: number;
                    progress?: number;
                    project_id?: string | null;
                    reflection?: string | null;
                    status?: Database['public']['Enums']['goal_status'];
                    tags?: string[];
                    title?: string;
                    type?: Database['public']['Enums']['goal_type'];
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            invitations: {
                Row: {
                    created_at: string;
                    email: string | null;
                    expires_at: string;
                    id: string;
                    inviter_id: string;
                    is_reusable: boolean;
                    project_id: string;
                    role: Database['public']['Enums']['hub_role'];
                    status: Database['public']['Enums']['invitation_status'];
                };
                Insert: {
                    created_at?: string;
                    email?: string | null;
                    expires_at: string;
                    id?: string;
                    inviter_id: string;
                    is_reusable?: boolean;
                    project_id: string;
                    role: Database['public']['Enums']['hub_role'];
                    status?: Database['public']['Enums']['invitation_status'];
                };
                Update: {
                    created_at?: string;
                    email?: string | null;
                    expires_at?: string;
                    id?: string;
                    inviter_id?: string;
                    is_reusable?: boolean;
                    project_id?: string;
                    role?: Database['public']['Enums']['hub_role'];
                    status?: Database['public']['Enums']['invitation_status'];
                };
                Relationships: [];
            };
            mcp_audit_logs: {
                Row: {
                    arg_keys: string[];
                    created_at: string;
                    error_code: string | null;
                    event: string;
                    id: number;
                    ok: boolean;
                    request_id: string | null;
                    target_task_id: string | null;
                    token_id: string | null;
                    token_prefix: string | null;
                    tool: string | null;
                    user_id: string | null;
                };
                Insert: {
                    arg_keys?: string[];
                    created_at?: string;
                    error_code?: string | null;
                    event: string;
                    id?: number;
                    ok: boolean;
                    request_id?: string | null;
                    target_task_id?: string | null;
                    token_id?: string | null;
                    token_prefix?: string | null;
                    tool?: string | null;
                    user_id?: string | null;
                };
                Update: {
                    arg_keys?: string[];
                    created_at?: string;
                    error_code?: string | null;
                    event?: string;
                    id?: number;
                    ok?: boolean;
                    request_id?: string | null;
                    target_task_id?: string | null;
                    token_id?: string | null;
                    token_prefix?: string | null;
                    tool?: string | null;
                    user_id?: string | null;
                };
                Relationships: [];
            };
            mcp_rate_windows: {
                Row: {
                    count: number;
                    token_id: string;
                    window_start: string;
                };
                Insert: {
                    count: number;
                    token_id: string;
                    window_start: string;
                };
                Update: {
                    count?: number;
                    token_id?: string;
                    window_start?: string;
                };
                Relationships: [];
            };
            mcp_task_creations: {
                Row: {
                    created_at: string;
                    idempotency_key: string;
                    request_hash: string;
                    task_id: string | null;
                    token_id: string;
                };
                Insert: {
                    created_at?: string;
                    idempotency_key: string;
                    request_hash: string;
                    task_id?: string | null;
                    token_id: string;
                };
                Update: {
                    created_at?: string;
                    idempotency_key?: string;
                    request_hash?: string;
                    task_id?: string | null;
                    token_id?: string;
                };
                Relationships: [];
            };
            mcp_tokens: {
                Row: {
                    created_at: string;
                    expires_at: string;
                    id: string;
                    last_used_at: string | null;
                    name: string;
                    revoked_at: string | null;
                    revoked_via: string | null;
                    scopes: string[];
                    timezone: string;
                    token_hash: string;
                    token_prefix: string;
                    user_id: string;
                };
                Insert: {
                    created_at?: string;
                    expires_at: string;
                    id?: string;
                    last_used_at?: string | null;
                    name: string;
                    revoked_at?: string | null;
                    revoked_via?: string | null;
                    scopes: string[];
                    timezone: string;
                    token_hash: string;
                    token_prefix: string;
                    user_id: string;
                };
                Update: {
                    created_at?: string;
                    expires_at?: string;
                    id?: string;
                    last_used_at?: string | null;
                    name?: string;
                    revoked_at?: string | null;
                    revoked_via?: string | null;
                    scopes?: string[];
                    timezone?: string;
                    token_hash?: string;
                    token_prefix?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            notes: {
                Row: {
                    content: string;
                    id: string;
                    period_key: string;
                    type: Database['public']['Enums']['note_type'];
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    content?: string;
                    id?: string;
                    period_key: string;
                    type: Database['public']['Enums']['note_type'];
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    content?: string;
                    id?: string;
                    period_key?: string;
                    type?: Database['public']['Enums']['note_type'];
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            profiles: {
                Row: {
                    avatar_url: string | null;
                    created_at: string;
                    display_name: string | null;
                    email: string;
                    id: string;
                    updated_at: string;
                };
                Insert: {
                    avatar_url?: string | null;
                    created_at?: string;
                    display_name?: string | null;
                    email: string;
                    id: string;
                    updated_at?: string;
                };
                Update: {
                    avatar_url?: string | null;
                    created_at?: string;
                    display_name?: string | null;
                    email?: string;
                    id?: string;
                    updated_at?: string;
                };
                Relationships: [];
            };
            project_members: {
                Row: {
                    created_at: string;
                    project_id: string;
                    role: Database['public']['Enums']['hub_role'];
                    user_id: string;
                };
                Insert: {
                    created_at?: string;
                    project_id: string;
                    role?: Database['public']['Enums']['hub_role'];
                    user_id: string;
                };
                Update: {
                    created_at?: string;
                    project_id?: string;
                    role?: Database['public']['Enums']['hub_role'];
                    user_id?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: 'project_members_project_id_fkey';
                        columns: ['project_id'];
                        isOneToOne: false;
                        referencedRelation: 'projects';
                        referencedColumns: ['id'];
                    },
                ];
            };
            projects: {
                Row: {
                    created_at: string;
                    description: string;
                    expected_minutes: number | null;
                    id: string;
                    owner_id: string;
                    status: Database['public']['Enums']['project_status'];
                    title: string;
                    updated_at: string;
                };
                Insert: {
                    created_at?: string;
                    description?: string;
                    expected_minutes?: number | null;
                    id?: string;
                    owner_id: string;
                    status?: Database['public']['Enums']['project_status'];
                    title: string;
                    updated_at?: string;
                };
                Update: {
                    created_at?: string;
                    description?: string;
                    expected_minutes?: number | null;
                    id?: string;
                    owner_id?: string;
                    status?: Database['public']['Enums']['project_status'];
                    title?: string;
                    updated_at?: string;
                };
                Relationships: [];
            };
            routines: {
                Row: {
                    active: boolean;
                    created_at: string;
                    days_of_week: number[] | null;
                    estimated_minutes: number;
                    frequency: Database['public']['Enums']['routine_frequency'];
                    id: string;
                    interval: number | null;
                    memo: string | null;
                    next_run: string;
                    project_id: string | null;
                    section_id: string | null;
                    start_date: string;
                    start_time: string | null;
                    tags: string[];
                    title: string;
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    active?: boolean;
                    created_at?: string;
                    days_of_week?: number[] | null;
                    estimated_minutes?: number;
                    frequency: Database['public']['Enums']['routine_frequency'];
                    id?: string;
                    interval?: number | null;
                    memo?: string | null;
                    next_run: string;
                    project_id?: string | null;
                    section_id?: string | null;
                    start_date: string;
                    start_time?: string | null;
                    tags?: string[];
                    title: string;
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    active?: boolean;
                    created_at?: string;
                    days_of_week?: number[] | null;
                    estimated_minutes?: number;
                    frequency?: Database['public']['Enums']['routine_frequency'];
                    id?: string;
                    interval?: number | null;
                    memo?: string | null;
                    next_run?: string;
                    project_id?: string | null;
                    section_id?: string | null;
                    start_date?: string;
                    start_time?: string | null;
                    tags?: string[];
                    title?: string;
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            sections: {
                Row: {
                    end_time: string | null;
                    id: string;
                    name: string;
                    order: number;
                    start_time: string | null;
                    user_id: string;
                };
                Insert: {
                    end_time?: string | null;
                    id?: string;
                    name: string;
                    order?: number;
                    start_time?: string | null;
                    user_id: string;
                };
                Update: {
                    end_time?: string | null;
                    id?: string;
                    name?: string;
                    order?: number;
                    start_time?: string | null;
                    user_id?: string;
                };
                Relationships: [];
            };
            subscriptions: {
                Row: {
                    created_at: string;
                    current_period_end: string | null;
                    id: string;
                    plan: Database['public']['Enums']['subscription_plan'];
                    status: Database['public']['Enums']['subscription_status'];
                    stripe_customer_id: string | null;
                    stripe_subscription_id: string | null;
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    created_at?: string;
                    current_period_end?: string | null;
                    id?: string;
                    plan?: Database['public']['Enums']['subscription_plan'];
                    status?: Database['public']['Enums']['subscription_status'];
                    stripe_customer_id?: string | null;
                    stripe_subscription_id?: string | null;
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    created_at?: string;
                    current_period_end?: string | null;
                    id?: string;
                    plan?: Database['public']['Enums']['subscription_plan'];
                    status?: Database['public']['Enums']['subscription_status'];
                    stripe_customer_id?: string | null;
                    stripe_subscription_id?: string | null;
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            task_comments: {
                Row: {
                    author_name: string | null;
                    author_type: Database['public']['Enums']['task_author_type'];
                    content: string;
                    created_at: string;
                    id: string;
                    task_id: string;
                    updated_at: string;
                    user_id: string | null;
                };
                Insert: {
                    author_name?: string | null;
                    author_type: Database['public']['Enums']['task_author_type'];
                    content: string;
                    created_at?: string;
                    id?: string;
                    task_id: string;
                    updated_at?: string;
                    user_id?: string | null;
                };
                Update: {
                    author_name?: string | null;
                    author_type?: Database['public']['Enums']['task_author_type'];
                    content?: string;
                    created_at?: string;
                    id?: string;
                    task_id?: string;
                    updated_at?: string;
                    user_id?: string | null;
                };
                Relationships: [];
            };
            item_templates: {
                Row: {
                    created_at: string;
                    id: string;
                    items: Json;
                    name: string;
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    created_at?: string;
                    id?: string;
                    items?: Json;
                    name: string;
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    created_at?: string;
                    id?: string;
                    items?: Json;
                    name?: string;
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            task_tags: {
                Row: {
                    tag_id: string;
                    task_id: string;
                };
                Insert: {
                    tag_id: string;
                    task_id: string;
                };
                Update: {
                    tag_id?: string;
                    task_id?: string;
                };
                Relationships: [];
            };
            tasks: {
                Row: {
                    actor_since: string | null;
                    actual_minutes: number;
                    ai_completed_at: string | null;
                    ai_minutes: number;
                    ai_error: string | null;
                    ai_status: Database['public']['Enums']['task_ai_status'] | null;
                    ai_tags: string[];
                    assigned_date: string | null;
                    assigned_month: string | null;
                    assigned_week: string | null;
                    assigned_year: string | null;
                    assignee_id: string | null;
                    checklist: Json;
                    comment_count: number;
                    completed_at: string | null;
                    created_at: string;
                    date: string | null;
                    estimated_minutes: number;
                    external_link: string | null;
                    id: string;
                    memo: string | null;
                    milestone_id: string | null;
                    order: number;
                    parent_goal_id: string | null;
                    project_id: string | null;
                    reporter_id: string | null;
                    routine_id: string | null;
                    scheduled_start: string | null;
                    score: number | null;
                    section_id: string | null;
                    segment_ai_minutes: number;
                    started_at: string | null;
                    status: Database['public']['Enums']['task_status'];
                    title: string;
                    updated_at: string;
                    user_id: string;
                    work_actor: string;
                };
                Insert: {
                    actor_since?: string | null;
                    actual_minutes?: number;
                    ai_completed_at?: string | null;
                    ai_minutes?: number;
                    ai_error?: string | null;
                    ai_status?: Database['public']['Enums']['task_ai_status'] | null;
                    ai_tags?: string[];
                    assigned_date?: string | null;
                    assigned_month?: string | null;
                    assigned_week?: string | null;
                    assigned_year?: string | null;
                    assignee_id?: string | null;
                    checklist?: Json;
                    comment_count?: number;
                    completed_at?: string | null;
                    created_at?: string;
                    date?: string | null;
                    estimated_minutes?: number;
                    external_link?: string | null;
                    id?: string;
                    memo?: string | null;
                    milestone_id?: string | null;
                    order?: number;
                    parent_goal_id?: string | null;
                    project_id?: string | null;
                    reporter_id?: string | null;
                    routine_id?: string | null;
                    scheduled_start?: string | null;
                    score?: number | null;
                    section_id?: string | null;
                    segment_ai_minutes?: number;
                    started_at?: string | null;
                    status?: Database['public']['Enums']['task_status'];
                    title: string;
                    updated_at?: string;
                    user_id: string;
                    work_actor?: string;
                };
                Update: {
                    actor_since?: string | null;
                    actual_minutes?: number;
                    ai_completed_at?: string | null;
                    ai_minutes?: number;
                    ai_error?: string | null;
                    ai_status?: Database['public']['Enums']['task_ai_status'] | null;
                    ai_tags?: string[];
                    assigned_date?: string | null;
                    assigned_month?: string | null;
                    assigned_week?: string | null;
                    assigned_year?: string | null;
                    assignee_id?: string | null;
                    checklist?: Json;
                    comment_count?: number;
                    completed_at?: string | null;
                    created_at?: string;
                    date?: string | null;
                    estimated_minutes?: number;
                    external_link?: string | null;
                    id?: string;
                    memo?: string | null;
                    milestone_id?: string | null;
                    order?: number;
                    parent_goal_id?: string | null;
                    project_id?: string | null;
                    reporter_id?: string | null;
                    routine_id?: string | null;
                    scheduled_start?: string | null;
                    score?: number | null;
                    section_id?: string | null;
                    segment_ai_minutes?: number;
                    started_at?: string | null;
                    status?: Database['public']['Enums']['task_status'];
                    title?: string;
                    updated_at?: string;
                    user_id?: string;
                    work_actor?: string;
                };
                Relationships: [];
            };
            tags: {
                Row: {
                    color: string | null;
                    created_at: string;
                    id: string;
                    memo: string | null;
                    name: string;
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    color?: string | null;
                    created_at?: string;
                    id?: string;
                    memo?: string | null;
                    name: string;
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    color?: string | null;
                    created_at?: string;
                    id?: string;
                    memo?: string | null;
                    name?: string;
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            user_ui_preferences: {
                Row: {
                    created_at: string;
                    hide_empty_intervals: boolean;
                    timeline_enabled: boolean;
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    created_at?: string;
                    hide_empty_intervals?: boolean;
                    timeline_enabled?: boolean;
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    created_at?: string;
                    hide_empty_intervals?: boolean;
                    timeline_enabled?: boolean;
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            usage_monthly: {
                Row: {
                    ai_messages_count: number;
                    ai_messages_limit: number;
                    month: string;
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    ai_messages_count?: number;
                    ai_messages_limit?: number;
                    month: string;
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    ai_messages_count?: number;
                    ai_messages_limit?: number;
                    month?: string;
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            schedule_intake_settings: {
                Row: {
                    auto_register: boolean;
                    calendar_id: string;
                    default_duration_minutes: number | null;
                    retention_days: number;
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    auto_register?: boolean;
                    calendar_id?: string;
                    default_duration_minutes?: number | null;
                    retention_days?: number;
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    auto_register?: boolean;
                    calendar_id?: string;
                    default_duration_minutes?: number | null;
                    retention_days?: number;
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            schedule_intakes: {
                Row: {
                    audit: Json;
                    candidates: Json;
                    content_hash: string;
                    created_at: string;
                    error_code: string | null;
                    expires_at: string;
                    google_calendar_id: string | null;
                    google_event_id: string | null;
                    google_event_link: string | null;
                    id: string;
                    image_mime: string | null;
                    image_notes: string | null;
                    image_path: string | null;
                    input_tokens: number | null;
                    output_tokens: number | null;
                    purged_at: string | null;
                    raw_text: string | null;
                    reasons: Json;
                    source: string;
                    status: string;
                    task_id: string | null;
                    updated_at: string;
                    user_id: string;
                };
                Insert: {
                    audit?: Json;
                    candidates?: Json;
                    content_hash: string;
                    created_at?: string;
                    error_code?: string | null;
                    expires_at: string;
                    google_calendar_id?: string | null;
                    google_event_id?: string | null;
                    google_event_link?: string | null;
                    id: string;
                    image_mime?: string | null;
                    image_notes?: string | null;
                    image_path?: string | null;
                    input_tokens?: number | null;
                    output_tokens?: number | null;
                    purged_at?: string | null;
                    raw_text?: string | null;
                    reasons?: Json;
                    source: string;
                    status: string;
                    task_id?: string | null;
                    updated_at?: string;
                    user_id: string;
                };
                Update: {
                    audit?: Json;
                    candidates?: Json;
                    content_hash?: string;
                    created_at?: string;
                    error_code?: string | null;
                    expires_at?: string;
                    google_calendar_id?: string | null;
                    google_event_id?: string | null;
                    google_event_link?: string | null;
                    id?: string;
                    image_mime?: string | null;
                    image_notes?: string | null;
                    image_path?: string | null;
                    input_tokens?: number | null;
                    output_tokens?: number | null;
                    purged_at?: string | null;
                    raw_text?: string | null;
                    reasons?: Json;
                    source?: string;
                    status?: string;
                    task_id?: string | null;
                    updated_at?: string;
                    user_id?: string;
                };
                Relationships: [];
            };
            watch_pair_confirm_limits: {
                Row: {
                    consecutive_failures: number;
                    locked_until: string | null;
                    updated_at: string;
                    user_id: string;
                    window_attempts: number;
                    window_started_at: string;
                };
                Insert: {
                    consecutive_failures?: number;
                    locked_until?: string | null;
                    updated_at?: string;
                    user_id: string;
                    window_attempts?: number;
                    window_started_at?: string;
                };
                Update: {
                    consecutive_failures?: number;
                    locked_until?: string | null;
                    updated_at?: string;
                    user_id?: string;
                    window_attempts?: number;
                    window_started_at?: string;
                };
                Relationships: [];
            };
            watch_pairings: {
                Row: {
                    approved_at: string | null;
                    created_at: string;
                    device_name: string | null;
                    expires_at: string;
                    id: string;
                    revoked_at: string | null;
                    secret_hash: string;
                    user_code: string;
                    user_id: string | null;
                };
                Insert: {
                    approved_at?: string | null;
                    created_at?: string;
                    device_name?: string | null;
                    expires_at: string;
                    id?: string;
                    revoked_at?: string | null;
                    secret_hash: string;
                    user_code: string;
                    user_id?: string | null;
                };
                Update: {
                    approved_at?: string | null;
                    created_at?: string;
                    device_name?: string | null;
                    expires_at?: string;
                    id?: string;
                    revoked_at?: string | null;
                    secret_hash?: string;
                    user_code?: string;
                    user_id?: string | null;
                };
                Relationships: [];
            };
        };
        Views: Record<string, never>;
        Functions: {
            accept_invitation: {
                Args: {
                    invite_token: string;
                };
                Returns: string;
            };
            can_access_project: {
                Args: {
                    project_uuid: string;
                };
                Returns: boolean;
            };
            can_access_task: {
                Args: {
                    task_uuid: string;
                };
                Returns: boolean;
            };
            can_manage_project: {
                Args: {
                    project_uuid: string;
                };
                Returns: boolean;
            };
            consume_invitation_send_attempt: {
                Args: Record<PropertyKey, never>;
                Returns: boolean;
            };
            delete_task_attachments: {
                Args: {
                    attachment_ids: string[];
                    task_uuid: string;
                };
                Returns: number;
            };
            list_finance_entries_in_range: {
                Args: {
                    p_end: string;
                    p_limit?: number;
                    p_offset?: number;
                    p_start: string;
                };
                Returns: Database['public']['Tables']['finance_entries']['Row'][];
            };
            mcp_authenticate: {
                Args: {
                    p_token_hash: string;
                };
                Returns: Json;
            };
            mcp_create_task: {
                Args: {
                    p_date: string;
                    p_estimated_minutes: number | null;
                    p_idempotency_key: string | null;
                    p_request_hash: string;
                    p_request_id: string | null;
                    p_scheduled_start: string | null;
                    p_section_id: string | null;
                    p_title: string;
                    p_token_id: string;
                    p_user_id: string;
                };
                Returns: Json;
            };
            mcp_update_task: {
                Args: {
                    p_arg_keys: string[];
                    p_date: string | null;
                    p_estimated_minutes: number | null;
                    p_request_id: string | null;
                    p_scheduled_start: string | null;
                    p_set_date: boolean;
                    p_set_estimated_minutes: boolean;
                    p_set_scheduled_start: boolean;
                    p_set_title: boolean;
                    p_task_id: string;
                    p_title: string | null;
                    p_token_id: string;
                    p_user_id: string;
                };
                Returns: Json;
            };
            mcp_day_snapshot: {
                Args: {
                    p_arg_keys: string[] | null;
                    p_date: string;
                    p_request_id: string | null;
                    p_token_id: string;
                    p_tool?: string;
                    p_user_id: string;
                };
                Returns: Json;
            };
            mcp_get_task: {
                Args: {
                    p_request_id: string | null;
                    p_task_id: string;
                    p_token_id: string;
                    p_user_id: string;
                };
                Returns: Json;
            };
            mcp_in_scope: {
                Args: {
                    p_project_id: string | null;
                    p_user_id: string;
                };
                Returns: boolean;
            };
            mcp_issue_token: {
                Args: {
                    p_expires_days: number;
                    p_name: string;
                    p_scopes: string[];
                    p_timezone: string;
                    p_token_hash: string;
                    p_token_prefix: string;
                    p_user_id: string;
                };
                Returns: Json;
            };
            mcp_list_tokens: {
                Args: {
                    p_user_id: string;
                };
                Returns: Json;
            };
            mcp_log_event: {
                Args: {
                    p_error_code: string | null;
                    p_event: string;
                    p_request_id: string | null;
                    p_token_id: string;
                    p_tool: string | null;
                    p_user_id: string;
                };
                Returns: Json;
            };
            mcp_revoke_token: {
                Args: {
                    p_token_id: string;
                    p_user_id: string;
                    p_via: string;
                };
                Returns: Json;
            };
            mcp_search_tasks: {
                Args: {
                    p_arg_keys: string[] | null;
                    p_date_from: string | null;
                    p_date_to: string | null;
                    p_include_undated: boolean | null;
                    p_limit: number | null;
                    p_request_id: string | null;
                    p_statuses: string[] | null;
                    p_terms: string[] | null;
                    p_token_id: string;
                    p_user_id: string;
                };
                Returns: Json;
            };
            replace_task_finance_entries: {
                Args: {
                    p_entries: Json;
                    p_source_task_id?: string;
                    p_task_id: string;
                };
                Returns: Database['public']['Tables']['finance_entries']['Row'][];
            };
            set_updated_at: {
                Args: Record<PropertyKey, never>;
                Returns: unknown;
            };
            summarize_finance_range: {
                Args: {
                    p_end: string;
                    p_start: string;
                };
                Returns: {
                    expense_count: number;
                    expense_total: string;
                    income_count: number;
                    income_total: string;
                }[];
            };
            watch_pair_confirm: {
                Args: {
                    p_user_code: string;
                    p_user_id: string;
                };
                Returns: Json;
            };
        };
        Enums: {
            analytics_period_type: 'week' | 'month' | 'year';
            attachment_file_type: 'image' | 'file';
            finance_entry_type: 'expense' | 'income';
            goal_status: 'pending' | 'in_progress' | 'achieved' | 'missed' | 'cancelled';
            goal_type: 'yearly' | 'monthly' | 'weekly';
            hub_role: 'owner' | 'admin' | 'member' | 'viewer';
            invitation_status: 'pending' | 'accepted' | 'expired';
            note_type: 'daily' | 'weekly' | 'monthly' | 'yearly';
            project_status: 'active' | 'completed' | 'archived';
            routine_frequency: 'daily' | 'weekly' | 'monthly' | 'custom';
            subscription_plan: 'free' | 'pro' | 'business';
            subscription_status: 'active' | 'past_due' | 'canceled' | 'none';
            task_ai_status: 'pending' | 'processing' | 'completed' | 'error';
            task_author_type: 'user' | 'ai';
            task_status: 'open' | 'in_progress' | 'done' | 'skipped';
        };
        CompositeTypes: Record<string, never>;
    };
};
