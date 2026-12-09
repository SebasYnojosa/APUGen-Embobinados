import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import {
    getServerWaitingSnapshot,
    startServerConnectionMonitor,
    subscribeServerWaiting,
} from '../services/api';

const BLOCKED_KEYS = new Set([
    'Escape',
    'Tab',
    ' ',
    'Spacebar',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'PageUp',
    'PageDown',
    'Home',
    'End',
]);

interface ServerWaitingOverlayProps {
    children?: ReactNode;
}

export default function ServerWaitingOverlay({ children }: ServerWaitingOverlayProps) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const isWaitingForServer = useSyncExternalStore(
        subscribeServerWaiting,
        getServerWaitingSnapshot,
        () => false
    );

    useEffect(() => {
        return startServerConnectionMonitor();
    }, []);

    useLayoutEffect(() => {
        const dialog = dialogRef.current;
        const html = document.documentElement;
        const body = document.body;

        if (isWaitingForServer) {
            html.classList.add('apu-server-locked');
            body.classList.add('apu-server-locked');

            if (document.activeElement instanceof HTMLElement && document.activeElement !== dialog) {
                document.activeElement.blur();
            }

            if (dialog && !dialog.open) {
                if (typeof dialog.showModal === 'function') {
                    try {
                        dialog.showModal();
                    } catch {
                        dialog.setAttribute('open', '');
                    }
                } else {
                    dialog.setAttribute('open', '');
                }
            }
        } else {
            html.classList.remove('apu-server-locked');
            body.classList.remove('apu-server-locked');

            if (dialog && dialog.open) {
                if (typeof dialog.close === 'function') {
                    dialog.close();
                } else {
                    dialog.removeAttribute('open');
                }
            }
        }

        return () => {
            html.classList.remove('apu-server-locked');
            body.classList.remove('apu-server-locked');
        };
    }, [isWaitingForServer]);

    useEffect(() => {
        if (!isWaitingForServer) return;

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            if (BLOCKED_KEYS.has(event.key)) {
                event.preventDefault();
                event.stopPropagation();
            }
        };

        window.addEventListener('keydown', handleKeyDown, true);
        return () => {
            window.removeEventListener('keydown', handleKeyDown, true);
        };
    }, [isWaitingForServer]);

    return (
        <>
            {children !== undefined && (
                <div
                    inert={isWaitingForServer}
                    aria-hidden={isWaitingForServer || undefined}
                >
                    {children}
                </div>
            )}

            <dialog
                ref={dialogRef}
                className="apu-server-waiting-dialog bg-base-200/95 backdrop-blur-xs select-none print:hidden"
                role="alertdialog"
                aria-modal="true"
                aria-live="assertive"
                aria-busy="true"
                aria-label="Esperando respuesta del servidor"
                onCancel={(event) => event.preventDefault()}
            >
                <div className="flex flex-col items-center gap-3 text-center max-w-sm">
                    <span className="loading loading-spinner loading-lg text-primary" />
                    <p className="text-sm text-base-content/80 font-medium">
                        Esperando respuesta del servidor...
                    </p>
                    <p className="text-xs text-base-content/60">
                        Si el sistema estaba en reposo, puede tardar unos segundos en reactivarse.
                    </p>
                </div>
            </dialog>
        </>
    );
}
