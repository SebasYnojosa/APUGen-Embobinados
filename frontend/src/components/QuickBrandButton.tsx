import { useState, useEffect, useRef } from 'react';
import { catalogService } from '../services/catalogServices';
import type { Brand } from '../types';

const normalizeText = (text: string) =>
    text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const extractApiErrorMessage = (error: unknown, fallback: string): string => {
    if (error && typeof error === 'object' && 'response' in error) {
        const response = (error as { response?: { data?: { message?: string } } }).response;
        if (response?.data?.message) {
            return response.data.message;
        }
    }
    return fallback;
};

interface QuickBrandButtonProps {
    existingBrands?: Brand[];
    onBrandCreated?: (brand: Brand) => void;
    buttonClassName?: string;
}

export default function QuickBrandButton({
    existingBrands,
    onBrandCreated,
    buttonClassName = '',
}: QuickBrandButtonProps) {
    const [brandName, setBrandName] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);
    const [isCreating, setIsCreating] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (!success) return;
        const timer = window.setTimeout(() => setSuccess(null), 4000);
        return () => window.clearTimeout(timer);
    }, [success]);

    useEffect(() => {
        if (!error) return;
        const timer = window.setTimeout(() => setError(null), 4000);
        return () => window.clearTimeout(timer);
    }, [error]);

    const handleCreate = async () => {
        if (isCreating) return;
        const trimmed = brandName.trim();
        if (!trimmed) {
            setSuccess(null);
            setError('Ingresa el nombre de la marca.');
            inputRef.current?.focus();
            return;
        }

        if (existingBrands) {
            const existing = existingBrands.find(
                (b) => normalizeText(b.name) === normalizeText(trimmed)
            );
            if (existing) {
                setSuccess(null);
                setError(`Ya existe una marca registrada con el nombre "${existing.name}".`);
                inputRef.current?.focus();
                return;
            }
        }

        try {
            setIsCreating(true);
            setError(null);
            setSuccess(null);
            const created = await catalogService.createBrand({ name: trimmed });
            onBrandCreated?.(created);
            setBrandName('');
            setSuccess(`Marca "${created.name}" creada correctamente.`);
        } catch (err: unknown) {
            setError(
                extractApiErrorMessage(err, 'No se pudo crear la marca. Verifica que no exista.')
            );
            inputRef.current?.focus();
        } finally {
            setIsCreating(false);
        }
    };

    return (
        <div className="relative flex flex-col items-center gap-2 shrink-0">
            <button
                type="button"
                onClick={() => void handleCreate()}
                disabled={isCreating}
                className={`btn apu-btn-action btn-sm btn-accent ${buttonClassName}`.trim()}
            >
                {isCreating ? (
                    <span className="loading loading-spinner loading-xs"></span>
                ) : (
                    '+ Nueva Marca'
                )}
            </button>
            <input
                ref={inputRef}
                type="text"
                value={brandName}
                onChange={(e) => {
                    setBrandName(e.target.value);
                    if (error) setError(null);
                }}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleCreate();
                    } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setBrandName('');
                        setError(null);
                        inputRef.current?.blur();
                    }
                }}
                placeholder="Nombre de la marca..."
                aria-label="Nombre de la nueva marca"
                maxLength={100}
                readOnly={isCreating}
                className={`input input-bordered input-sm w-48 ${
                    error ? 'input-error' : ''
                }`}
            />
            {error && (
                <p className="absolute top-full left-1/2 -translate-x-1/2 mt-1.5 z-30 w-48 bg-base-100 px-2 py-1 rounded-md shadow-md border border-error/30 text-error text-xs text-center break-words">
                    {error}
                </p>
            )}
            {!error && success && (
                <p className="absolute top-full left-1/2 -translate-x-1/2 mt-1.5 z-30 w-48 bg-base-100 px-2 py-1 rounded-md shadow-md border border-success/30 text-success text-xs text-center break-words">
                    {success}
                </p>
            )}
        </div>
    );
}
