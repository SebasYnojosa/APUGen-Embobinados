import { useSyncExternalStore } from 'react';
import { getServerWaitingSnapshot, subscribeServerWaiting } from '../services/api';

export default function ServerWaitingOverlay() {
    const isWaitingForServer = useSyncExternalStore(
        subscribeServerWaiting,
        getServerWaitingSnapshot,
        () => false
    );

    if (!isWaitingForServer) {
        return null;
    }

    return (
        <div
            className="fixed inset-0 z-[1100] bg-base-200/95 backdrop-blur-xs flex items-center justify-center p-4 print:hidden"
            role="status"
            aria-live="polite"
            aria-busy="true"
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
        </div>
    );
}
