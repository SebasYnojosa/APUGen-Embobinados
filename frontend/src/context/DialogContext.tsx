import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export type DialogVariant = 'info' | 'success' | 'warning' | 'error';

export interface AlertOptions {
    title?: string;
    message: string;
    variant?: DialogVariant;
    confirmText?: string;
}

export interface ConfirmOptions {
    title?: string;
    message: string;
    variant?: DialogVariant;
    confirmText?: string;
    cancelText?: string;
}

interface DialogContextValue {
    showAlert: (options: string | AlertOptions) => Promise<void>;
    showConfirm: (options: string | ConfirmOptions) => Promise<boolean>;
}

interface InternalAlertRequest {
    id: number;
    kind: 'alert';
    title: string;
    message: string;
    variant: DialogVariant;
    confirmText: string;
    resolve: () => void;
}

interface InternalConfirmRequest {
    id: number;
    kind: 'confirm';
    title: string;
    message: string;
    variant: DialogVariant;
    confirmText: string;
    cancelText: string;
    resolve: (value: boolean) => void;
}

type InternalDialogRequest = InternalAlertRequest | InternalConfirmRequest;

const DialogContext = createContext<DialogContextValue | undefined>(undefined);

const DEFAULT_TITLES: Record<DialogVariant, { alert: string; confirm: string }> = {
    info: { alert: 'Información', confirm: 'Confirmar acción' },
    success: { alert: 'Operación exitosa', confirm: 'Confirmar acción' },
    warning: { alert: 'Atención', confirm: 'Confirmar acción' },
    error: { alert: 'Error', confirm: 'Confirmar eliminación' },
};

const VARIANT_STYLES: Record<
    DialogVariant,
    { iconBg: string; iconText: string; confirmBtn: string }
> = {
    info: {
        iconBg: 'bg-info/15',
        iconText: 'text-info',
        confirmBtn: 'btn-primary',
    },
    success: {
        iconBg: 'bg-success/15',
        iconText: 'text-success',
        confirmBtn: 'btn-success',
    },
    warning: {
        iconBg: 'bg-warning/15',
        iconText: 'text-warning',
        confirmBtn: 'btn-warning',
    },
    error: {
        iconBg: 'bg-error/15',
        iconText: 'text-error',
        confirmBtn: 'btn-error',
    },
};

function DialogIcon({ variant }: { variant: DialogVariant }) {
    if (variant === 'success') {
        return (
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
            </svg>
        );
    }
    if (variant === 'error') {
        return (
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z" />
            </svg>
        );
    }
    if (variant === 'warning') {
        return (
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
            </svg>
        );
    }
    return (
        <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="m11.25 11.25.041-.02a.75.75 0 0 1 1.063.852l-.708 2.836a.75.75 0 0 0 1.063.853l.041-.021M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-3.75h.008v.008H12V8.25Z" />
        </svg>
    );
}

export function DialogProvider({ children }: { children: ReactNode }) {
    const [queue, setQueue] = useState<InternalDialogRequest[]>([]);
    const nextIdRef = useRef(1);
    const resolvedIdsRef = useRef<Set<number>>(new Set());
    const activeDialog = queue[0] ?? null;

    const closeCurrent = useCallback((accepted: boolean) => {
        if (!activeDialog || resolvedIdsRef.current.has(activeDialog.id)) return;
        resolvedIdsRef.current.add(activeDialog.id);
        setQueue((prev) => prev.filter((item) => item.id !== activeDialog.id));
        if (activeDialog.kind === 'alert') {
            activeDialog.resolve();
        } else {
            activeDialog.resolve(accepted);
        }
    }, [activeDialog]);

    const showAlert = useCallback((options: string | AlertOptions): Promise<void> => {
        const normalized: AlertOptions =
            typeof options === 'string' ? { message: options } : options;
        const variant: DialogVariant = normalized.variant ?? 'info';

        return new Promise<void>((resolve) => {
            const request: InternalAlertRequest = {
                id: nextIdRef.current++,
                kind: 'alert',
                title: normalized.title ?? DEFAULT_TITLES[variant].alert,
                message: normalized.message,
                variant,
                confirmText: normalized.confirmText ?? 'Aceptar',
                resolve,
            };
            setQueue((prev) => [...prev, request]);
        });
    }, []);

    const showConfirm = useCallback((options: string | ConfirmOptions): Promise<boolean> => {
        const normalized: ConfirmOptions =
            typeof options === 'string' ? { message: options } : options;
        const variant: DialogVariant = normalized.variant ?? 'warning';

        return new Promise<boolean>((resolve) => {
            const request: InternalConfirmRequest = {
                id: nextIdRef.current++,
                kind: 'confirm',
                title: normalized.title ?? DEFAULT_TITLES[variant].confirm,
                message: normalized.message,
                variant,
                confirmText: normalized.confirmText ?? 'Confirmar',
                cancelText: normalized.cancelText ?? 'Cancelar',
                resolve,
            };
            setQueue((prev) => [...prev, request]);
        });
    }, []);

    useEffect(() => {
        if (!activeDialog) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                closeCurrent(false);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [activeDialog, closeCurrent]);

    const value = useMemo<DialogContextValue>(
        () => ({ showAlert, showConfirm }),
        [showAlert, showConfirm]
    );

    const style = activeDialog ? VARIANT_STYLES[activeDialog.variant] : null;

    return (
        <DialogContext.Provider value={value}>
            {children}

            {activeDialog && style && (
                <div
                    className="modal modal-open z-[100] print:hidden"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={`system-dialog-title-${activeDialog.id}`}
                    aria-describedby={`system-dialog-desc-${activeDialog.id}`}
                >
                    <div className="modal-box max-w-md border border-base-300 shadow-2xl">
                        <div className="flex items-start gap-3.5">
                            <div className={`p-2.5 rounded-full shrink-0 ${style.iconBg} ${style.iconText}`}>
                                <DialogIcon variant={activeDialog.variant} />
                            </div>
                            <div className="min-w-0 flex-1 pt-0.5">
                                <h3
                                    id={`system-dialog-title-${activeDialog.id}`}
                                    className="font-bold text-base sm:text-lg leading-snug"
                                >
                                    {activeDialog.title}
                                </h3>
                                <p
                                    id={`system-dialog-desc-${activeDialog.id}`}
                                    className="mt-2 text-sm text-base-content/80 whitespace-pre-line break-words leading-relaxed"
                                >
                                    {activeDialog.message}
                                </p>
                            </div>
                        </div>

                        <div className="modal-action mt-6">
                            {activeDialog.kind === 'confirm' && (
                                <button
                                    type="button"
                                    className="btn apu-btn-action btn-neutral btn-sm sm:btn-md"
                                    autoFocus={activeDialog.variant === 'error' || activeDialog.variant === 'warning'}
                                    onClick={() => closeCurrent(false)}
                                >
                                    {activeDialog.cancelText}
                                </button>
                            )}
                            <button
                                type="button"
                                className={`btn apu-btn-action btn-sm sm:btn-md ${style.confirmBtn}`}
                                autoFocus={
                                    activeDialog.kind === 'alert' ||
                                    (activeDialog.variant !== 'error' && activeDialog.variant !== 'warning')
                                }
                                onClick={() => closeCurrent(true)}
                            >
                                {activeDialog.confirmText}
                            </button>
                        </div>
                    </div>
                    <div
                        className="modal-backdrop bg-black/50"
                        onClick={() => closeCurrent(false)}
                    />
                </div>
            )}
        </DialogContext.Provider>
    );
}

export function useDialog(): DialogContextValue {
    const context = useContext(DialogContext);
    if (!context) {
        throw new Error('useDialog debe utilizarse dentro de un DialogProvider');
    }
    return context;
}
