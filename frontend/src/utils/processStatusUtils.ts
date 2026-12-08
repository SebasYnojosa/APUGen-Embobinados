import type { ProcessStatus } from '../types';

export const DEFAULT_PROCESS_STATUS: ProcessStatus = 'en espera';

export interface ProcessStatusMeta {
    value: ProcessStatus;
    label: string;
    badgeClass: string;
    pillClass: string;
    dotClass: string;
    menuItemClass: string;
    menuItemActiveClass: string;
    filterActiveClass: string;
    filterInactiveClass: string;
}

export const PROCESS_STATUS_OPTIONS: ProcessStatusMeta[] = [
    {
        value: 'aprobado',
        label: 'Aprobado',
        badgeClass: 'badge-success',
        pillClass:
            'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/25',
        dotClass: 'bg-emerald-500',
        menuItemClass:
            'text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15 focus:bg-emerald-500/15',
        menuItemActiveClass:
            'bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 font-bold',
        filterActiveClass:
            'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700',
        filterInactiveClass:
            'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/20',
    },
    {
        value: 'en espera',
        label: 'En espera',
        badgeClass: 'badge-warning',
        pillClass:
            'bg-amber-400/20 text-amber-800 dark:text-amber-300 border-amber-500/45 hover:bg-amber-400/30',
        dotClass: 'bg-amber-400',
        menuItemClass:
            'text-amber-800 dark:text-amber-300 hover:bg-amber-400/20 focus:bg-amber-400/20',
        menuItemActiveClass:
            'bg-amber-400/25 text-amber-900 dark:text-amber-200 font-bold',
        filterActiveClass:
            'bg-amber-500 text-amber-950 border-amber-500 hover:bg-amber-600',
        filterInactiveClass:
            'bg-amber-400/15 text-amber-800 dark:text-amber-300 border-amber-500/40 hover:bg-amber-400/25',
    },
    {
        value: 'vencido',
        label: 'Vencido',
        badgeClass: 'badge-error',
        pillClass:
            'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/40 hover:bg-red-500/25',
        dotClass: 'bg-red-500',
        menuItemClass:
            'text-red-700 dark:text-red-300 hover:bg-red-500/15 focus:bg-red-500/15',
        menuItemActiveClass:
            'bg-red-500/20 text-red-800 dark:text-red-200 font-bold',
        filterActiveClass:
            'bg-red-600 text-white border-red-600 hover:bg-red-700',
        filterInactiveClass:
            'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/35 hover:bg-red-500/20',
    },
];

export const normalizeProcessStatus = (status?: string | null): ProcessStatus => {
    const normalized = (status ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (normalized === 'aprobado') return 'aprobado';
    if (normalized === 'vencido') return 'vencido';
    return DEFAULT_PROCESS_STATUS;
};

export const getProcessStatusMeta = (status?: string | null): ProcessStatusMeta => {
    const normalized = normalizeProcessStatus(status);
    return (
        PROCESS_STATUS_OPTIONS.find((opt) => opt.value === normalized) ??
        PROCESS_STATUS_OPTIONS[1]
    );
};

export const isLockedProcessStatus = (status?: string | null): boolean => {
    const normalized = normalizeProcessStatus(status);
    return normalized === 'aprobado' || normalized === 'vencido';
};

export const getStatusLockConfirmOptions = (
    targetStatus: ProcessStatus,
    processCode?: string
) => {
    const label = getProcessStatusMeta(targetStatus).label;
    const obraRef = processCode ? ` la obra ${processCode}` : ' esta obra';
    const isExpired = targetStatus === 'vencido';

    return {
        title: `¿Confirmar estado "${label}"?`,
        message: `¿Estás seguro de cambiar${obraRef} a estado "${label}"?\n\nEsta acción es irreversible: una vez en estado "${label}", la obra quedará bloqueada y no podrá editarse, cambiar de estado ni modificar sus servicios. Solo podrá ser eliminada.`,
        variant: (isExpired ? 'error' : 'warning') as 'error' | 'warning',
        confirmText: isExpired ? 'Sí, marcar como vencido' : 'Sí, aprobar y bloquear',
        cancelText: 'Cancelar',
    };
};
