import { useEffect, useRef, useState } from 'react';
import { catalogService } from '../services/catalogServices';
import CodificationPickerModal from '../components/CodificationPickerModal';
import CreateCodificationModal from '../components/CreateCodificationModal';
import MotorTypeSelector from '../components/MotorTypeSelector';
import {
    ALL_MOTOR_TYPES,
    applyCodificationToId,
    extractCodificationPrefix,
    formatMotorType,
    parseParaTipoM,
    serializeParaTipoM,
} from '../utils/codificationUtils';
import { formatDateTime } from '../utils/dateUtils';
import { useDialog } from '../context/DialogContext';
import type { CatalogCodification, Labor, LaborRequest, MotorType } from '../types';

interface LaborFormState {
    code: string;
    description: string;
    baseDailyWage: string;
    paraTipoM: MotorType[];
}

const INITIAL_FORM: LaborFormState = {
    code: '',
    description: '',
    baseDailyWage: '',
    paraTipoM: [],
};

export default function LaborManager() {
    const { showConfirm } = useDialog();
    const [labors, setLabor] = useState<Labor[]>([]);
    const [codifications, setCodifications] = useState<CatalogCodification[]>([]);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);

    const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
    const [modalError, setModalError] = useState<string | null>(null);
    const [modalSuccess, setModalSuccess] = useState<string | null>(null);

    const [currentLabor, setCurrentLabor] = useState<LaborFormState>(INITIAL_FORM);
    const [editingId, setEditingId] = useState<string | null>(null);
    const isEditing = editingId !== null;

    // Sub-popups de codificaciones
    const [isPickerOpen, setIsPickerOpen] = useState<boolean>(false);
    const [createCodifState, setCreateCodifState] = useState<{
        isOpen: boolean;
        initialCode: string;
    }>({ isOpen: false, initialCode: '' });

    const lastPromptedCodeRef = useRef<string | null>(null);
    const codeInputRef = useRef<HTMLInputElement>(null);
    const descInputRef = useRef<HTMLInputElement>(null);

    const fetchLabor = async () => {
        try {
            setLoading(true);
            const data = await catalogService.getLabors();
            setLabor(data);
        } catch {
            setError('Error al cargar los cargos desde el servidor.');
        } finally {
            setLoading(false);
        }
    };

    const fetchCodifications = async () => {
        try {
            const data = await catalogService.getCodifications();
            setCodifications(data);
        } catch {
            // No bloquea la pantalla principal si falla la precarga
        }
    };

    useEffect(() => {
        void fetchLabor();
        void fetchCodifications();
    }, []);

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        setCurrentLabor((prev) => ({ ...prev, [name]: value }));
    };

    const handleCodeBlur = (e: React.FocusEvent<HTMLInputElement>) => {
        const related = e.relatedTarget as HTMLElement | null;
        if (related?.closest('[data-skip-codif-blur="true"]')) return;

        const prefix = extractCodificationPrefix(e.target.value);
        if (!prefix) return;

        const exists = codifications.some((c) => c.code.toUpperCase() === prefix);
        if (!exists && lastPromptedCodeRef.current !== prefix) {
            lastPromptedCodeRef.current = prefix;
            setCreateCodifState({ isOpen: true, initialCode: prefix });
        }
    };

    const openCreateModal = () => {
        setEditingId(null);
        setModalError(null);
        setModalSuccess(null);
        lastPromptedCodeRef.current = null;
        setCurrentLabor(INITIAL_FORM);
        setIsModalOpen(true);
        window.setTimeout(() => codeInputRef.current?.focus(), 40);
    };

    const openEditModal = (lab: Labor) => {
        setEditingId(lab.id);
        setModalError(null);
        setModalSuccess(null);
        lastPromptedCodeRef.current = extractCodificationPrefix(lab.code);
        setCurrentLabor({
            code: lab.code,
            description: lab.description,
            baseDailyWage: String(lab.baseDailyWage),
            paraTipoM: parseParaTipoM(lab.paraTipoM),
        });
        setIsModalOpen(true);
    };

    const closeModal = () => {
        setIsModalOpen(false);
        setModalError(null);
        setModalSuccess(null);
        lastPromptedCodeRef.current = null;
    };

    const handleSelectCodification = (codif: CatalogCodification) => {
        setCurrentLabor((prev) => ({
            ...prev,
            code: applyCodificationToId(prev.code, codif.code),
        }));
        lastPromptedCodeRef.current = codif.code.toUpperCase();
        window.setTimeout(() => {
            const el = codeInputRef.current;
            if (el) {
                el.focus();
                el.setSelectionRange(el.value.length, el.value.length);
            }
        }, 40);
    };

    const handleCodificationCreated = (created: CatalogCodification) => {
        setCodifications((prev) => [...prev, created]);
        lastPromptedCodeRef.current = created.code.toUpperCase();

        const currentTrimmed = currentLabor.code.trim();
        const existingPrefix = extractCodificationPrefix(currentTrimmed);

        if (!currentTrimmed || !existingPrefix || existingPrefix !== created.code.toUpperCase()) {
            setCurrentLabor((prev) => ({
                ...prev,
                code: applyCodificationToId(prev.code, created.code),
            }));
            window.setTimeout(() => {
                const el = codeInputRef.current;
                if (el) {
                    el.focus();
                    el.setSelectionRange(el.value.length, el.value.length);
                }
            }, 40);
        } else if (currentTrimmed.length === 3) {
            setCurrentLabor((prev) => ({ ...prev, code: `${created.code}-` }));
            window.setTimeout(() => {
                const el = codeInputRef.current;
                if (el) {
                    el.focus();
                    el.setSelectionRange(el.value.length, el.value.length);
                }
            }, 40);
        } else {
            window.setTimeout(() => descInputRef.current?.focus(), 40);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setModalError(null);
        setModalSuccess(null);

        const parsedWage = parseFloat(currentLabor.baseDailyWage);
        if (Number.isNaN(parsedWage) || parsedWage < 0) {
            setModalError('El salario diario debe ser un número válido.');
            return;
        }

        const payload: LaborRequest = {
            code: currentLabor.code.trim(),
            description: currentLabor.description.trim(),
            baseDailyWage: parsedWage,
            paraTipoM: serializeParaTipoM(currentLabor.paraTipoM),
        };

        try {
            if (isEditing && editingId) {
                await catalogService.updateLabor(editingId, payload);
                setSuccessMessage('Cargo actualizado exitosamente.');
                await fetchLabor();
                closeModal();
            } else {
                const created = await catalogService.createLabor(payload);
                await fetchLabor();
                setModalSuccess(`¡Cargo ${created.code} registrado! Puedes registrar otro.`);
                setCurrentLabor(INITIAL_FORM);
                lastPromptedCodeRef.current = null;
                window.setTimeout(() => codeInputRef.current?.focus(), 40);
            }
        } catch (err: any) {
            setModalError(err.response?.data?.message || 'Error al guardar el cargo.');
        }
    };

    const handleDelete = async (lab: Labor) => {
        const confirmed = await showConfirm({
            title: 'Eliminar cargo',
            message: `¿Estás seguro de eliminar el cargo con código: ${lab.code}?`,
            variant: 'error',
            confirmText: 'Eliminar',
        });
        if (!confirmed) return;
        setError(null);
        setSuccessMessage(null);
        try {
            await catalogService.deleteLabor(lab.id);
            setSuccessMessage('Cargo eliminado correctamente.');
            await fetchLabor();
        } catch (err: any) {
            setError(err.response?.data?.message || 'No se puede eliminar el cargo porque está en uso.');
        }
    };

    const renderMotorTypeBadges = (paraTipoM?: string) => {
        const parsed = parseParaTipoM(paraTipoM);
        if (parsed.length === ALL_MOTOR_TYPES.length) {
            return <span className="badge badge-success badge-outline badge-sm">Todos</span>;
        }
        return (
            <div className="flex flex-wrap gap-1">
                {parsed.map((t) => (
                    <span key={t} className="badge badge-info badge-outline badge-sm">
                        {formatMotorType(t)}
                    </span>
                ))}
            </div>
        );
    };

    return (
        <div className="p-4 sm:p-6 bg-base-100 rounded-box shadow max-w-7xl mx-auto border border-base-200">
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-5 sm:mb-6">
                <div className="min-w-0">
                    <h1 className="text-xl sm:text-2xl font-bold">Gestión de Cargos</h1>
                    <p className="text-sm text-base-content/70">
                        Administra a los trabajadores y sus salarios diarios.
                    </p>
                </div>
                <button className="btn apu-btn-action btn-primary btn-sm self-center sm:self-auto w-48" onClick={openCreateModal}>
                    + Nuevo Cargo
                </button>
            </div>

            {error && (
                <div className="alert alert-error mb-4 shadow-sm">
                    <span>{error}</span>
                </div>
            )}
            {successMessage && (
                <div className="alert alert-success mb-4 shadow-sm">
                    <span>{successMessage}</span>
                </div>
            )}

            {/* VISTA EN TARJETAS (< lg) */}
            <div className="lg:hidden space-y-3">
                {loading ? (
                    <div className="text-center py-8 text-base-content/70">Cargando cargos...</div>
                ) : labors.length === 0 ? (
                    <div className="text-center py-8 text-base-content/70">No hay cargos registrados.</div>
                ) : (
                    labors.map((lab) => (
                        <article
                            key={lab.id}
                            className="p-4 rounded-box bg-base-200/40 border border-base-300 space-y-2.5"
                        >
                            <div className="flex items-start justify-between gap-3">
                                <span className="font-mono text-xs font-bold badge badge-ghost h-auto py-1 break-all">
                                    {lab.code}
                                </span>
                                <span className="font-bold text-primary font-mono text-base whitespace-nowrap shrink-0">
                                    ${lab.baseDailyWage.toFixed(2)}<span className="text-xs font-normal text-base-content/60">/día</span>
                                </span>
                            </div>

                            <p className="font-medium text-sm leading-snug break-words">
                                {lab.description}
                            </p>

                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                <span className="text-base-content/60 font-semibold">Motor:</span>
                                {renderMotorTypeBadges(lab.paraTipoM)}
                            </div>

                            <div className="pt-2 border-t border-base-300/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                                <div className="text-xs text-base-content/70 tabular-nums flex flex-wrap gap-x-3 gap-y-0.5">
                                    <span><span className="font-semibold">Creado:</span> {formatDateTime(lab.createdAt)}</span>
                                    <span><span className="font-semibold">Act.:</span> {formatDateTime(lab.updatedAt)}</span>
                                </div>
                                <div className="flex flex-wrap items-center justify-center sm:justify-end gap-1.5">
                                    <button
                                        type="button"
                                        className="btn apu-btn-table btn-warning w-20"
                                        onClick={() => openEditModal(lab)}
                                    >
                                        Editar
                                    </button>
                                    <button
                                        type="button"
                                        className="btn apu-btn-table btn-error w-20"
                                        onClick={() => handleDelete(lab)}
                                    >
                                        Eliminar
                                    </button>
                                </div>
                            </div>
                        </article>
                    ))
                )}
            </div>

            {/* VISTA EN TABLA (lg+) */}
            <div className="hidden lg:block overflow-x-auto">
                <table className="table table-zebra table-sm w-full [&_th]:px-2.5 [&_td]:px-2.5">
                    <thead>
                        <tr>
                            <th className="text-center whitespace-nowrap">Código</th>
                            <th className="text-center whitespace-nowrap">Descripción</th>
                            <th className="text-center whitespace-nowrap">Salario Diario</th>
                            <th className="text-center whitespace-nowrap">Tipo de Motor</th>
                            <th className="text-center whitespace-nowrap">Fechas</th>
                            <th className="text-center whitespace-nowrap">Acciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? (
                            <tr>
                                <td colSpan={6} className="text-center py-6">
                                    Cargando cargos...
                                </td>
                            </tr>
                        ) : labors.length === 0 ? (
                            <tr>
                                <td colSpan={6} className="text-center py-6">
                                    No hay cargos registrados.
                                </td>
                            </tr>
                        ) : (
                            labors.map((lab) => (
                                <tr key={lab.id}>
                                    <td className="font-semibold whitespace-nowrap">{lab.code}</td>
                                    <td className="break-words">{lab.description}</td>
                                    <td className="whitespace-nowrap font-mono">${lab.baseDailyWage.toFixed(2)}</td>
                                    <td>{renderMotorTypeBadges(lab.paraTipoM)}</td>
                                    <td className="text-xs text-base-content/70 whitespace-nowrap tabular-nums leading-tight">
                                        <div><span className="font-semibold">Creado:</span> {formatDateTime(lab.createdAt)}</div>
                                        <div><span className="font-semibold">Act.:</span> {formatDateTime(lab.updatedAt)}</div>
                                    </td>
                                    <td className="whitespace-nowrap">
                                        <div className="flex items-center justify-center gap-1.5">
                                            <button
                                                type="button"
                                                className="btn apu-btn-table btn-warning w-20"
                                                onClick={() => openEditModal(lab)}
                                            >
                                                Editar
                                            </button>
                                            <button
                                                type="button"
                                                className="btn apu-btn-table btn-error w-20"
                                                onClick={() => handleDelete(lab)}
                                            >
                                                Eliminar
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {/* MODAL CREAR / EDITAR CARGO */}
            {isModalOpen && (
                <div className="modal modal-open z-40" role="dialog" aria-modal="true">
                    <div className="modal-box w-11/12 max-w-lg max-h-[90vh] overflow-y-auto">
                        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 mb-4">
                            <h3 className="font-bold text-lg">
                                {isEditing ? 'Editar Cargo' : 'Registrar Nuevo Cargo'}
                            </h3>
                            <div className="flex flex-wrap items-center justify-center sm:justify-end gap-1.5">
                                <button
                                    type="button"
                                    data-skip-codif-blur="true"
                                    className="btn apu-btn-action btn-xs btn-warning w-32"
                                    onClick={() => setIsPickerOpen(true)}
                                >
                                    Usar codificación
                                </button>
                                <button
                                    type="button"
                                    data-skip-codif-blur="true"
                                    className="btn apu-btn-action btn-xs btn-primary w-32"
                                    onClick={() =>
                                        setCreateCodifState({
                                            isOpen: true,
                                            initialCode:
                                                extractCodificationPrefix(currentLabor.code) ||
                                                currentLabor.code.trim().slice(0, 3),
                                        })
                                    }
                                >
                                    + Codificación
                                </button>
                            </div>
                        </div>

                        {modalError && (
                            <div className="alert alert-error py-2 mb-4 text-sm shadow-sm">
                                <span>{modalError}</span>
                            </div>
                        )}
                        {modalSuccess && (
                            <div className="alert alert-success py-2 mb-4 text-sm shadow-sm">
                                <span>{modalSuccess}</span>
                            </div>
                        )}

                        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                            <div className="form-control">
                                <label className="label">
                                    <span className="label-text">Código del Cargo*</span>
                                </label>
                                <input
                                    ref={codeInputRef}
                                    id="input-lab-code"
                                    type="text"
                                    name="code"
                                    value={currentLabor.code}
                                    onChange={handleInputChange}
                                    onBlur={handleCodeBlur}
                                    className="input input-bordered w-full"
                                    placeholder="Ej: MDO-001"
                                    required
                                />
                            </div>
                            <div className="form-control">
                                <label className="label">
                                    <span className="label-text">Descripción*</span>
                                </label>
                                <input
                                    ref={descInputRef}
                                    type="text"
                                    name="description"
                                    value={currentLabor.description}
                                    onChange={handleInputChange}
                                    className="input input-bordered w-full"
                                    placeholder="Ej: Ingeniero"
                                    required
                                />
                            </div>
                            <div className="form-control">
                                <label className="label">
                                    <span className="label-text">Salario Diario*</span>
                                </label>
                                <input
                                    type="number"
                                    step="any"
                                    name="baseDailyWage"
                                    value={currentLabor.baseDailyWage}
                                    onChange={handleInputChange}
                                    className="input input-bordered w-full"
                                    placeholder="0.00"
                                    required
                                />
                            </div>
                            <MotorTypeSelector
                                value={currentLabor.paraTipoM}
                                onChange={(next) =>
                                    setCurrentLabor((prev) => ({ ...prev, paraTipoM: next }))
                                }
                            />
                            <div className="modal-action flex-wrap justify-center sm:justify-end gap-2 mt-2">
                                <button type="submit" className="btn apu-btn-action btn-primary w-36">
                                    {isEditing ? 'Actualizar' : 'Guardar'}
                                </button>
                                <button
                                    type="button"
                                    data-skip-codif-blur="true"
                                    className="btn apu-btn-action btn-neutral w-36"
                                    onClick={closeModal}
                                >
                                    Cerrar
                                </button>
                            </div>
                        </form>
                    </div>
                    <div className="modal-backdrop" onClick={closeModal} />
                </div>
            )}

            {/* POPUP SELECCIONAR CODIFICACIÓN */}
            <CodificationPickerModal
                isOpen={isPickerOpen}
                type="mdo"
                codifications={codifications}
                onSelect={handleSelectCodification}
                onClose={() => setIsPickerOpen(false)}
                onRequestCreate={() =>
                    setCreateCodifState({
                        isOpen: true,
                        initialCode:
                            extractCodificationPrefix(currentLabor.code) ||
                            currentLabor.code.trim().slice(0, 3),
                    })
                }
            />

            {/* POPUP CREAR CODIFICACIÓN (TIPO BLOQUEADO A "mdo") */}
            <CreateCodificationModal
                isOpen={createCodifState.isOpen}
                initialCode={createCodifState.initialCode}
                lockedType="mdo"
                onClose={() => setCreateCodifState({ isOpen: false, initialCode: '' })}
                onCreated={handleCodificationCreated}
            />
        </div>
    );
}