import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { catalogService } from '../services/catalogServices';
import { apuService } from '../services/apuServices';
import CodificationPickerModal from '../components/CodificationPickerModal';
import CreateCodificationModal from '../components/CreateCodificationModal';
import {
    ALL_MOTOR_TYPES_VALUE,
    applyCodificationToId,
    extractCodificationPrefix,
    formatMotorType,
    formatParaTipoMLabels,
    isItemCompatibleWithMotorType,
} from '../utils/codificationUtils';
import {
    getProcessStatusMeta,
    isLockedProcessStatus,
} from '../utils/processStatusUtils';
import { useDialog } from '../context/DialogContext';
import type {
    Material,
    Equipment,
    Labor,
    Process,
    CatalogCodification,
    CodificationType,
} from '../types';

const normalizeText = (text: string) =>
    text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const decimalToPercent = (value: number | null | undefined): number => {
    const num = Number(value ?? 0);
    if (Number.isNaN(num)) return 0;
    return parseFloat((num * 100).toFixed(2));
};

const percentToDecimal = (value: string | number): number => {
    const num = parseFloat(String(value));
    if (Number.isNaN(num)) return 0;
    return parseFloat((num / 100).toFixed(4));
};

type ResourceDropdown = {
    type: 'material' | 'equipment' | 'labor';
    index: number;
} | null;

type SelectedIdInput = {
    type: CodificationType;
    index: number;
} | null;

interface CreateCodifModalState {
    isOpen: boolean;
    initialCode: string;
    lockedType: CodificationType;
    rowIndex: number;
}

export default function ApuForm() {
    const navigate = useNavigate();
    const { showAlert } = useDialog();
    const [searchParams] = useSearchParams();

    const createForProcessId = searchParams.get('processId');
    const editServiceId = searchParams.get('serviceId');
    const isEditing = Boolean(editServiceId);

    const [parentProcess, setParentProcess] = useState<Process | null>(null);
    const [editingServiceCode, setEditingServiceCode] = useState<string>('');
    const [catalogMaterials, setCatalogMaterials] = useState<Material[]>([]);
    const [catalogEquipments, setCatalogEquipments] = useState<Equipment[]>([]);
    const [catalogLabors, setCatalogLabors] = useState<Labor[]>([]);
    const [codifications, setCodifications] = useState<CatalogCodification[]>([]);
    const [isSaving, setIsSaving] = useState(false);

    const [activeDropdown, setActiveDropdown] = useState<ResourceDropdown>(null);
    const [highlightedIndex, setHighlightedIndex] = useState(-1);
    const activeDropdownContainerRef = useRef<HTMLDivElement | null>(null);

    // Control de codificaciones (botón amarillo activo al seleccionar input de código + popups)
    const [selectedIdInput, setSelectedIdInput] = useState<SelectedIdInput>(null);
    const [pickerTarget, setPickerTarget] = useState<SelectedIdInput>(null);
    const [createCodifModal, setCreateCodifModal] = useState<CreateCodifModalState | null>(null);
    const lastPromptedRef = useRef<Record<string, string>>({});
    const activeModalRef = useRef<boolean>(false);

    // Estado principal del formulario de Servicio (porcentajes en escala 0-100, p.ej. 75 = 75%)
    const [serviceData, setServiceData] = useState({
        description: '',
        itemQuantity: 1,
        performance: 1,
        socialLawsPercentage: 75,
        adminPercentage: 15,
        utilityContingencyPercentage: 10,
    });

    const [materials, setMaterials] = useState<any[]>([]);
    const [equipments, setEquipments] = useState<any[]>([]);
    const [labors, setLabors] = useState<any[]>([]);

    // Snapshot original para detectar campos modificados en modo edición
    const [originalServiceData, setOriginalServiceData] = useState<typeof serviceData | null>(null);
    const [originalMaterials, setOriginalMaterials] = useState<any[]>([]);
    const [originalEquipments, setOriginalEquipments] = useState<any[]>([]);
    const [originalLabors, setOriginalLabors] = useState<any[]>([]);

    useEffect(() => {
        const fetchCatalogs = async () => {
            try {
                const [mats, eqs, labs, codifs] = await Promise.all([
                    catalogService.getMaterials(),
                    catalogService.getEquipments(),
                    catalogService.getLabors(),
                    catalogService.getCodifications(),
                ]);
                setCatalogMaterials(mats);
                setCatalogEquipments(eqs);
                setCatalogLabors(labs);
                setCodifications(codifs);
            } catch (error) {
                console.error('Error cargando catálogos:', error);
            }
        };
        fetchCatalogs();
    }, []);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (
                activeDropdownContainerRef.current &&
                !activeDropdownContainerRef.current.contains(event.target as Node)
            ) {
                setActiveDropdown(null);
                setHighlightedIndex(-1);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    useEffect(() => {
        const loadContext = async () => {
            try {
                if (editServiceId) {
                    const data = await apuService.getServiceById(editServiceId);
                    if (isLockedProcessStatus(data.process.status)) {
                        const statusLabel = getProcessStatusMeta(data.process.status).label;
                        await showAlert({
                            title: 'Obra bloqueada',
                            message: `La obra ${data.process.code} está en estado "${statusLabel}" y se encuentra bloqueada. No se pueden editar sus servicios.`,
                            variant: 'warning',
                        });
                        navigate(`/apus/detalle?id=${encodeURIComponent(data.process.id)}`, { replace: true });
                        return;
                    }
                    setParentProcess(data.process);
                    setEditingServiceCode(data.service.code);

                    const s = data.service;
                    const loadedService = {
                        description: s.description,
                        itemQuantity: s.itemQuantity,
                        performance: s.performance,
                        socialLawsPercentage: decimalToPercent(s.socialLawsPercentage),
                        adminPercentage: decimalToPercent(s.adminPercentage),
                        utilityContingencyPercentage: decimalToPercent(s.utilityContingencyPercentage),
                    };

                    const loadedMaterials = data.materials.map(m => ({
                        materialId: m.material.id,
                        materialCode: m.material.code,
                        description: m.descriptionSnapshot,
                        unit: m.unitSnapshot,
                        price: m.costApplied,
                        quantity: m.quantity,
                        isNew: false,
                    }));

                    const loadedEquipments = data.equipments.map(e => ({
                        equipmentId: e.equipment.id,
                        equipmentCode: e.equipment.code,
                        description: e.descriptionSnapshot,
                        baseValue: e.valueApplied,
                        depreciation: e.depreciationFactorApplied,
                        quantity: e.quantity,
                        isNew: false,
                    }));

                    const loadedLabors = data.labors.map(l => ({
                        laborId: l.labor.id,
                        laborCode: l.labor.code,
                        description: l.descriptionSnapshot,
                        dailyWage: l.dailyWageApplied,
                        dotation: l.dotation,
                        isNew: false,
                    }));

                    setServiceData(loadedService);
                    setOriginalServiceData(loadedService);

                    setMaterials(loadedMaterials);
                    setOriginalMaterials(loadedMaterials);

                    setEquipments(loadedEquipments);
                    setOriginalEquipments(loadedEquipments);

                    setLabors(loadedLabors);
                    setOriginalLabors(loadedLabors);
                } else if (createForProcessId) {
                    const data = await apuService.getProcessById(createForProcessId);
                    if (isLockedProcessStatus(data.process.status)) {
                        const statusLabel = getProcessStatusMeta(data.process.status).label;
                        await showAlert({
                            title: 'Obra bloqueada',
                            message: `La obra ${data.process.code} está en estado "${statusLabel}" y se encuentra bloqueada. No se pueden agregar servicios.`,
                            variant: 'warning',
                        });
                        navigate(`/apus/detalle?id=${encodeURIComponent(data.process.id)}`, { replace: true });
                        return;
                    }
                    setParentProcess(data.process);
                } else {
                    await showAlert({
                        title: 'Proceso requerido',
                        message: 'Debe seleccionar un proceso (obra) para crear o editar un servicio.',
                        variant: 'warning',
                    });
                    navigate('/apus');
                }
            } catch (err: any) {
                await showAlert({
                    title: 'Error al cargar servicio',
                    message: err.response?.data?.message || 'Error al cargar los datos del servicio.',
                    variant: 'error',
                });
                navigate('/apus');
            }
        };
        loadContext();
    }, [editServiceId, createForProcessId, navigate, showAlert]);

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        setServiceData(prev => ({ ...prev, [name]: value }));
    };

    const focusElement = (id: string) => {
        setTimeout(() => document.getElementById(id)?.focus(), 50);
    };

    const handleEnterFocus = (e: React.KeyboardEvent<HTMLInputElement>, nextId: string) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            focusElement(nextId);
        }
    };

    const closeDropdown = () => {
        setActiveDropdown(null);
        setHighlightedIndex(-1);
    };

    const handleDropdownContainerBlur = (
        e: React.FocusEvent<HTMLDivElement>,
        type: 'material' | 'equipment' | 'labor',
        index: number
    ) => {
        const nextFocused = e.relatedTarget as Node | null;
        if (nextFocused && e.currentTarget.contains(nextFocused)) {
            return;
        }
        if (activeDropdown?.type === type && activeDropdown.index === index) {
            closeDropdown();
        }
    };

    // ==========================================
    // CODIFICACIONES (SELECTOR Y CREACIÓN AL VUELO)
    // ==========================================
    const getRowIdInputElementId = (type: CodificationType, index: number) => {
        if (type === 'mat') return `input-material-id-${index}`;
        if (type === 'equ') return `input-equipment-id-${index}`;
        return `input-labor-id-${index}`;
    };

    const getRowDescInputElementId = (type: CodificationType, index: number) => {
        if (type === 'mat') return `input-material-desc-${index}`;
        if (type === 'equ') return `input-equipment-desc-${index}`;
        return `input-labor-desc-${index}`;
    };

    const focusInputAtEnd = (elementId: string) => {
        window.setTimeout(() => {
            const el = document.getElementById(elementId) as HTMLInputElement | null;
            if (el) {
                el.focus();
                el.setSelectionRange(el.value.length, el.value.length);
            }
        }, 40);
    };

    const getCurrentRowCode = (type: CodificationType, index: number): string => {
        if (type === 'mat') return String(materials[index]?.materialCode || '');
        if (type === 'equ') return String(equipments[index]?.equipmentCode || '');
        return String(labors[index]?.laborCode || '');
    };

    const setCurrentRowCode = (type: CodificationType, index: number, newCode: string) => {
        if (type === 'mat') {
            setMaterials((prev) => prev.map((item, i) => (i === index ? { ...item, materialCode: newCode, materialId: '' } : item)));
        } else if (type === 'equ') {
            setEquipments((prev) => prev.map((item, i) => (i === index ? { ...item, equipmentCode: newCode, equipmentId: '' } : item)));
        } else {
            setLabors((prev) => prev.map((item, i) => (i === index ? { ...item, laborCode: newCode, laborId: '' } : item)));
        }
    };

    const clearLastPromptedForType = (type: CodificationType) => {
        const prefix = `${type}-`;
        Object.keys(lastPromptedRef.current).forEach((k) => {
            if (k.startsWith(prefix)) delete lastPromptedRef.current[k];
        });
    };

    const maybePromptNewCodification = (type: CodificationType, index: number, rawCode: string): boolean => {
        const prefix = extractCodificationPrefix(rawCode);
        if (!prefix) return false;

        const exists = codifications.some((c) => c.code.toUpperCase() === prefix);
        const key = `${type}-${index}`;
        if (!exists && lastPromptedRef.current[key] !== prefix) {
            lastPromptedRef.current[key] = prefix;
            activeModalRef.current = true;
            setCreateCodifModal({
                isOpen: true,
                initialCode: prefix,
                lockedType: type,
                rowIndex: index,
            });
            return true;
        }
        return false;
    };

    const openCodificationPicker = (type: CodificationType) => {
        if (!selectedIdInput || selectedIdInput.type !== type) return;
        activeModalRef.current = true;
        setPickerTarget({ type, index: selectedIdInput.index });
    };

    const handleClosePicker = () => {
        const target = pickerTarget;
        activeModalRef.current = false;
        setPickerTarget(null);
        if (target) {
            window.setTimeout(() => {
                if (activeModalRef.current) return;
                const el = document.getElementById(getRowIdInputElementId(target.type, target.index)) as HTMLInputElement | null;
                if (el) {
                    el.focus();
                    el.setSelectionRange(el.value.length, el.value.length);
                }
            }, 40);
        }
    };

    const handleSelectCodification = (codif: CatalogCodification) => {
        if (!pickerTarget) return;
        const { type, index } = pickerTarget;
        const currentCode = getCurrentRowCode(type, index);
        const updatedCode = applyCodificationToId(currentCode, codif.code);
        setCurrentRowCode(type, index, updatedCode);
        lastPromptedRef.current[`${type}-${index}`] = codif.code.toUpperCase();
        activeModalRef.current = false;
        setPickerTarget(null);
        focusInputAtEnd(getRowIdInputElementId(type, index));
    };

    const handleRequestCreateFromPicker = () => {
        if (!pickerTarget) return;
        const { type, index } = pickerTarget;
        activeModalRef.current = true;
        setPickerTarget(null);
        setCreateCodifModal({
            isOpen: true,
            initialCode: '',
            lockedType: type,
            rowIndex: index,
        });
    };

    const handleCodificationCreated = (created: CatalogCodification) => {
        setCodifications((prev) =>
            [...prev, created].sort((a, b) => a.code.localeCompare(b.code))
        );
        if (!createCodifModal) return;

        const { lockedType, rowIndex } = createCodifModal;
        const key = `${lockedType}-${rowIndex}`;
        lastPromptedRef.current[key] = created.code.toUpperCase();

        const currentTrimmed = getCurrentRowCode(lockedType, rowIndex).trim();
        const existingPrefix = extractCodificationPrefix(currentTrimmed);
        const needsSuffix =
            !currentTrimmed ||
            !existingPrefix ||
            existingPrefix !== created.code.toUpperCase() ||
            currentTrimmed.toUpperCase() === created.code.toUpperCase() ||
            currentTrimmed.endsWith('-');

        if (needsSuffix) {
            setCurrentRowCode(lockedType, rowIndex, applyCodificationToId(currentTrimmed, created.code));
            focusInputAtEnd(getRowIdInputElementId(lockedType, rowIndex));
        } else {
            focusElement(getRowDescInputElementId(lockedType, rowIndex));
        }
    };

    const handleCloseCreateCodifModal = () => {
        activeModalRef.current = false;
        setCreateCodifModal(null);
    };

    // ==========================================
    // COMPATIBILIDAD POR TIPO DE MOTOR DE LA OBRA
    // ==========================================
    const processMotorType = parentProcess?.tipoM || '';
    const incompatibleInputClass = 'input-error !border-error !bg-error/10 !text-error';

    const getMaterialCatalogMatch = (mat: any): Material | undefined => {
        const id = String(mat.materialId || '').trim();
        if (id) {
            const byId = catalogMaterials.find((m) => m.id === id);
            if (byId) return byId;
        }
        const code = String(mat.materialCode || '').trim().toLowerCase();
        if (code) {
            return catalogMaterials.find((m) => m.code.toLowerCase() === code);
        }
        if (!mat.isNew) {
            const desc = normalizeText(String(mat.description || ''));
            if (desc) {
                const exactMatches = catalogMaterials.filter((m) => normalizeText(m.description) === desc);
                if (
                    exactMatches.length > 0 &&
                    exactMatches.every((m) => !isItemCompatibleWithMotorType(m.paraTipoM, processMotorType))
                ) {
                    return exactMatches[0];
                }
            }
        }
        return undefined;
    };

    const getEquipmentCatalogMatch = (eq: any): Equipment | undefined => {
        const id = String(eq.equipmentId || '').trim();
        if (id) {
            const byId = catalogEquipments.find((e) => e.id === id);
            if (byId) return byId;
        }
        const code = String(eq.equipmentCode || '').trim().toLowerCase();
        if (code) {
            return catalogEquipments.find((e) => e.code.toLowerCase() === code);
        }
        if (!eq.isNew) {
            const desc = normalizeText(String(eq.description || ''));
            if (desc) {
                const exactMatches = catalogEquipments.filter((e) => normalizeText(e.description) === desc);
                if (
                    exactMatches.length > 0 &&
                    exactMatches.every((e) => !isItemCompatibleWithMotorType(e.paraTipoM, processMotorType))
                ) {
                    return exactMatches[0];
                }
            }
        }
        return undefined;
    };

    const getLaborCatalogMatch = (lab: any): Labor | undefined => {
        const id = String(lab.laborId || '').trim();
        if (id) {
            const byId = catalogLabors.find((l) => l.id === id);
            if (byId) return byId;
        }
        const code = String(lab.laborCode || '').trim().toLowerCase();
        if (code) {
            return catalogLabors.find((l) => l.code.toLowerCase() === code);
        }
        if (!lab.isNew) {
            const desc = normalizeText(String(lab.description || ''));
            if (desc) {
                const exactMatches = catalogLabors.filter((l) => normalizeText(l.description) === desc);
                if (
                    exactMatches.length > 0 &&
                    exactMatches.every((l) => !isItemCompatibleWithMotorType(l.paraTipoM, processMotorType))
                ) {
                    return exactMatches[0];
                }
            }
        }
        return undefined;
    };

    // ==========================================
    // MATERIALES (CÓDIGO + BÚSQUEDA POR DESCRIPCIÓN)
    // ==========================================
    const getFilteredMaterials = (query: string) => {
        const normalized = normalizeText(query);
        if (!normalized) return [];
        return catalogMaterials.filter(
            (m) =>
                isItemCompatibleWithMotorType(m.paraTipoM, processMotorType) &&
                normalizeText(m.description).startsWith(normalized)
        );
    };

    const addMaterial = () => {
        setMaterials([...materials, { materialId: '', materialCode: '', description: '', unit: '', price: '', quantity: '', isNew: false }]);
        focusElement(`input-material-id-${materials.length}`);
    };
    const removeMaterial = (index: number) => {
        setMaterials(materials.filter((_, i) => i !== index));
        if (selectedIdInput?.type === 'mat') setSelectedIdInput(null);
        clearLastPromptedForType('mat');
        closeDropdown();
    };
    const updateMaterial = (index: number, field: string, value: string | number | boolean) => {
        const newMaterials = [...materials];
        newMaterials[index] = { ...newMaterials[index], [field]: value };
        setMaterials(newMaterials);
    };
    const updateMaterialCode = (index: number, value: string) => {
        const newMaterials = [...materials];
        newMaterials[index] = { ...newMaterials[index], materialCode: value, materialId: '' };
        setMaterials(newMaterials);
    };
    const selectMaterial = (index: number, found: Material) => {
        const newMats = [...materials];
        newMats[index] = {
            ...newMats[index],
            materialId: found.id,
            materialCode: found.code,
            description: found.description,
            unit: found.unit,
            price: found.baseCost,
            isNew: false,
        };
        setMaterials(newMats);
        closeDropdown();
        if (isItemCompatibleWithMotorType(found.paraTipoM, processMotorType)) {
            focusElement(`input-material-qty-${index}`);
        }
    };
    const handleMaterialAutoFill = (index: number, codeToSearch: string) => {
        const trimmed = codeToSearch.trim();
        if (!trimmed) return;
        const found = catalogMaterials.find(m => m.code.toLowerCase() === trimmed.toLowerCase());
        if (found) {
            selectMaterial(index, found);
        } else {
            const newMats = [...materials];
            const current = newMats[index];
            const descBelongsToExisting = catalogMaterials.some(
                m => normalizeText(m.description) === normalizeText(current.description || '')
            );
            newMats[index] = {
                ...current,
                materialId: '',
                description: descBelongsToExisting ? '' : current.description,
                unit: descBelongsToExisting ? '' : current.unit,
                price: descBelongsToExisting ? '' : current.price,
                isNew: true,
            };
            setMaterials(newMats);
            const prompted = maybePromptNewCodification('mat', index, trimmed);
            if (!prompted) {
                focusElement(`input-material-desc-${index}`);
            }
        }
    };
    const handleMaterialDescChange = (index: number, value: string) => {
        const newMats = [...materials];
        const current = newMats[index];
        if (current.isNew) {
            newMats[index] = { ...current, description: value };
        } else {
            newMats[index] = { ...current, materialId: '', materialCode: '', description: value, unit: '', price: '', isNew: false };
        }
        setMaterials(newMats);
        setActiveDropdown(value.trim().length > 0 ? { type: 'material', index } : null);
        setHighlightedIndex(-1);
    };
    const handleMaterialDescKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
        const isOpen = activeDropdown?.type === 'material' && activeDropdown.index === index;
        const matches = isOpen ? getFilteredMaterials(materials[index].description || '') : [];

        if (isOpen && e.key === 'Escape') {
            closeDropdown();
            return;
        }

        if (isOpen && matches.length > 0) {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setHighlightedIndex(prev => (prev + 1) % matches.length);
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                setHighlightedIndex(prev => (prev <= 0 ? matches.length - 1 : prev - 1));
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                if (highlightedIndex >= 0 && highlightedIndex < matches.length) {
                    selectMaterial(index, matches[highlightedIndex]);
                } else if (!materials[index].isNew && matches.length === 1) {
                    selectMaterial(index, matches[0]);
                } else {
                    closeDropdown();
                    focusElement(materials[index].isNew ? `input-material-unit-${index}` : `input-material-qty-${index}`);
                }
                return;
            }
        }
        if (isOpen && e.key === 'Enter') {
            closeDropdown();
        }
        handleEnterFocus(e, materials[index].isNew ? `input-material-unit-${index}` : `input-material-qty-${index}`);
    };

    // ==========================================
    // EQUIPOS (CÓDIGO + BÚSQUEDA POR DESCRIPCIÓN)
    // ==========================================
    const getFilteredEquipments = (query: string) => {
        const normalized = normalizeText(query);
        if (!normalized) return [];
        return catalogEquipments.filter(
            (eq) =>
                isItemCompatibleWithMotorType(eq.paraTipoM, processMotorType) &&
                normalizeText(eq.description).startsWith(normalized)
        );
    };

    const addEquipment = () => {
        setEquipments([...equipments, { equipmentId: '', equipmentCode: '', description: '', baseValue: '', depreciation: '', quantity: '', isNew: false }]);
        focusElement(`input-equipment-id-${equipments.length}`);
    };
    const removeEquipment = (index: number) => {
        setEquipments(equipments.filter((_, i) => i !== index));
        if (selectedIdInput?.type === 'equ') setSelectedIdInput(null);
        clearLastPromptedForType('equ');
        closeDropdown();
    };
    const updateEquipment = (index: number, field: string, value: string | number | boolean) => {
        const newEqs = [...equipments];
        newEqs[index] = { ...newEqs[index], [field]: value };
        setEquipments(newEqs);
    };
    const updateEquipmentCode = (index: number, value: string) => {
        const newEqs = [...equipments];
        newEqs[index] = { ...newEqs[index], equipmentCode: value, equipmentId: '' };
        setEquipments(newEqs);
    };
    const selectEquipment = (index: number, found: Equipment) => {
        const newEqs = [...equipments];
        newEqs[index] = {
            ...newEqs[index],
            equipmentId: found.id,
            equipmentCode: found.code,
            description: found.description,
            baseValue: found.baseValue,
            depreciation: found.depreciationFactor,
            isNew: false,
        };
        setEquipments(newEqs);
        closeDropdown();
        if (isItemCompatibleWithMotorType(found.paraTipoM, processMotorType)) {
            focusElement(`input-equipment-qty-${index}`);
        }
    };
    const handleEquipmentAutoFill = (index: number, codeToSearch: string) => {
        const trimmed = codeToSearch.trim();
        if (!trimmed) return;
        const found = catalogEquipments.find(e => e.code.toLowerCase() === trimmed.toLowerCase());
        if (found) {
            selectEquipment(index, found);
        } else {
            const newEqs = [...equipments];
            const current = newEqs[index];
            const descBelongsToExisting = catalogEquipments.some(
                e => normalizeText(e.description) === normalizeText(current.description || '')
            );
            newEqs[index] = {
                ...current,
                equipmentId: '',
                description: descBelongsToExisting ? '' : current.description,
                baseValue: descBelongsToExisting ? '' : current.baseValue,
                depreciation: descBelongsToExisting ? '' : current.depreciation,
                isNew: true,
            };
            setEquipments(newEqs);
            const prompted = maybePromptNewCodification('equ', index, trimmed);
            if (!prompted) {
                focusElement(`input-equipment-desc-${index}`);
            }
        }
    };
    const handleEquipmentDescChange = (index: number, value: string) => {
        const newEqs = [...equipments];
        const current = newEqs[index];
        if (current.isNew) {
            newEqs[index] = { ...current, description: value };
        } else {
            newEqs[index] = { ...current, equipmentId: '', equipmentCode: '', description: value, baseValue: '', depreciation: '', isNew: false };
        }
        setEquipments(newEqs);
        setActiveDropdown(value.trim().length > 0 ? { type: 'equipment', index } : null);
        setHighlightedIndex(-1);
    };
    const handleEquipmentDescKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
        const isOpen = activeDropdown?.type === 'equipment' && activeDropdown.index === index;
        const matches = isOpen ? getFilteredEquipments(equipments[index].description || '') : [];

        if (isOpen && e.key === 'Escape') {
            closeDropdown();
            return;
        }

        if (isOpen && matches.length > 0) {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setHighlightedIndex(prev => (prev + 1) % matches.length);
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                setHighlightedIndex(prev => (prev <= 0 ? matches.length - 1 : prev - 1));
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                if (highlightedIndex >= 0 && highlightedIndex < matches.length) {
                    selectEquipment(index, matches[highlightedIndex]);
                } else if (!equipments[index].isNew && matches.length === 1) {
                    selectEquipment(index, matches[0]);
                } else {
                    closeDropdown();
                    focusElement(equipments[index].isNew ? `input-equipment-price-${index}` : `input-equipment-qty-${index}`);
                }
                return;
            }
        }
        if (isOpen && e.key === 'Enter') {
            closeDropdown();
        }
        handleEnterFocus(e, equipments[index].isNew ? `input-equipment-price-${index}` : `input-equipment-qty-${index}`);
    };

    // ==========================================
    // MANO DE OBRA (CÓDIGO + BÚSQUEDA POR DESCRIPCIÓN)
    // ==========================================
    const getFilteredLabors = (query: string) => {
        const normalized = normalizeText(query);
        if (!normalized) return [];
        return catalogLabors.filter(
            (l) =>
                isItemCompatibleWithMotorType(l.paraTipoM, processMotorType) &&
                normalizeText(l.description).startsWith(normalized)
        );
    };

    const addLabor = () => {
        setLabors([...labors, { laborId: '', laborCode: '', description: '', dailyWage: '', dotation: '', isNew: false }]);
        focusElement(`input-labor-id-${labors.length}`);
    };
    const removeLabor = (index: number) => {
        setLabors(labors.filter((_, i) => i !== index));
        if (selectedIdInput?.type === 'mdo') setSelectedIdInput(null);
        clearLastPromptedForType('mdo');
        closeDropdown();
    };
    const updateLabor = (index: number, field: string, value: string | number | boolean) => {
        const newLabs = [...labors];
        newLabs[index] = { ...newLabs[index], [field]: value };
        setLabors(newLabs);
    };
    const updateLaborCode = (index: number, value: string) => {
        const newLabs = [...labors];
        newLabs[index] = { ...newLabs[index], laborCode: value, laborId: '' };
        setLabors(newLabs);
    };
    const selectLabor = (index: number, found: Labor) => {
        const newLabs = [...labors];
        newLabs[index] = {
            ...newLabs[index],
            laborId: found.id,
            laborCode: found.code,
            description: found.description,
            dailyWage: found.baseDailyWage,
            isNew: false,
        };
        setLabors(newLabs);
        closeDropdown();
        if (isItemCompatibleWithMotorType(found.paraTipoM, processMotorType)) {
            focusElement(`input-labor-qty-${index}`);
        }
    };
    const handleLaborAutoFill = (index: number, codeToSearch: string) => {
        const trimmed = codeToSearch.trim();
        if (!trimmed) return;
        const found = catalogLabors.find(l => l.code.toLowerCase() === trimmed.toLowerCase());
        if (found) {
            selectLabor(index, found);
        } else {
            const newLabs = [...labors];
            const current = newLabs[index];
            const descBelongsToExisting = catalogLabors.some(
                l => normalizeText(l.description) === normalizeText(current.description || '')
            );
            newLabs[index] = {
                ...current,
                laborId: '',
                description: descBelongsToExisting ? '' : current.description,
                dailyWage: descBelongsToExisting ? '' : current.dailyWage,
                isNew: true,
            };
            setLabors(newLabs);
            const prompted = maybePromptNewCodification('mdo', index, trimmed);
            if (!prompted) {
                focusElement(`input-labor-desc-${index}`);
            }
        }
    };
    const handleLaborDescChange = (index: number, value: string) => {
        const newLabs = [...labors];
        const current = newLabs[index];
        if (current.isNew) {
            newLabs[index] = { ...current, description: value };
        } else {
            newLabs[index] = { ...current, laborId: '', laborCode: '', description: value, dailyWage: '', isNew: false };
        }
        setLabors(newLabs);
        setActiveDropdown(value.trim().length > 0 ? { type: 'labor', index } : null);
        setHighlightedIndex(-1);
    };
    const handleLaborDescKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
        const isOpen = activeDropdown?.type === 'labor' && activeDropdown.index === index;
        const matches = isOpen ? getFilteredLabors(labors[index].description || '') : [];

        if (isOpen && e.key === 'Escape') {
            closeDropdown();
            return;
        }

        if (isOpen && matches.length > 0) {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setHighlightedIndex(prev => (prev + 1) % matches.length);
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                setHighlightedIndex(prev => (prev <= 0 ? matches.length - 1 : prev - 1));
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                if (highlightedIndex >= 0 && highlightedIndex < matches.length) {
                    selectLabor(index, matches[highlightedIndex]);
                } else if (!labors[index].isNew && matches.length === 1) {
                    selectLabor(index, matches[0]);
                } else {
                    closeDropdown();
                    focusElement(labors[index].isNew ? `input-labor-wage-${index}` : `input-labor-qty-${index}`);
                }
                return;
            }
        }
        if (isOpen && e.key === 'Enter') {
            closeDropdown();
        }
        handleEnterFocus(e, labors[index].isNew ? `input-labor-wage-${index}` : `input-labor-qty-${index}`);
    };

    // RESALTADO DE CAMPOS MODIFICADOS EN EDICIÓN
    const getFieldHighlight = (field: keyof typeof serviceData) => {
        if (!isEditing || !originalServiceData) return '';
        return String(serviceData[field]) !== String(originalServiceData[field])
            ? 'bg-warning/20 border-warning'
            : '';
    };

    const getListHighlight = (originalList: any[], index: number, field: string, currentValue: any) => {
        if (!isEditing) return '';
        const originalItem = originalList[index];
        if (!originalItem || String(currentValue) !== String(originalItem[field])) {
            return 'bg-warning/20 border-warning';
        }
        return '';
    };

    const handleSubmit = async () => {
        if (materials.some(m => !String(m.materialCode || '').trim())) {
            await showAlert({
                title: 'Material incompleto',
                message: 'Hay un material sin código. Selecciona uno del listado o ingresa un código para crearlo nuevo.',
                variant: 'warning',
            });
            return;
        }
        if (equipments.some(e => !String(e.equipmentCode || '').trim())) {
            await showAlert({
                title: 'Equipo incompleto',
                message: 'Hay un equipo sin código. Selecciona uno del listado o ingresa un código para crearlo nuevo.',
                variant: 'warning',
            });
            return;
        }
        if (labors.some(l => !String(l.laborCode || '').trim())) {
            await showAlert({
                title: 'Mano de obra incompleta',
                message: 'Hay un cargo de mano de obra sin código. Selecciona uno del listado o ingresa un código para crearlo nuevo.',
                variant: 'warning',
            });
            return;
        }
        for (const eq of equipments) {
            if (eq.isNew) {
                const dep = parseFloat(String(eq.depreciation));
                if (Number.isNaN(dep) || dep === 0) {
                    await showAlert({
                        title: 'Factor de depreciación inválido',
                        message: `El factor de depreciación del equipo "${eq.equipmentCode || eq.description}" no puede ser 0.`,
                        variant: 'warning',
                    });
                    return;
                }
                if (dep < 0) {
                    await showAlert({
                        title: 'Factor de depreciación inválido',
                        message: `El factor de depreciación del equipo "${eq.equipmentCode || eq.description}" debe ser mayor que 0.`,
                        variant: 'warning',
                    });
                    return;
                }
            }
        }

        for (const mat of materials) {
            const match = getMaterialCatalogMatch(mat);
            if (match && !isItemCompatibleWithMotorType(match.paraTipoM, processMotorType)) {
                await showAlert({
                    title: 'Material incompatible',
                    message: `El material "${match.code} - ${match.description}" no corresponde a obras de motor ${formatMotorType(processMotorType)} (solo aplica para: ${formatParaTipoMLabels(match.paraTipoM)}).`,
                    variant: 'warning',
                });
                return;
            }
        }
        for (const eq of equipments) {
            const match = getEquipmentCatalogMatch(eq);
            if (match && !isItemCompatibleWithMotorType(match.paraTipoM, processMotorType)) {
                await showAlert({
                    title: 'Equipo incompatible',
                    message: `El equipo "${match.code} - ${match.description}" no corresponde a obras de motor ${formatMotorType(processMotorType)} (solo aplica para: ${formatParaTipoMLabels(match.paraTipoM)}).`,
                    variant: 'warning',
                });
                return;
            }
        }
        for (const lab of labors) {
            const match = getLaborCatalogMatch(lab);
            if (match && !isItemCompatibleWithMotorType(match.paraTipoM, processMotorType)) {
                await showAlert({
                    title: 'Cargo incompatible',
                    message: `El cargo "${match.code} - ${match.description}" no corresponde a obras de motor ${formatMotorType(processMotorType)} (solo aplica para: ${formatParaTipoMLabels(match.paraTipoM)}).`,
                    variant: 'warning',
                });
                return;
            }
        }

        const percentageChecks: Array<{ label: string; value: string | number }> = [
            { label: 'Leyes Sociales', value: serviceData.socialLawsPercentage },
            { label: 'Administración', value: serviceData.adminPercentage },
            { label: 'Utilidad', value: serviceData.utilityContingencyPercentage },
        ];
        for (const item of percentageChecks) {
            const parsed = parseFloat(String(item.value));
            if (Number.isNaN(parsed) || parsed < 0 || parsed > 999.99) {
                await showAlert({
                    title: 'Porcentaje inválido',
                    message: `El porcentaje de ${item.label} debe ser un número entre 0% y 999.99%.`,
                    variant: 'warning',
                });
                return;
            }
        }

        try {
            setIsSaving(true);

            // 1. Resolver/Crear Materiales nuevos al vuelo y obtener sus UUIDs
            const createdMaterialsByCode = new Map<string, Material>();
            const resolvedMaterialIds: string[] = [];
            for (const mat of materials) {
                const code = String(mat.materialCode || '').trim();
                const key = code.toLowerCase();
                const existing =
                    createdMaterialsByCode.get(key) ||
                    catalogMaterials.find((m) => m.code.toLowerCase() === key);

                if (existing) {
                    resolvedMaterialIds.push(existing.id);
                } else if (mat.isNew || !mat.materialId) {
                    const created = await catalogService.createMaterial({
                        code,
                        description: mat.description.trim(),
                        unit: mat.unit.trim(),
                        baseCost: parseFloat(mat.price),
                        paraTipoM: ALL_MOTOR_TYPES_VALUE,
                    });
                    createdMaterialsByCode.set(key, created);
                    resolvedMaterialIds.push(created.id);
                } else {
                    resolvedMaterialIds.push(mat.materialId);
                }
            }
            if (createdMaterialsByCode.size > 0) {
                setCatalogMaterials((prev) => [...prev, ...createdMaterialsByCode.values()]);
            }

            // 2. Resolver/Crear Equipos nuevos al vuelo y obtener sus UUIDs
            const createdEquipmentsByCode = new Map<string, Equipment>();
            const resolvedEquipmentIds: string[] = [];
            for (const eq of equipments) {
                const code = String(eq.equipmentCode || '').trim();
                const key = code.toLowerCase();
                const existing =
                    createdEquipmentsByCode.get(key) ||
                    catalogEquipments.find((e) => e.code.toLowerCase() === key);

                if (existing) {
                    resolvedEquipmentIds.push(existing.id);
                } else if (eq.isNew || !eq.equipmentId) {
                    const created = await catalogService.createEquipment({
                        code,
                        description: eq.description.trim(),
                        baseValue: parseFloat(eq.baseValue),
                        depreciationFactor: parseFloat(eq.depreciation),
                        paraTipoM: ALL_MOTOR_TYPES_VALUE,
                    });
                    createdEquipmentsByCode.set(key, created);
                    resolvedEquipmentIds.push(created.id);
                } else {
                    resolvedEquipmentIds.push(eq.equipmentId);
                }
            }
            if (createdEquipmentsByCode.size > 0) {
                setCatalogEquipments((prev) => [...prev, ...createdEquipmentsByCode.values()]);
            }

            // 3. Resolver/Crear Cargos nuevos al vuelo y obtener sus UUIDs
            const createdLaborsByCode = new Map<string, Labor>();
            const resolvedLaborIds: string[] = [];
            for (const lab of labors) {
                const code = String(lab.laborCode || '').trim();
                const key = code.toLowerCase();
                const existing =
                    createdLaborsByCode.get(key) ||
                    catalogLabors.find((l) => l.code.toLowerCase() === key);

                if (existing) {
                    resolvedLaborIds.push(existing.id);
                } else if (lab.isNew || !lab.laborId) {
                    const created = await catalogService.createLabor({
                        code,
                        description: lab.description.trim(),
                        baseDailyWage: parseFloat(lab.dailyWage),
                        paraTipoM: ALL_MOTOR_TYPES_VALUE,
                    });
                    createdLaborsByCode.set(key, created);
                    resolvedLaborIds.push(created.id);
                } else {
                    resolvedLaborIds.push(lab.laborId);
                }
            }
            if (createdLaborsByCode.size > 0) {
                setCatalogLabors((prev) => [...prev, ...createdLaborsByCode.values()]);
            }

            // 4. Estructurar ServiceRequestDTO con UUIDs
            const serviceDTO = {
                description: serviceData.description,
                itemQuantity: parseFloat(serviceData.itemQuantity.toString()),
                performance: parseFloat(serviceData.performance.toString()),
                socialLawsPercentage: percentToDecimal(serviceData.socialLawsPercentage),
                adminPercentage: percentToDecimal(serviceData.adminPercentage),
                utilityContingencyPercentage: percentToDecimal(serviceData.utilityContingencyPercentage),
                materials: materials.map((m, idx) => ({ materialId: resolvedMaterialIds[idx], quantity: parseFloat(m.quantity) })),
                equipments: equipments.map((e, idx) => ({ equipmentId: resolvedEquipmentIds[idx], quantity: parseFloat(e.quantity) })),
                labors: labors.map((l, idx) => ({ laborId: resolvedLaborIds[idx], dotation: parseFloat(l.dotation) })),
            };

            // 5. Enviar al Backend
            if (isEditing && editServiceId) {
                const updated = await apuService.updateService(editServiceId, serviceDTO);
                await showAlert({
                    title: 'Servicio actualizado',
                    message: `Servicio ${updated.code} actualizado correctamente.`,
                    variant: 'success',
                });
                navigate(`/apus/servicio/detalle?serviceId=${encodeURIComponent(updated.id)}`);
            } else if (parentProcess) {
                const created = await apuService.createService(parentProcess.id, serviceDTO);
                await showAlert({
                    title: 'Servicio creado',
                    message: `Servicio ${created.code} generado y guardado exitosamente.`,
                    variant: 'success',
                });
                navigate(`/apus/detalle?id=${encodeURIComponent(parentProcess.id)}`);
            }
        } catch (error: any) {
            await showAlert({
                title: `Error al ${isEditing ? 'actualizar' : 'crear'} servicio`,
                message: error.response?.data?.message || 'Revisa los campos',
                variant: 'error',
            });
        } finally {
            setIsSaving(false);
        }
    };

    const goBack = () => {
        if (parentProcess) {
            navigate(`/apus/detalle?id=${encodeURIComponent(parentProcess.id)}`);
        } else {
            navigate('/apus');
        }
    };

    return (
        <div className="p-4 sm:p-6 bg-base-100 rounded-box shadow max-w-5xl mx-auto border border-base-200">
            <div className="flex flex-col lg:flex-row lg:justify-between lg:items-start gap-3 mb-6 border-b border-base-300 pb-4">
                <div className="min-w-0">
                    <h1 className="text-xl sm:text-2xl font-bold break-words">
                        {isEditing
                            ? `Editar Servicio${editingServiceCode ? ` (${editingServiceCode})` : ''}`
                            : 'Agregar Nuevo Servicio (APU)'}
                    </h1>
                    {parentProcess && (
                        <p className="text-sm text-base-content/70 mt-1 flex flex-wrap items-center gap-2">
                            <span className="break-words">
                                Obra: <strong className="text-base-content">{parentProcess.code}</strong> — {parentProcess.mainProcess} ({parentProcess.company?.name})
                            </span>
                            {processMotorType && (
                                <span className="badge badge-info badge-outline badge-sm font-medium shrink-0">
                                    Motor: {formatMotorType(processMotorType)}
                                </span>
                            )}
                        </p>
                    )}
                </div>
                <div className="flex justify-center lg:justify-end w-full lg:w-auto shrink-0">
                    <button type="button" onClick={goBack} className="btn btn-outline btn-sm whitespace-nowrap w-48">
                        Volver a la Obra
                    </button>
                </div>
            </div>

            {/* NOMBRE / DESCRIPCIÓN DEL SERVICIO */}
            <div className="mb-6">
                <div className="form-control">
                    <label className="label"><span className="label-text font-bold">Nombre / Descripción del Servicio*</span></label>
                    <input
                        id="input-description"
                        type="text"
                        name="description"
                        value={serviceData.description}
                        onChange={handleInputChange}
                        onKeyDown={(e) => handleEnterFocus(e, 'input-itemQuantity')}
                        className={`input input-bordered w-full ${getFieldHighlight('description')}`}
                        placeholder="Ej: Rebobinado de estator trifásico, Cambio de rodamientos..."
                        autoFocus
                        required
                    />
                </div>
            </div>

            {/* VARIABLES DE CÁLCULO */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4 mb-8">
                <div className="form-control">
                    <label className="label"><span className="label-text font-bold">Cantidad</span></label>
                    <input id="input-itemQuantity" type="number" name="itemQuantity" value={serviceData.itemQuantity} onChange={handleInputChange} onKeyDown={(e) => handleEnterFocus(e, 'input-performance')} className={`input input-bordered w-full ${getFieldHighlight('itemQuantity')}`} step="0.01" />
                </div>
                <div className="form-control">
                    <label className="label"><span className="label-text font-bold text-primary">Rendimiento*</span></label>
                    <input id="input-performance" type="number" name="performance" value={serviceData.performance} onChange={handleInputChange} onKeyDown={(e) => handleEnterFocus(e, 'input-socialLawsPercentage')} className={`input input-bordered border-primary w-full ${getFieldHighlight('performance')}`} step="0.01" required />
                </div>
                <div className="form-control">
                    <label className="label" htmlFor="input-socialLawsPercentage"><span className="label-text">Leyes Soc.</span></label>
                    <div className="join w-full">
                        <input
                            id="input-socialLawsPercentage"
                            type="number"
                            name="socialLawsPercentage"
                            value={serviceData.socialLawsPercentage}
                            onChange={handleInputChange}
                            onKeyDown={(e) => handleEnterFocus(e, 'input-adminPercentage')}
                            className={`input input-bordered join-item w-full min-w-0 ${getFieldHighlight('socialLawsPercentage')}`}
                            min="0"
                            max="999.99"
                            step="any"
                        />
                        <span className="join-item flex items-center justify-center px-3 bg-base-200 border border-l-0 border-base-300 text-sm font-semibold text-base-content/70 select-none">
                            %
                        </span>
                    </div>
                </div>
                <div className="form-control">
                    <label className="label" htmlFor="input-adminPercentage"><span className="label-text">Admin.</span></label>
                    <div className="join w-full">
                        <input
                            id="input-adminPercentage"
                            type="number"
                            name="adminPercentage"
                            value={serviceData.adminPercentage}
                            onChange={handleInputChange}
                            onKeyDown={(e) => handleEnterFocus(e, 'input-utilityContingencyPercentage')}
                            className={`input input-bordered join-item w-full min-w-0 ${getFieldHighlight('adminPercentage')}`}
                            min="0"
                            max="999.99"
                            step="any"
                        />
                        <span className="join-item flex items-center justify-center px-3 bg-base-200 border border-l-0 border-base-300 text-sm font-semibold text-base-content/70 select-none">
                            %
                        </span>
                    </div>
                </div>
                <div className="form-control col-span-2 sm:col-span-1">
                    <label className="label" htmlFor="input-utilityContingencyPercentage"><span className="label-text">Utilidad</span></label>
                    <div className="join w-full">
                        <input
                            id="input-utilityContingencyPercentage"
                            type="number"
                            name="utilityContingencyPercentage"
                            value={serviceData.utilityContingencyPercentage}
                            onChange={handleInputChange}
                            onKeyDown={(e) => handleEnterFocus(e, materials.length > 0 ? 'input-material-id-0' : 'btn-add-material')}
                            className={`input input-bordered join-item w-full min-w-0 ${getFieldHighlight('utilityContingencyPercentage')}`}
                            min="0"
                            max="999.99"
                            step="any"
                        />
                        <span className="join-item flex items-center justify-center px-3 bg-base-200 border border-l-0 border-base-300 text-sm font-semibold text-base-content/70 select-none">
                            %
                        </span>
                    </div>
                </div>
            </div>

            {/* LISTAS DE DETALLES */}
            <div className="flex flex-col gap-6 mb-8">

                {/* MATERIALES */}
                <div className="bg-base-200/50 border border-base-300 p-3.5 sm:p-6 rounded-xl">
                    <div className="flex flex-col sm:flex-row items-center sm:justify-between gap-2 mb-4">
                        <h3 className="text-lg text-base-content font-medium flex items-center gap-2"><span>🔧</span> Materiales</h3>
                        <button
                            type="button"
                            data-codif-picker-btn="true"
                            disabled={selectedIdInput?.type !== 'mat'}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => openCodificationPicker('mat')}
                            className={`btn btn-sm whitespace-nowrap w-48 ${selectedIdInput?.type === 'mat' ? 'btn-warning' : 'btn-disabled'}`}
                            title={
                                selectedIdInput?.type === 'mat'
                                    ? 'Seleccionar codificación existente para el campo Código seleccionado'
                                    : 'Selecciona un campo de código de material para habilitar'
                            }
                        >
                            Usar codificación
                        </button>
                    </div>
                    <div className="hidden lg:grid grid-cols-[120px_minmax(150px,1fr)_80px_100px_100px_40px] gap-3 px-1 mb-2 text-sm font-semibold text-base-content/70">
                        <div>Código</div><div>Descripción</div><div>Unidad</div><div>Precio</div><div>Cantidad</div><div></div>
                    </div>
                    {materials.map((mat, index) => {
                        const isOpen = activeDropdown?.type === 'material' && activeDropdown.index === index;
                        const matches = isOpen ? getFilteredMaterials(mat.description || '') : [];
                        const isIdSelected = selectedIdInput?.type === 'mat' && selectedIdInput.index === index;
                        const catMatch = getMaterialCatalogMatch(mat);
                        const isIncompatible = Boolean(
                            catMatch && !isItemCompatibleWithMotorType(catMatch.paraTipoM, processMotorType)
                        );
                        return (
                            <div key={`mat-${index}`} className="mb-3 lg:mb-2">
                                <div className={`grid grid-cols-2 sm:grid-cols-6 lg:grid-cols-[120px_minmax(150px,1fr)_80px_100px_100px_40px] gap-2.5 lg:gap-3 lg:items-center p-3 lg:p-1 rounded-lg lg:rounded ${
                                    isIncompatible
                                        ? 'bg-error/10 border border-error'
                                        : mat.isNew
                                            ? 'bg-warning/10 border border-warning/30'
                                            : 'max-lg:bg-base-100 max-lg:border max-lg:border-base-300'
                                }`}>
                                    <div className="col-span-2 sm:col-span-2 lg:col-span-1">
                                        <span className="lg:hidden text-[11px] font-semibold text-base-content/70 mb-1 block">Código</span>
                                        <input
                                            id={`input-material-id-${index}`}
                                            type="text"
                                            className={`input input-sm input-bordered w-full ${
                                                isIncompatible
                                                    ? incompatibleInputClass
                                                    : `${isIdSelected ? 'border-warning ring-1 ring-warning' : ''} ${getListHighlight(originalMaterials, index, 'materialCode', mat.materialCode)}`
                                            }`}
                                            value={mat.materialCode}
                                            onChange={(e) => updateMaterialCode(index, e.target.value)}
                                            onFocus={() => setSelectedIdInput({ type: 'mat', index })}
                                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleMaterialAutoFill(index, e.currentTarget.value); } }}
                                            onBlur={(e) => {
                                                const related = e.relatedTarget as HTMLElement | null;
                                                if (related?.closest('[data-codif-picker-btn="true"]')) return;
                                                setSelectedIdInput((prev) => (prev && prev.type === 'mat' && prev.index === index ? null : prev));
                                                if (activeModalRef.current) return;
                                                handleMaterialAutoFill(index, e.target.value);
                                            }}
                                            placeholder="Código"
                                        />
                                    </div>
                                    <div
                                        ref={isOpen ? activeDropdownContainerRef : undefined}
                                        onBlur={(e) => handleDropdownContainerBlur(e, 'material', index)}
                                        className="relative col-span-2 sm:col-span-4 lg:col-span-1"
                                    >
                                        <span className="lg:hidden text-[11px] font-semibold text-base-content/70 mb-1 block">Descripción</span>
                                        <input
                                            id={`input-material-desc-${index}`}
                                            type="text"
                                            className={`input input-sm input-bordered w-full ${
                                                isIncompatible
                                                    ? incompatibleInputClass
                                                    : getListHighlight(originalMaterials, index, 'description', mat.description)
                                            }`}
                                            value={mat.description}
                                            onChange={(e) => handleMaterialDescChange(index, e.target.value)}
                                            onFocus={() => {
                                                if ((mat.description || '').trim().length > 0 && !mat.materialCode) {
                                                    setActiveDropdown({ type: 'material', index });
                                                }
                                            }}
                                            onKeyDown={(e) => handleMaterialDescKeyDown(e, index)}
                                            placeholder="Buscar material..."
                                            autoComplete="off"
                                        />
                                        {isOpen && (
                                            <ul
                                                tabIndex={-1}
                                                className="menu block w-full bg-base-100 rounded-box shadow-xl border border-base-300 absolute left-0 right-0 top-full mt-1 z-50 max-h-56 overflow-y-auto overflow-x-hidden p-1"
                                            >
                                                {matches.length > 0 ? (
                                                    matches.map((item, mIdx) => (
                                                        <li key={item.id}>
                                                            <button
                                                                type="button"
                                                                onMouseDown={(e) => {
                                                                    e.preventDefault();
                                                                    selectMaterial(index, item);
                                                                }}
                                                                className={`flex justify-between items-center text-left w-full gap-2 ${mIdx === highlightedIndex ? 'active' : ''}`}
                                                            >
                                                                <span className="font-medium truncate">{item.description}</span>
                                                                <span className="flex items-center gap-1 shrink-0">
                                                                    <span className="text-xs opacity-70">${item.baseCost.toFixed(2)}/{item.unit}</span>
                                                                    <span className="badge badge-ghost badge-xs font-mono">{item.code}</span>
                                                                </span>
                                                            </button>
                                                        </li>
                                                    ))
                                                ) : (
                                                    <li className="disabled">
                                                        <span className="text-xs text-base-content/60 py-2">
                                                            No hay materiales{processMotorType ? ` para motor ${formatMotorType(processMotorType)}` : ''} que empiecen por &ldquo;{(mat.description || '').trim()}&rdquo;
                                                            {!mat.isNew && ' — ingresa un código para crearlo nuevo.'}
                                                        </span>
                                                    </li>
                                                )}
                                            </ul>
                                        )}
                                    </div>
                                    <div className="col-span-1 sm:col-span-2 lg:col-span-1">
                                        <span className="lg:hidden text-[11px] font-semibold text-base-content/70 mb-1 block">Unidad</span>
                                        <input id={`input-material-unit-${index}`} type="text" className={`input input-sm input-bordered w-full ${isIncompatible ? incompatibleInputClass : (!mat.isNew ? 'bg-base-200' : '')}`} value={mat.unit} onChange={(e) => updateMaterial(index, 'unit', e.target.value)} disabled={!mat.isNew} onKeyDown={(e) => handleEnterFocus(e, `input-material-price-${index}`)} />
                                    </div>
                                    <div className="col-span-1 sm:col-span-2 lg:col-span-1">
                                        <span className="lg:hidden text-[11px] font-semibold text-base-content/70 mb-1 block">Precio</span>
                                        <input id={`input-material-price-${index}`} type="number" className={`input input-sm input-bordered w-full ${isIncompatible ? incompatibleInputClass : (!mat.isNew ? 'bg-base-200' : '')}`} value={mat.price} onChange={(e) => updateMaterial(index, 'price', e.target.value)} disabled={!mat.isNew} onKeyDown={(e) => handleEnterFocus(e, `input-material-qty-${index}`)} />
                                    </div>
                                    <div className="col-span-1 sm:col-span-1 lg:col-span-1">
                                        <span className="lg:hidden text-[11px] font-semibold text-base-content/70 mb-1 block">Cantidad</span>
                                        <input id={`input-material-qty-${index}`} type="number" className={`input input-sm input-bordered w-full ${isIncompatible ? incompatibleInputClass : getListHighlight(originalMaterials, index, 'quantity', mat.quantity)}`} value={mat.quantity} onChange={(e) => updateMaterial(index, 'quantity', e.target.value)} onKeyDown={(e) => handleEnterFocus(e, index + 1 < materials.length ? `input-material-id-${index + 1}` : 'btn-add-material')} />
                                    </div>
                                    <div className="col-span-1 sm:col-span-1 lg:col-span-1 self-end lg:self-auto">
                                        <button type="button" className="btn btn-sm btn-outline btn-error w-full lg:btn-square" onClick={() => removeMaterial(index)} aria-label="Quitar material">
                                            <span className="lg:hidden text-xs">Quitar</span>
                                            <span className="hidden lg:inline text-lg leading-none">-</span>
                                        </button>
                                    </div>
                                </div>
                                {isIncompatible && (
                                    <p className="text-xs text-error font-medium mt-1 px-1">
                                        Este material no corresponde a obras de motor {formatMotorType(processMotorType)} (solo aplica para: {formatParaTipoMLabels(catMatch?.paraTipoM)}).
                                    </p>
                                )}
                            </div>
                        );
                    })}
                    <button id="btn-add-material" type="button" onClick={addMaterial} className="btn btn-sm btn-block btn-outline border-dashed text-base-content/60 hover:text-primary mt-2">+ Agregar Material</button>
                </div>

                {/* EQUIPOS */}
                <div className="bg-base-200/50 border border-base-300 p-3.5 sm:p-6 rounded-xl">
                    <div className="flex flex-col sm:flex-row items-center sm:justify-between gap-2 mb-4">
                        <h3 className="text-lg text-base-content font-medium flex items-center gap-2"><span>⚙️</span> Equipos</h3>
                        <button
                            type="button"
                            data-codif-picker-btn="true"
                            disabled={selectedIdInput?.type !== 'equ'}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => openCodificationPicker('equ')}
                            className={`btn btn-sm whitespace-nowrap w-48 ${selectedIdInput?.type === 'equ' ? 'btn-warning' : 'btn-disabled'}`}
                            title={
                                selectedIdInput?.type === 'equ'
                                    ? 'Seleccionar codificación existente para el campo Código seleccionado'
                                    : 'Selecciona un campo de código de equipo para habilitar'
                            }
                        >
                            Usar codificación
                        </button>
                    </div>
                    <div className="hidden lg:grid grid-cols-[120px_minmax(150px,1fr)_100px_120px_100px_40px] gap-3 px-1 mb-2 text-sm font-semibold text-base-content/70">
                        <div>Código</div><div>Descripción</div><div>Precio Inicial</div><div>Factor Deprec.</div><div>Cantidad</div><div></div>
                    </div>
                    {equipments.map((eq, index) => {
                        const isOpen = activeDropdown?.type === 'equipment' && activeDropdown.index === index;
                        const matches = isOpen ? getFilteredEquipments(eq.description || '') : [];
                        const isIdSelected = selectedIdInput?.type === 'equ' && selectedIdInput.index === index;
                        const catMatch = getEquipmentCatalogMatch(eq);
                        const isIncompatible = Boolean(
                            catMatch && !isItemCompatibleWithMotorType(catMatch.paraTipoM, processMotorType)
                        );
                        return (
                            <div key={`eq-${index}`} className="mb-3 lg:mb-2">
                                <div className={`grid grid-cols-2 sm:grid-cols-6 lg:grid-cols-[120px_minmax(150px,1fr)_100px_120px_100px_40px] gap-2.5 lg:gap-3 lg:items-center p-3 lg:p-1 rounded-lg lg:rounded ${
                                    isIncompatible
                                        ? 'bg-error/10 border border-error'
                                        : eq.isNew
                                            ? 'bg-warning/10 border border-warning/30'
                                            : 'max-lg:bg-base-100 max-lg:border max-lg:border-base-300'
                                }`}>
                                    <div className="col-span-2 sm:col-span-2 lg:col-span-1">
                                        <span className="lg:hidden text-[11px] font-semibold text-base-content/70 mb-1 block">Código</span>
                                        <input
                                            id={`input-equipment-id-${index}`}
                                            type="text"
                                            className={`input input-sm input-bordered w-full ${
                                                isIncompatible
                                                    ? incompatibleInputClass
                                                    : `${isIdSelected ? 'border-warning ring-1 ring-warning' : ''} ${getListHighlight(originalEquipments, index, 'equipmentCode', eq.equipmentCode)}`
                                            }`}
                                            value={eq.equipmentCode}
                                            onChange={(e) => updateEquipmentCode(index, e.target.value)}
                                            onFocus={() => setSelectedIdInput({ type: 'equ', index })}
                                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleEquipmentAutoFill(index, e.currentTarget.value); } }}
                                            onBlur={(e) => {
                                                const related = e.relatedTarget as HTMLElement | null;
                                                if (related?.closest('[data-codif-picker-btn="true"]')) return;
                                                setSelectedIdInput((prev) => (prev && prev.type === 'equ' && prev.index === index ? null : prev));
                                                if (activeModalRef.current) return;
                                                handleEquipmentAutoFill(index, e.target.value);
                                            }}
                                            placeholder="Código"
                                        />
                                    </div>
                                    <div
                                        ref={isOpen ? activeDropdownContainerRef : undefined}
                                        onBlur={(e) => handleDropdownContainerBlur(e, 'equipment', index)}
                                        className="relative col-span-2 sm:col-span-4 lg:col-span-1"
                                    >
                                        <span className="lg:hidden text-[11px] font-semibold text-base-content/70 mb-1 block">Descripción</span>
                                        <input
                                            id={`input-equipment-desc-${index}`}
                                            type="text"
                                            className={`input input-sm input-bordered w-full ${
                                                isIncompatible
                                                    ? incompatibleInputClass
                                                    : getListHighlight(originalEquipments, index, 'description', eq.description)
                                            }`}
                                            value={eq.description}
                                            onChange={(e) => handleEquipmentDescChange(index, e.target.value)}
                                            onFocus={() => {
                                                if ((eq.description || '').trim().length > 0 && !eq.equipmentCode) {
                                                    setActiveDropdown({ type: 'equipment', index });
                                                }
                                            }}
                                            onKeyDown={(e) => handleEquipmentDescKeyDown(e, index)}
                                            placeholder="Buscar equipo..."
                                            autoComplete="off"
                                        />
                                        {isOpen && (
                                            <ul
                                                tabIndex={-1}
                                                className="menu block w-full bg-base-100 rounded-box shadow-xl border border-base-300 absolute left-0 right-0 top-full mt-1 z-50 max-h-56 overflow-y-auto overflow-x-hidden p-1"
                                            >
                                                {matches.length > 0 ? (
                                                    matches.map((item, eIdx) => (
                                                        <li key={item.id}>
                                                            <button
                                                                type="button"
                                                                onMouseDown={(e) => {
                                                                    e.preventDefault();
                                                                    selectEquipment(index, item);
                                                                }}
                                                                className={`flex justify-between items-center text-left w-full gap-2 ${eIdx === highlightedIndex ? 'active' : ''}`}
                                                            >
                                                                <span className="font-medium truncate">{item.description}</span>
                                                                <span className="flex items-center gap-1 shrink-0">
                                                                    <span className="text-xs opacity-70">${item.baseValue.toFixed(2)}</span>
                                                                    <span className="badge badge-ghost badge-xs font-mono">{item.code}</span>
                                                                </span>
                                                            </button>
                                                        </li>
                                                    ))
                                                ) : (
                                                    <li className="disabled">
                                                        <span className="text-xs text-base-content/60 py-2">
                                                            No hay equipos{processMotorType ? ` para motor ${formatMotorType(processMotorType)}` : ''} que empiecen por &ldquo;{(eq.description || '').trim()}&rdquo;
                                                            {!eq.isNew && ' — ingresa un código para crearlo nuevo.'}
                                                        </span>
                                                    </li>
                                                )}
                                            </ul>
                                        )}
                                    </div>
                                    <div className="col-span-1 sm:col-span-2 lg:col-span-1">
                                        <span className="lg:hidden text-[11px] font-semibold text-base-content/70 mb-1 block">Precio Inicial</span>
                                        <input id={`input-equipment-price-${index}`} type="number" step="any" className={`input input-sm input-bordered w-full ${isIncompatible ? incompatibleInputClass : (!eq.isNew ? 'bg-base-200' : '')}`} value={eq.baseValue} onChange={(e) => updateEquipment(index, 'baseValue', e.target.value)} disabled={!eq.isNew} onKeyDown={(e) => handleEnterFocus(e, `input-equipment-deprec-${index}`)} />
                                    </div>
                                    <div className="col-span-1 sm:col-span-2 lg:col-span-1">
                                        <span className="lg:hidden text-[11px] font-semibold text-base-content/70 mb-1 block">Factor Deprec.</span>
                                        <input id={`input-equipment-deprec-${index}`} type="number" step="any" className={`input input-sm input-bordered w-full ${isIncompatible ? incompatibleInputClass : (!eq.isNew ? 'bg-base-200' : '')}`} value={eq.depreciation} onChange={(e) => updateEquipment(index, 'depreciation', e.target.value)} disabled={!eq.isNew} onKeyDown={(e) => handleEnterFocus(e, `input-equipment-qty-${index}`)} />
                                    </div>
                                    <div className="col-span-1 sm:col-span-1 lg:col-span-1">
                                        <span className="lg:hidden text-[11px] font-semibold text-base-content/70 mb-1 block">Cantidad</span>
                                        <input id={`input-equipment-qty-${index}`} type="number" className={`input input-sm input-bordered w-full ${isIncompatible ? incompatibleInputClass : getListHighlight(originalEquipments, index, 'quantity', eq.quantity)}`} value={eq.quantity} onChange={(e) => updateEquipment(index, 'quantity', e.target.value)} onKeyDown={(e) => handleEnterFocus(e, index + 1 < equipments.length ? `input-equipment-id-${index + 1}` : 'btn-add-equipment')} />
                                    </div>
                                    <div className="col-span-1 sm:col-span-1 lg:col-span-1 self-end lg:self-auto">
                                        <button type="button" className="btn btn-sm btn-outline btn-error w-full lg:btn-square" onClick={() => removeEquipment(index)} aria-label="Quitar equipo">
                                            <span className="lg:hidden text-xs">Quitar</span>
                                            <span className="hidden lg:inline text-lg leading-none">-</span>
                                        </button>
                                    </div>
                                </div>
                                {isIncompatible && (
                                    <p className="text-xs text-error font-medium mt-1 px-1">
                                        Este equipo no corresponde a obras de motor {formatMotorType(processMotorType)} (solo aplica para: {formatParaTipoMLabels(catMatch?.paraTipoM)}).
                                    </p>
                                )}
                            </div>
                        );
                    })}
                    <button id="btn-add-equipment" type="button" onClick={addEquipment} className="btn btn-sm btn-block btn-outline border-dashed text-base-content/60 hover:text-primary mt-2">+ Agregar Equipo</button>
                </div>

                {/* MANO DE OBRA */}
                <div className="bg-base-200/50 border border-base-300 p-3.5 sm:p-6 rounded-xl">
                    <div className="flex flex-col sm:flex-row items-center sm:justify-between gap-2 mb-4">
                        <h3 className="text-lg text-base-content font-medium flex items-center gap-2"><span>👷</span> Mano de Obra</h3>
                        <button
                            type="button"
                            data-codif-picker-btn="true"
                            disabled={selectedIdInput?.type !== 'mdo'}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => openCodificationPicker('mdo')}
                            className={`btn btn-sm whitespace-nowrap w-48 ${selectedIdInput?.type === 'mdo' ? 'btn-warning' : 'btn-disabled'}`}
                            title={
                                selectedIdInput?.type === 'mdo'
                                    ? 'Seleccionar codificación existente para el campo Código seleccionado'
                                    : 'Selecciona un campo de código de mano de obra para habilitar'
                            }
                        >
                            Usar codificación
                        </button>
                    </div>
                    <div className="hidden lg:grid grid-cols-[120px_minmax(150px,1fr)_120px_120px_40px] gap-3 px-1 mb-2 text-sm font-semibold text-base-content/70">
                        <div>Código</div><div>Descripción</div><div>Salario diario</div><div>Dotación</div><div></div>
                    </div>
                    {labors.map((lab, index) => {
                        const isOpen = activeDropdown?.type === 'labor' && activeDropdown.index === index;
                        const matches = isOpen ? getFilteredLabors(lab.description || '') : [];
                        const isIdSelected = selectedIdInput?.type === 'mdo' && selectedIdInput.index === index;
                        const catMatch = getLaborCatalogMatch(lab);
                        const isIncompatible = Boolean(
                            catMatch && !isItemCompatibleWithMotorType(catMatch.paraTipoM, processMotorType)
                        );
                        return (
                            <div key={`lab-${index}`} className="mb-3 lg:mb-2">
                                <div className={`grid grid-cols-2 sm:grid-cols-6 lg:grid-cols-[120px_minmax(150px,1fr)_120px_120px_40px] gap-2.5 lg:gap-3 lg:items-center p-3 lg:p-1 rounded-lg lg:rounded ${
                                    isIncompatible
                                        ? 'bg-error/10 border border-error'
                                        : lab.isNew
                                            ? 'bg-warning/10 border border-warning/30'
                                            : 'max-lg:bg-base-100 max-lg:border max-lg:border-base-300'
                                }`}>
                                    <div className="col-span-2 sm:col-span-2 lg:col-span-1">
                                        <span className="lg:hidden text-[11px] font-semibold text-base-content/70 mb-1 block">Código</span>
                                        <input
                                            id={`input-labor-id-${index}`}
                                            type="text"
                                            className={`input input-sm input-bordered w-full ${
                                                isIncompatible
                                                    ? incompatibleInputClass
                                                    : `${isIdSelected ? 'border-warning ring-1 ring-warning' : ''} ${getListHighlight(originalLabors, index, 'laborCode', lab.laborCode)}`
                                            }`}
                                            value={lab.laborCode}
                                            onChange={(e) => updateLaborCode(index, e.target.value)}
                                            onFocus={() => setSelectedIdInput({ type: 'mdo', index })}
                                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleLaborAutoFill(index, e.currentTarget.value); } }}
                                            onBlur={(e) => {
                                                const related = e.relatedTarget as HTMLElement | null;
                                                if (related?.closest('[data-codif-picker-btn="true"]')) return;
                                                setSelectedIdInput((prev) => (prev && prev.type === 'mdo' && prev.index === index ? null : prev));
                                                if (activeModalRef.current) return;
                                                handleLaborAutoFill(index, e.target.value);
                                            }}
                                            placeholder="Código"
                                        />
                                    </div>
                                    <div
                                        ref={isOpen ? activeDropdownContainerRef : undefined}
                                        onBlur={(e) => handleDropdownContainerBlur(e, 'labor', index)}
                                        className="relative col-span-2 sm:col-span-4 lg:col-span-1"
                                    >
                                        <span className="lg:hidden text-[11px] font-semibold text-base-content/70 mb-1 block">Descripción</span>
                                        <input
                                            id={`input-labor-desc-${index}`}
                                            type="text"
                                            className={`input input-sm input-bordered w-full ${
                                                isIncompatible
                                                    ? incompatibleInputClass
                                                    : getListHighlight(originalLabors, index, 'description', lab.description)
                                            }`}
                                            value={lab.description}
                                            onChange={(e) => handleLaborDescChange(index, e.target.value)}
                                            onFocus={() => {
                                                if ((lab.description || '').trim().length > 0 && !lab.laborCode) {
                                                    setActiveDropdown({ type: 'labor', index });
                                                }
                                            }}
                                            onKeyDown={(e) => handleLaborDescKeyDown(e, index)}
                                            placeholder="Buscar cargo..."
                                            autoComplete="off"
                                        />
                                        {isOpen && (
                                            <ul
                                                tabIndex={-1}
                                                className="menu block w-full bg-base-100 rounded-box shadow-xl border border-base-300 absolute left-0 right-0 top-full mt-1 z-50 max-h-56 overflow-y-auto overflow-x-hidden p-1"
                                            >
                                                {matches.length > 0 ? (
                                                    matches.map((item, lIdx) => (
                                                        <li key={item.id}>
                                                            <button
                                                                type="button"
                                                                onMouseDown={(e) => {
                                                                    e.preventDefault();
                                                                    selectLabor(index, item);
                                                                }}
                                                                className={`flex justify-between items-center text-left w-full gap-2 ${lIdx === highlightedIndex ? 'active' : ''}`}
                                                            >
                                                                <span className="font-medium truncate">{item.description}</span>
                                                                <span className="flex items-center gap-1 shrink-0">
                                                                    <span className="text-xs opacity-70">${item.baseDailyWage.toFixed(2)}/día</span>
                                                                    <span className="badge badge-ghost badge-xs font-mono">{item.code}</span>
                                                                </span>
                                                            </button>
                                                        </li>
                                                    ))
                                                ) : (
                                                    <li className="disabled">
                                                        <span className="text-xs text-base-content/60 py-2">
                                                            No hay cargos{processMotorType ? ` para motor ${formatMotorType(processMotorType)}` : ''} que empiecen por &ldquo;{(lab.description || '').trim()}&rdquo;
                                                            {!lab.isNew && ' — ingresa un código para crearlo nuevo.'}
                                                        </span>
                                                    </li>
                                                )}
                                            </ul>
                                        )}
                                    </div>
                                    <div className="col-span-1 sm:col-span-2 lg:col-span-1">
                                        <span className="lg:hidden text-[11px] font-semibold text-base-content/70 mb-1 block">Salario diario</span>
                                        <input id={`input-labor-wage-${index}`} type="number" className={`input input-sm input-bordered w-full ${isIncompatible ? incompatibleInputClass : (!lab.isNew ? 'bg-base-200' : '')}`} value={lab.dailyWage} onChange={(e) => updateLabor(index, 'dailyWage', e.target.value)} disabled={!lab.isNew} onKeyDown={(e) => handleEnterFocus(e, `input-labor-qty-${index}`)} />
                                    </div>
                                    <div className="col-span-1 sm:col-span-2 lg:col-span-1">
                                        <span className="lg:hidden text-[11px] font-semibold text-base-content/70 mb-1 block">Dotación</span>
                                        <input id={`input-labor-qty-${index}`} type="number" className={`input input-sm input-bordered w-full ${isIncompatible ? incompatibleInputClass : getListHighlight(originalLabors, index, 'dotation', lab.dotation)}`} value={lab.dotation} onChange={(e) => updateLabor(index, 'dotation', e.target.value)} onKeyDown={(e) => handleEnterFocus(e, index + 1 < labors.length ? `input-labor-id-${index + 1}` : 'btn-add-labor')} />
                                    </div>
                                    <div className="col-span-2 sm:col-span-2 lg:col-span-1 self-end lg:self-auto">
                                        <button type="button" className="btn btn-sm btn-outline btn-error w-full lg:btn-square" onClick={() => removeLabor(index)} aria-label="Quitar mano de obra">
                                            <span className="lg:hidden text-xs">Quitar</span>
                                            <span className="hidden lg:inline text-lg leading-none">-</span>
                                        </button>
                                    </div>
                                </div>
                                {isIncompatible && (
                                    <p className="text-xs text-error font-medium mt-1 px-1">
                                        Este cargo no corresponde a obras de motor {formatMotorType(processMotorType)} (solo aplica para: {formatParaTipoMLabels(catMatch?.paraTipoM)}).
                                    </p>
                                )}
                            </div>
                        );
                    })}
                    <button id="btn-add-labor" type="button" onClick={addLabor} className="btn btn-sm btn-block btn-outline border-dashed text-base-content/60 hover:text-primary mt-2">+ Agregar Mano de Obra</button>
                </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-center lg:justify-end items-center gap-3 mt-8 border-t border-base-300 pt-6">
                <button type="button" onClick={goBack} className="btn btn-ghost w-48" disabled={isSaving}>Cancelar</button>
                <button type="button" className="btn btn-primary w-48" onClick={handleSubmit} disabled={isSaving}>
                    {isSaving ? <span className="loading loading-spinner"></span> : (isEditing ? 'Guardar Cambios' : 'Generar Servicio')}
                </button>
            </div>

            <CodificationPickerModal
                isOpen={pickerTarget !== null}
                type={pickerTarget?.type || 'mat'}
                codifications={codifications}
                onSelect={handleSelectCodification}
                onClose={handleClosePicker}
                onRequestCreate={handleRequestCreateFromPicker}
            />

            <CreateCodificationModal
                isOpen={Boolean(createCodifModal?.isOpen)}
                initialCode={createCodifModal?.initialCode || ''}
                lockedType={createCodifModal?.lockedType}
                onClose={handleCloseCreateCodifModal}
                onCreated={handleCodificationCreated}
            />
        </div>
    );
}