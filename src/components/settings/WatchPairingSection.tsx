'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocale } from 'next-intl';
import { CheckCircle2, Loader2, RefreshCw, Trash2, Watch } from 'lucide-react';

import { normalizeWatchUserCode, WATCH_USER_CODE_PATTERN } from '@/lib/validations/watch';

interface PairedWatchItem {
    id: string;
    deviceName: string | null;
    approvedAt: number;
    fcmRegistered: boolean;
    fcmUpdatedAt: number | null;
}

interface WatchListResponse {
    ready: boolean;
    devices: PairedWatchItem[];
}

interface ConfirmErrorBody {
    error?: string;
    code?: string;
    retryAfterSeconds?: number;
    remainingAttempts?: number;
}

function readWatchList(body: unknown): WatchListResponse | null {
    if (typeof body !== 'object' || body === null || !('ready' in body) || !('devices' in body)) {
        return null;
    }
    const candidate = body as { ready?: unknown; devices?: unknown };
    if (typeof candidate.ready !== 'boolean' || !Array.isArray(candidate.devices)) {
        return null;
    }
    return {
        ready: candidate.ready,
        devices: candidate.devices as PairedWatchItem[],
    };
}

function formatCodeDisplay(raw: string): string {
    const cleaned = normalizeWatchUserCode(raw).replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (cleaned.length <= 3) {
        return cleaned;
    }
    return `${cleaned.slice(0, 3)} ${cleaned.slice(3)}`;
}

const COPY = {
    ja: {
        title: 'Pixel Watch（Wear OS）',
        subtitle: '腕時計に表示された 6 文字のコードを入力して連携します。連携済みの腕時計はいつでも解除できます。',
        notReady: '腕時計連携の準備がまだ完了していません（マイグレーション未適用）。',
        codeLabel: '腕時計に表示されたコード',
        codePlaceholder: '例: K7P 4QX',
        codeHint: '英数字 6 文字（スペースやハイフンは自動で無視されます・10 分間有効）',
        submit: '連携する',
        submitting: '確認中...',
        pairedSuccess: (name: string) => `「${name}」と連携しました。腕時計の画面が自動で切り替わります。`,
        defaultWatchName: 'Pixel Watch',
        connectedHeading: '連携中の腕時計',
        refresh: '再読み込み',
        loading: '読み込み中...',
        loadError: '連携中の腕時計を取得できませんでした。',
        retry: '再試行',
        empty: '連携中の腕時計はありません。',
        pairedAt: '連携日時',
        fcmReady: 'アラーム通知: 準備完了',
        fcmPending: 'アラーム通知: 待機中（タスク操作は利用可）',
        unlink: '連携解除',
        unlinking: '解除中...',
        unlinkConfirm: 'この腕時計の連携を解除しますか？解除すると腕時計は再連携が必要になります。',
        unlinkError: '連携解除に失敗しました。時間をおいてもう一度お試しください。',
        errUnauthorized: 'ログインが必要です。再度ログインしてからお試しください。',
        errNotReady: 'サーバーの準備がまだ完了していません。',
        errInvalidCode: 'コードが正しくないか、有効期限が切れています。腕時計の画面を確認して再入力してください。',
        errRateLimited: (sec: number) => `試行回数の上限に達しました。約 ${sec} 秒後にもう一度お試しください。`,
        errLocked: (min: number) => `失敗が続いたため一時的にロックされています。約 ${min} 分後にもう一度お試しください。`,
        errGeneric: '連携に失敗しました。もう一度お試しください。',
    },
    en: {
        title: 'Pixel Watch (Wear OS)',
        subtitle: 'Enter the 6-character code shown on your watch to pair it. You can unlink paired watches here at any time.',
        notReady: 'Watch pairing is not ready yet on the server.',
        codeLabel: 'Pairing code from your watch',
        codePlaceholder: 'e.g. K7P 4QX',
        codeHint: '6 alphanumeric characters (spaces and hyphens are ignored; valid for 10 minutes)',
        submit: 'Pair Watch',
        submitting: 'Verifying...',
        pairedSuccess: (name: string) => `Paired with "${name}". Your watch will switch screens automatically.`,
        defaultWatchName: 'Pixel Watch',
        connectedHeading: 'Connected Watches',
        refresh: 'Refresh',
        loading: 'Loading...',
        loadError: 'Failed to load connected watches.',
        retry: 'Retry',
        empty: 'No watches are currently paired.',
        pairedAt: 'Paired at',
        fcmReady: 'Alarm push: Ready',
        fcmPending: 'Alarm push: Pending (tasks are ready to use)',
        unlink: 'Unlink',
        unlinking: 'Unlinking...',
        unlinkConfirm: 'Unlink this watch? The watch will require pairing again before it can access Taskel.',
        unlinkError: 'Failed to unlink the watch. Please try again.',
        errUnauthorized: 'Please sign in and try again.',
        errNotReady: 'Server is not ready for watch pairing yet.',
        errInvalidCode: 'Code is invalid or expired. Check your watch screen and try again.',
        errRateLimited: (sec: number) => `Too many attempts. Please try again in about ${sec} seconds.`,
        errLocked: (min: number) => `Temporarily locked after repeated failures. Try again in about ${min} minutes.`,
        errGeneric: 'Pairing failed. Please try again.',
    },
} as const;

export default function WatchPairingSection() {
    const locale = useLocale();
    const copy = locale === 'en' ? COPY.en : COPY.ja;
    const dateLocale = locale === 'en' ? 'en-US' : 'ja-JP';

    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [ready, setReady] = useState(true);
    const [devices, setDevices] = useState<PairedWatchItem[]>([]);
    const [reloadKey, setReloadKey] = useState(0);

    const [codeInput, setCodeInput] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [confirmError, setConfirmError] = useState<string | null>(null);
    const [confirmSuccess, setConfirmSuccess] = useState<string | null>(null);

    const [unlinkingId, setUnlinkingId] = useState<string | null>(null);
    const [unlinkError, setUnlinkError] = useState<string | null>(null);

    const mounted = useRef(true);

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    useEffect(() => {
        let cancelled = false;
        async function loadDevices() {
            setLoading(true);
            setLoadError(false);
            try {
                const response = await fetch('/api/watch/devices', { cache: 'no-store' });
                const parsed = response.ok ? readWatchList(await response.json()) : null;
                if (!parsed) {
                    throw new Error('Failed to load watch devices');
                }
                if (cancelled) return;
                setReady(parsed.ready);
                setDevices(parsed.devices);
            } catch {
                if (!cancelled) {
                    setLoadError(true);
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        }
        void loadDevices();
        return () => {
            cancelled = true;
        };
    }, [reloadKey]);

    const normalizedCode = normalizeWatchUserCode(codeInput);
    const isCodeValid = WATCH_USER_CODE_PATTERN.test(normalizedCode);

    const handleConfirm = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!isCodeValid || submitting || !ready) {
            return;
        }

        setSubmitting(true);
        setConfirmError(null);
        setConfirmSuccess(null);

        try {
            const response = await fetch('/api/watch/pair/confirm', {
                method: 'POST',
                cache: 'no-store',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userCode: normalizedCode }),
            });

            if (!mounted.current) return;

            if (!response.ok) {
                const body = (await response.json().catch(() => null)) as ConfirmErrorBody | null;
                if (response.status === 401) {
                    setConfirmError(copy.errUnauthorized);
                } else if (response.status === 503) {
                    setConfirmError(copy.errNotReady);
                } else if (response.status === 429) {
                    const retrySec = Math.max(1, body?.retryAfterSeconds ?? 60);
                    if (body?.code === 'LOCKED') {
                        setConfirmError(copy.errLocked(Math.max(1, Math.ceil(retrySec / 60))));
                    } else {
                        setConfirmError(copy.errRateLimited(retrySec));
                    }
                } else if (response.status === 400 && body?.code === 'INVALID_CODE') {
                    setConfirmError(copy.errInvalidCode);
                } else {
                    setConfirmError(copy.errGeneric);
                }
                return;
            }

            const data = (await response.json().catch(() => null)) as {
                deviceName?: string | null;
            } | null;
            if (!mounted.current) return;

            const name = data?.deviceName?.trim() || copy.defaultWatchName;
            setConfirmSuccess(copy.pairedSuccess(name));
            setCodeInput('');
            setReloadKey((key) => key + 1);
        } catch {
            if (mounted.current) {
                setConfirmError(copy.errGeneric);
            }
        } finally {
            if (mounted.current) {
                setSubmitting(false);
            }
        }
    };

    const handleUnlink = async (id: string) => {
        if (unlinkingId !== null) return;
        if (!window.confirm(copy.unlinkConfirm)) {
            return;
        }

        setUnlinkingId(id);
        setUnlinkError(null);
        try {
            const response = await fetch(`/api/watch/devices/${encodeURIComponent(id)}`, {
                method: 'DELETE',
                cache: 'no-store',
            });
            if (!mounted.current) return;
            if (!response.ok) {
                setUnlinkError(copy.unlinkError);
                return;
            }
            setReloadKey((key) => key + 1);
        } catch {
            if (mounted.current) {
                setUnlinkError(copy.unlinkError);
            }
        } finally {
            if (mounted.current) {
                setUnlinkingId(null);
            }
        }
    };

    return (
        <section className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 bg-gray-50 flex items-center gap-3">
                <Watch size={20} className="text-gray-700 shrink-0" />
                <div>
                    <h3 className="font-semibold text-gray-900">{copy.title}</h3>
                    <p className="text-xs text-gray-500 mt-0.5">{copy.subtitle}</p>
                </div>
            </div>

            <div className="p-6 space-y-6">
                {!loading && !ready && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                        {copy.notReady}
                    </div>
                )}

                <form onSubmit={handleConfirm} className="space-y-3">
                    <label htmlFor="watch-pairing-code" className="block text-sm font-medium text-gray-900">
                        {copy.codeLabel}
                    </label>
                    <div className="flex flex-col sm:flex-row gap-3">
                        <input
                            id="watch-pairing-code"
                            type="text"
                            inputMode="text"
                            autoComplete="one-time-code"
                            autoCapitalize="characters"
                            spellCheck={false}
                            maxLength={8}
                            value={codeInput}
                            onChange={(event) => {
                                setCodeInput(formatCodeDisplay(event.target.value));
                                setConfirmError(null);
                                setConfirmSuccess(null);
                            }}
                            placeholder={copy.codePlaceholder}
                            disabled={submitting || !ready}
                            className="w-full sm:w-56 min-h-[44px] rounded-lg border border-gray-300 bg-white px-4 py-2 text-lg font-mono tracking-widest uppercase text-gray-900 placeholder:text-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-gray-50 disabled:text-gray-500"
                        />
                        <button
                            type="submit"
                            disabled={!isCodeValid || submitting || !ready}
                            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 active:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                        >
                            {submitting && <Loader2 size={16} className="animate-spin" />}
                            <span>{submitting ? copy.submitting : copy.submit}</span>
                        </button>
                    </div>
                    <p className="text-xs text-gray-500">{copy.codeHint}</p>

                    {confirmError && (
                        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                            {confirmError}
                        </p>
                    )}

                    {confirmSuccess && (
                        <div
                            role="status"
                            className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3.5 py-2.5 text-sm text-green-800"
                        >
                            <CheckCircle2 size={16} className="shrink-0 text-green-600" />
                            <span>{confirmSuccess}</span>
                        </div>
                    )}
                </form>

                <div className="border-t border-gray-200 pt-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-gray-900">{copy.connectedHeading}</h4>
                        <button
                            type="button"
                            onClick={() => setReloadKey((key) => key + 1)}
                            disabled={loading}
                            className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 disabled:opacity-50 cursor-pointer"
                        >
                            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                            <span>{copy.refresh}</span>
                        </button>
                    </div>

                    {unlinkError && (
                        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                            {unlinkError}
                        </p>
                    )}

                    {loading ? (
                        <div className="flex items-center gap-2 py-4 text-sm text-gray-500">
                            <Loader2 size={16} className="animate-spin" />
                            <span>{copy.loading}</span>
                        </div>
                    ) : loadError ? (
                        <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                            <span>{copy.loadError}</span>
                            <button
                                type="button"
                                onClick={() => setReloadKey((key) => key + 1)}
                                className="rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                                {copy.retry}
                            </button>
                        </div>
                    ) : devices.length === 0 ? (
                        <p className="text-sm text-gray-500 py-2">{copy.empty}</p>
                    ) : (
                        <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
                            {devices.map((device) => {
                                const isRemoving = unlinkingId === device.id;
                                return (
                                    <li
                                        key={device.id}
                                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5"
                                    >
                                        <div className="space-y-1 min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="font-medium text-gray-900 truncate">
                                                    {device.deviceName || copy.defaultWatchName}
                                                </span>
                                                <span
                                                    className={
                                                        device.fcmRegistered
                                                            ? 'inline-flex items-center rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-800'
                                                            : 'inline-flex items-center rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-700'
                                                    }
                                                >
                                                    {device.fcmRegistered ? copy.fcmReady : copy.fcmPending}
                                                </span>
                                            </div>
                                            <p className="text-xs text-gray-500">
                                                {copy.pairedAt}: {new Date(device.approvedAt).toLocaleString(dateLocale)}
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => handleUnlink(device.id)}
                                            disabled={isRemoving}
                                            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-300 bg-white px-3.5 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 active:bg-red-100 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer shrink-0"
                                        >
                                            {isRemoving ? (
                                                <Loader2 size={15} className="animate-spin" />
                                            ) : (
                                                <Trash2 size={15} />
                                            )}
                                            <span>{isRemoving ? copy.unlinking : copy.unlink}</span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
            </div>
        </section>
    );
}
