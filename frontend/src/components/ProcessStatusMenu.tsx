import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
    PROCESS_STATUS_OPTIONS,
    getProcessStatusMeta,
    normalizeProcessStatus,
} from '../utils/processStatusUtils';
import type { ProcessStatus } from '../types';

interface ProcessStatusMenuProps {
    id?: string;
    value?: ProcessStatus | string | null;
    onChange?: (nextStatus: ProcessStatus) => void | Promise<void>;
    readOnly?: boolean;
    locked?: boolean;
    disabled?: boolean;
    loading?: boolean;
    size?: 'xs' | 'sm' | 'md';
    fullWidth?: boolean;
    highlightClass?: string;
    align?: 'left' | 'right';
}

interface MenuCoords {
    top: number;
    left: number;
    minWidth: number;
    openUpward: boolean;
}

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md', string> = {
    xs: 'px-2 py-0.5 text-xs gap-1.5 min-h-6',
    sm: 'px-2.5 py-1 text-xs gap-1.5 min-h-7',
    md: 'px-3 py-2 text-sm gap-2 min-h-10',
};

export default function ProcessStatusMenu({
    id,
    value,
    onChange,
    readOnly = false,
    locked = false,
    disabled = false,
    loading = false,
    size = 'sm',
    fullWidth = false,
    highlightClass = '',
    align = 'left',
}: ProcessStatusMenuProps) {
    const currentStatus = normalizeProcessStatus(value);
    const meta = getProcessStatusMeta(currentStatus);

    const [isOpen, setIsOpen] = useState(false);
    const [coords, setCoords] = useState<MenuCoords | null>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLUListElement>(null);

    const updatePosition = useCallback(() => {
        const trigger = triggerRef.current;
        if (!trigger) return;
        const rect = trigger.getBoundingClientRect();
        const menuWidth = Math.max(rect.width, 152);
        const estimatedHeight = 136;
        const spaceBelow = window.innerHeight - rect.bottom;
        const openUpward = spaceBelow < estimatedHeight && rect.top > estimatedHeight;

        let left = align === 'right' ? rect.right - menuWidth : rect.left;
        left = Math.max(8, Math.min(left, window.innerWidth - menuWidth - 8));

        const top = openUpward ? rect.top - 4 : rect.bottom + 4;
        setCoords({ top, left, minWidth: menuWidth, openUpward });
    }, [align]);

    useEffect(() => {
        if (!isOpen) return;
        updatePosition();

        const handleClickOutside = (event: MouseEvent) => {
            const target = event.target as Node;
            if (
                triggerRef.current?.contains(target) ||
                menuRef.current?.contains(target)
            ) {
                return;
            }
            setIsOpen(false);
        };

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setIsOpen(false);
                triggerRef.current?.focus();
            }
        };

        const handleViewportChange = () => {
            setIsOpen(false);
        };

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        window.addEventListener('scroll', handleViewportChange, true);
        window.addEventListener('resize', handleViewportChange);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('scroll', handleViewportChange, true);
            window.removeEventListener('resize', handleViewportChange);
        };
    }, [isOpen, updatePosition]);

    if (readOnly || locked) {
        return (
            <span
                title={
                    locked
                        ? `Estado "${meta.label}" bloqueado: no se puede cambiar ni editar la obra`
                        : undefined
                }
                className={`inline-flex items-center rounded-full border font-semibold whitespace-nowrap ${SIZE_CLASSES[size]} ${meta.pillClass}`}
            >
                <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dotClass}`} />
                <span>{meta.label}</span>
                {locked && (
                    <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="w-3 h-3 shrink-0 opacity-80"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        aria-label="Bloqueado"
                    >
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2.2}
                            d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                        />
                    </svg>
                )}
            </span>
        );
    }

    const handleSelect = (next: ProcessStatus) => {
        setIsOpen(false);
        if (next === currentStatus || !onChange) return;
        void onChange(next);
    };

    const isTriggerDisabled = disabled || loading;

    return (
        <>
            <button
                ref={triggerRef}
                id={id}
                type="button"
                disabled={isTriggerDisabled}
                aria-haspopup="listbox"
                aria-expanded={isOpen}
                onClick={() => {
                    if (!isTriggerDisabled) {
                        setIsOpen((prev) => !prev);
                    }
                }}
                className={`inline-flex items-center justify-between border font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                    fullWidth ? 'w-full rounded-lg' : 'rounded-full'
                } ${SIZE_CLASSES[size]} ${meta.pillClass} ${highlightClass}`}
            >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                    {loading ? (
                        <span className="loading loading-spinner loading-xs shrink-0" />
                    ) : (
                        <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dotClass}`} />
                    )}
                    <span className="truncate">{meta.label}</span>
                </span>
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className={`w-3.5 h-3.5 shrink-0 opacity-75 transition-transform duration-150 ${
                        isOpen ? 'rotate-180' : ''
                    }`}
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
            </button>

            {isOpen &&
                coords &&
                createPortal(
                    <ul
                        ref={menuRef}
                        role="listbox"
                        aria-label="Estado de la obra"
                        style={{
                            position: 'fixed',
                            top: coords.top,
                            left: coords.left,
                            minWidth: coords.minWidth,
                            transform: coords.openUpward ? 'translateY(-100%)' : undefined,
                        }}
                        className="z-[9999] p-1.5 rounded-box bg-base-100 border border-base-300 shadow-xl space-y-1"
                    >
                        {PROCESS_STATUS_OPTIONS.map((opt) => {
                            const selected = opt.value === currentStatus;
                            return (
                                <li key={opt.value} role="option" aria-selected={selected}>
                                    <button
                                        type="button"
                                        onClick={() => handleSelect(opt.value)}
                                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs sm:text-sm transition-colors cursor-pointer ${
                                            selected ? opt.menuItemActiveClass : opt.menuItemClass
                                        }`}
                                    >
                                        <span className="inline-flex items-center gap-2">
                                            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${opt.dotClass}`} />
                                            <span>{opt.label}</span>
                                        </span>
                                        {selected && (
                                            <svg
                                                xmlns="http://www.w3.org/2000/svg"
                                                className="w-3.5 h-3.5 shrink-0"
                                                fill="none"
                                                viewBox="0 0 24 24"
                                                stroke="currentColor"
                                            >
                                                <path
                                                    strokeLinecap="round"
                                                    strokeLinejoin="round"
                                                    strokeWidth={2.5}
                                                    d="M5 13l4 4L19 7"
                                                />
                                            </svg>
                                        )}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>,
                    document.body
                )}
        </>
    );
}
