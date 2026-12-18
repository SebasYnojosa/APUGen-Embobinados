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
import type { CatalogCodification, Equipment, EquipmentRequest, MotorType } from '../types';

interface EquipmentFormState {
    code: string;
    description: string;
    baseValue: string;
    depreciationFactor: string;
    paraTipoM: MotorType[];
}

const INITIAL_FORM: EquipmentFormState = {
    code: '',
    description: '',
    baseValue: '',
    depreciationFactor: '',
    paraTipoM: [],
};

export default function EquipmentManager() {
    const { showConfirm } = useDialog();
    const [equipments, setEquipments] = useState<Equipment[]>([]);
    const [codifications, setCodifications] = useState<CatalogCodification[]>([]);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);

    const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
    const [modalError, setModalError] = useState<string | null>(null);
    const [modalSuccess, setModalSuccess] = useState<string | null>(null);

    const [currentEquipment, setCurrentEquipment] = useState<EquipmentFormState>(INITIAL_FORM);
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

    const fetchEquipment = async () => {
        try {
            setLoading(true);
            const data = await catalogService.getEquipments();
            setEquipments(data);
        } catch {
            setError('Error al cargar los equipos del servidor.');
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
        void fetchEquipment();
        void fetchCodifications();
    }, []);

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        setCurrentEquipment((prev) => ({ ...prev, [name]: value }));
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
        setCurrentEquipment(INITIAL_FORM);
        setIsModalOpen(true);
        window.setTimeout(() => codeInputRef.current?.focus(), 40);
    };

    const openEditModal = (equ: Equipment) => {
        setEditingId(equ.id);
        setModalError(null);
        setModalSuccess(null);
        lastPromptedCodeRef.current = extractCodificationPrefix(equ.code);
        setCurrentEquipment({
            code: equ.code,
            description: equ.description,
            baseValue: String(equ.baseValue),
            depreciationFactor: String(equ.depreciationFactor),
            paraTipoM: parseParaTipoM(equ.paraTipoM),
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
        setCurrentEquipment((prev) => ({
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

        const currentTrimmed = currentEquipment.code.trim();
        const existingPrefix = extractCodificationPrefix(currentTrimmed);

        if (!currentTrimmed || !existingPrefix || existingPrefix !== created.code.toUpperCase()) {
            setCurrentEquipment((prev) => ({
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
            setCurrentEquipment((prev) => ({ ...prev, code: `${created.code}-` }));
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

        const parsedBaseValue = parseFloat(currentEquipment.baseValue);
        const parsedDepreciation = parseFloat(currentEquipment.depreciationFactor);

        if (Number.isNaN(parsedBaseValue) || parsedBaseValue < 0) {
            setModalError('El precio base debe ser un número válido.');
            return;
        }

        if (Number.isNaN(parsedDepreciation) || parsedDepreciation === 0) {
            setModalError('El factor de depreciación no puede ser 0.');
            return;
        }

        if (parsedDepreciation < 0) {
            setModalError('El factor de depreciación debe ser mayor que 0.');
            return;
        }

        const payload: EquipmentRequest = {
            code: currentEquipment.code.trim(),
            description: currentEquipment.description.trim(),
            baseValue: parsedBaseValue,
            depreciationFactor: parsedDepreciation,
            paraTipoM: serializeParaTipoM(currentEquipment.paraTipoM),
        };

        try {
            if (isEditing && editingId) {
                await catalogService.updateEquipment(editingId, payload);
                setSuccessMessage('Equipo actualizado exitosamente.');
                await fetchEquipment();
                closeModal();
            } else {
                const created = await catalogService.createEquipment(payload);
                await fetchEquipment();
                setModalSuccess(`¡Equipo ${created.code} registrado! Puedes registrar otro.`);
                setCurrentEquipment(INITIAL_FORM);
                lastPromptedCodeRef.current = null;
                window.setTimeout(() => codeInputRef.current?.focus(), 40);
            }
        } catch (err: any) {
            setModalError(err.response?.data?.message || 'Ocurrió un error al procesar la solicitud.');
        }
    };

    const handleDelete = async (equ: Equipment) => {
        const confirmed = await showConfirm({
            title: 'Eliminar equipo',
            message: `¿Estás seguro de que deseas eliminar el equipo con código: ${equ.code}?`,
            variant: 'error',
            confirmText: 'Eliminar',
        });
        if (!confirmed) return;
        setError(null);
        setSuccessMessage(null);
        try {
            await catalogService.deleteEquipment(equ.id);
            setSuccessMessage('Equipo eliminado correctamente.');
            await fetchEquipment();
        } catch (err: any) {
            setError(err.response?.data?.message || 'No se puede eliminar el equipo porque está en uso.');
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
                    <h1 className="text-xl sm:text-2xl font-bold">Gestión de Equipos</h1>
                    <p className="text-sm text-base-content/70">
                        Administra los equipos, precios base y factores de depreciación para los APUs.
                    </p>
                </div>
                <button className="btn apu-btn-action btn-primary btn-sm self-center sm:self-auto w-48" onClick={openCreateModal}>
                    + Nuevo Equipo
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
                    <div className="text-center py-8 text-base-content/70">Cargando equipos...</div>
                ) : equipments.length === 0 ? (
                    <div className="text-center py-8 text-base-content/70">No hay equipos registrados.</div>
                ) : (
                    equipments.map((equ) => (
                        <article
                            key={equ.id}
                            className="p-4 rounded-box bg-base-200/40 border border-base-300 space-y-2.5"
                        >
                            <div className="flex items-start justify-between gap-3">
                                <span className="font-mono text-xs font-bold badge badge-ghost h-auto py-1 break-all">
                                    {equ.code}
                                </span>
                                <div className="text-right shrink-0">
                                    <span className="block font-bold text-primary font-mono text-base whitespace-nowrap">
                                        ${equ.baseValue.toFixed(2)}
                                    </span>
                                    <span className="block text-[11px] text-base-content/60 font-mono whitespace-nowrap">
                                        Deprec.: {equ.depreciationFactor.toFixed(6)}
                                    </span>
                                </div>
                            </div>

                            <p className="font-medium text-sm leading-snug break-words">
                                {equ.description}
                            </p>

                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                <span className="text-base-content/60 font-semibold">Motor:</span>
                                {renderMotorTypeBadges(equ.paraTipoM)}
                            </div>

                            <div className="pt-2 border-t border-base-300/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                                <div className="text-xs text-base-content/70 tabular-nums flex flex-wrap gap-x-3 gap-y-0.5">
                                    <span><span className="font-semibold">Creado:</span> {formatDateTime(equ.createdAt)}</span>
                                    <span><span className="font-semibold">Act.:</span> {formatDateTime(equ.updatedAt)}</span>
                                </div>
                                <div className="flex flex-wrap items-center justify-center sm:justify-end gap-1.5">
                                    <button
                                        type="button"
                                        className="btn apu-btn-table btn-warning w-20"
                                        onClick={() => openEditModal(equ)}
                                    >
                                        Editar
                                    </button>
                                    <button
                                        type="button"
                                        className="btn apu-btn-table btn-error w-20"
                                        onClick={() => handleDelete(equ)}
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
                            <th className="text-center whitespace-nowrap">Precio Base</th>
                            <th className="text-center whitespace-nowrap">F. Depreciación</th>
                            <th className="text-center whitespace-nowrap">Tipo de Motor</th>
                            <th className="text-center whitespace-nowrap">Fechas</th>
                            <th className="text-center whitespace-nowrap">Acciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? (
                            <tr>
                                <td colSpan={7} className="text-center py-6">
                                    Cargando equipos...
                                </td>
                            </tr>
                        ) : equipments.length === 0 ? (
                            <tr>
                                <td colSpan={7} className="text-center py-6">
                                    No hay equipos registrados.
                                </td>
                            </tr>
                        ) : (
                            equipments.map((equ) => (
                                <tr key={equ.id}>
                                    <td className="font-semibold whitespace-nowrap">{equ.code}</td>
                                    <td className="break-words">{equ.description}</td>
                                    <td className="whitespace-nowrap">
                                        <span className="badge badge-ghost font-mono">
                                            {equ.baseValue.toFixed(2)}
                                        </span>
                                    </td>
                                    <td className="whitespace-nowrap font-mono">{equ.depreciationFactor.toFixed(6)}</td>
                                    <td>{renderMotorTypeBadges(equ.paraTipoM)}</td>
                                    <td className="text-xs text-base-content/70 whitespace-nowrap tabular-nums leading-tight">
                                        <div><span className="font-semibold">Creado:</span> {formatDateTime(equ.createdAt)}</div>
                                        <div><span className="font-semibold">Act.:</span> {formatDateTime(equ.updatedAt)}</div>
                                    </td>
                                    <td className="whitespace-nowrap">
                                        <div className="flex items-center justify-center gap-1.5">
                                            <button
                                                type="button"
                                                className="btn apu-btn-table btn-warning w-20"
                                                onClick={() => openEditModal(equ)}
                                            >
                                                Editar
                                            </button>
                                            <button
                                                type="button"
                                                className="btn apu-btn-table btn-error w-20"
                                                onClick={() => handleDelete(equ)}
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

            {/* MODAL CREAR / EDITAR EQUIPO */}
            {isModalOpen && (
                <div className="modal modal-open z-40" role="dialog" aria-modal="true">
                    <div className="modal-box w-11/12 max-w-lg max-h-[90vh] overflow-y-auto">
                        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 mb-4">
                            <h3 className="font-bold text-lg">
                                {isEditing ? 'Editar Equipo' : 'Registrar Nuevo Equipo'}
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
                                                extractCodificationPrefix(currentEquipment.code) ||
                                                currentEquipment.code.trim().slice(0, 3),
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
                                    <span className="label-text">Código del Equipo*</span>
                                </label>
                                <input
                                    ref={codeInputRef}
                                    id="input-equ-code"
                                    type="text"
                                    name="code"
                                    value={currentEquipment.code}
                                    onChange={handleInputChange}
                                    onBlur={handleCodeBlur}
                                    className="input input-bordered w-full"
                                    placeholder="Ej: EQU-001"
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
                                    value={currentEquipment.description}
                                    onChange={handleInputChange}
                                    className="input input-bordered w-full"
                                    placeholder="Ej: Barnizadora"
                                    required
                                />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="form-control">
                                    <label className="label">
                                        <span className="label-text">Precio Base*</span>
                                    </label>
                                    <input
                                        type="number"
                                        step="any"
                                        name="baseValue"
                                        value={currentEquipment.baseValue}
                                        onChange={handleInputChange}
                                        className="input input-bordered w-full"
                                        placeholder="0.00"
                                        required
                                    />
                                </div>
                                <div className="form-control">
                                    <label className="label">
                                        <span className="label-text">F. Depreciación*</span>
                                    </label>
                                    <input
                                        type="number"
                                        step="any"
                                        name="depreciationFactor"
                                        value={currentEquipment.depreciationFactor}
                                        onChange={handleInputChange}
                                        className="input input-bordered w-full"
                                        placeholder="0.000000"
                                        required
                                    />
                                </div>
                            </div>
                            <MotorTypeSelector
                                value={currentEquipment.paraTipoM}
                                onChange={(next) =>
                                    setCurrentEquipment((prev) => ({ ...prev, paraTipoM: next }))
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
                type="equ"
                codifications={codifications}
                onSelect={handleSelectCodification}
                onClose={() => setIsPickerOpen(false)}
                onRequestCreate={() =>
                    setCreateCodifState({
                        isOpen: true,
                        initialCode:
                            extractCodificationPrefix(currentEquipment.code) ||
                            currentEquipment.code.trim().slice(0, 3),
                    })
                }
            />

            {/* POPUP CREAR CODIFICACIÓN (TIPO BLOQUEADO A "equ") */}
            <CreateCodificationModal
                isOpen={createCodifState.isOpen}
                initialCode={createCodifState.initialCode}
                lockedType="equ"
                onClose={() => setCreateCodifState({ isOpen: false, initialCode: '' })}
                onCreated={handleCodificationCreated}
            />
        </div>
    );
}