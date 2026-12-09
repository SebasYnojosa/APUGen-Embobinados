import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { catalogService } from '../services/catalogServices';
import { apuService } from '../services/apuServices';
import { MOTOR_TYPE_OPTIONS } from '../utils/codificationUtils';
import {
    DEFAULT_PROCESS_STATUS,
    getProcessStatusMeta,
    getStatusLockConfirmOptions,
    isLockedProcessStatus,
    normalizeProcessStatus,
} from '../utils/processStatusUtils';
import ProcessStatusMenu from '../components/ProcessStatusMenu';
import QuickBrandButton from '../components/QuickBrandButton';
import QuickPowerButton from '../components/QuickPowerButton';
import { useDialog } from '../context/DialogContext';
import type { Brand, Company, MotorType, Power, ProcessStatus } from '../types';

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

export default function ProcessForm() {
    const navigate = useNavigate();
    const { showAlert, showConfirm } = useDialog();
    const [searchParams] = useSearchParams();

    const editProcessId = searchParams.get('id');
    const isEditing = Boolean(editProcessId);

    const [catalogCompanies, setCatalogCompanies] = useState<Company[]>([]);
    const [catalogBrands, setCatalogBrands] = useState<Brand[]>([]);
    const [catalogPowers, setCatalogPowers] = useState<Power[]>([]);
    const [isSaving, setIsSaving] = useState(false);

    const [showCompanyDropdown, setShowCompanyDropdown] = useState(false);
    const [highlightedIndex, setHighlightedIndex] = useState(-1);
    const companyDropdownRef = useRef<HTMLDivElement>(null);

    const [showBrandDropdown, setShowBrandDropdown] = useState(false);
    const [brandHighlightedIndex, setBrandHighlightedIndex] = useState(-1);
    const brandDropdownRef = useRef<HTMLDivElement>(null);

    const [showPowerDropdown, setShowPowerDropdown] = useState(false);
    const [powerHighlightedIndex, setPowerHighlightedIndex] = useState(-1);
    const powerDropdownRef = useRef<HTMLDivElement>(null);

    const [activeQuickCreate, setActiveQuickCreate] = useState<'power' | 'brand' | null>(null);

    const [header, setHeader] = useState({
        code: '',
        companyId: '',
        companyCode: '',
        companyName: '',
        companyRif: '',
        isNewCompany: false,
        mainProcess: '',
        power: '',
        tipoM: '' as MotorType | '',
        serial: '',
        brand: '',
        location: '',
        status: DEFAULT_PROCESS_STATUS as ProcessStatus,
    });

    const [originalHeader, setOriginalHeader] = useState<typeof header | null>(null);

    useEffect(() => {
        const fetchCatalogs = async () => {
            try {
                const [comps, brands, powers] = await Promise.all([
                    catalogService.getCompanies(),
                    catalogService.getBrands(),
                    catalogService.getPowers(),
                ]);
                setCatalogCompanies(comps);
                setCatalogBrands(brands);
                setCatalogPowers(powers);
            } catch (error) {
                console.error('Error cargando catálogos:', error);
            }
        };
        fetchCatalogs();
    }, []);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            const target = event.target as Node;
            if (companyDropdownRef.current && !companyDropdownRef.current.contains(target)) {
                setShowCompanyDropdown(false);
                setHighlightedIndex(-1);
            }
            if (brandDropdownRef.current && !brandDropdownRef.current.contains(target)) {
                setShowBrandDropdown(false);
                setBrandHighlightedIndex(-1);
            }
            if (powerDropdownRef.current && !powerDropdownRef.current.contains(target)) {
                setShowPowerDropdown(false);
                setPowerHighlightedIndex(-1);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    useEffect(() => {
        if (!editProcessId) return;

        const loadProcessToEdit = async () => {
            try {
                const data = await apuService.getProcessById(editProcessId);
                const p = data.process;

                if (isLockedProcessStatus(p.status)) {
                    const statusLabel = getProcessStatusMeta(p.status).label;
                    await showAlert({
                        title: 'Obra bloqueada',
                        message: `La obra ${p.code} está en estado "${statusLabel}" y no puede ser editada. Solo puede eliminarse.`,
                        variant: 'warning',
                    });
                    navigate(`/apus/detalle?id=${encodeURIComponent(p.id)}`, { replace: true });
                    return;
                }

                const loaded = {
                    code: p.code,
                    companyId: p.company?.id || '',
                    companyCode: p.company?.code || '',
                    companyName: p.company?.name || '',
                    companyRif: p.company?.rif || '',
                    isNewCompany: false,
                    mainProcess: p.mainProcess,
                    power: p.power || '',
                    tipoM: (p.tipoM || '') as MotorType | '',
                    serial: p.serial || '',
                    brand: p.brand || '',
                    location: p.location || '',
                    status: normalizeProcessStatus(p.status),
                };

                setHeader(loaded);
                setOriginalHeader(loaded);
            } catch (err: unknown) {
                await showAlert({
                    title: 'Error al cargar proceso',
                    message: extractApiErrorMessage(err, 'Error al cargar el proceso para edición.'),
                    variant: 'error',
                });
                navigate('/apus');
            }
        };
        loadProcessToEdit();
    }, [editProcessId, navigate, showAlert]);

    const normalizedNameQuery = normalizeText(header.companyName);
    const filteredCompanies = normalizedNameQuery
        ? catalogCompanies.filter((c) => normalizeText(c.name).startsWith(normalizedNameQuery))
        : [];

    const normalizedBrandQuery = normalizeText(header.brand);
    const filteredBrands = normalizedBrandQuery
        ? catalogBrands
            .filter((b) => normalizeText(b.name).includes(normalizedBrandQuery))
            .sort((a, b) => {
                const aStarts = normalizeText(a.name).startsWith(normalizedBrandQuery) ? 0 : 1;
                const bStarts = normalizeText(b.name).startsWith(normalizedBrandQuery) ? 0 : 1;
                if (aStarts !== bStarts) return aStarts - bStarts;
                return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
            })
        : catalogBrands;

    const hasExactBrandMatch =
        normalizedBrandQuery.length > 0 &&
        catalogBrands.some((b) => normalizeText(b.name) === normalizedBrandQuery);
    const isNewBrandTyped = normalizedBrandQuery.length > 0 && !hasExactBrandMatch;

    const normalizedPowerQuery = normalizeText(header.power);
    const filteredPowers = normalizedPowerQuery
        ? catalogPowers
            .filter((p) => normalizeText(p.name).includes(normalizedPowerQuery))
            .sort((a, b) => {
                const aStarts = normalizeText(a.name).startsWith(normalizedPowerQuery) ? 0 : 1;
                const bStarts = normalizeText(b.name).startsWith(normalizedPowerQuery) ? 0 : 1;
                if (aStarts !== bStarts) return aStarts - bStarts;
                return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
            })
        : catalogPowers;

    const hasExactPowerMatch =
        normalizedPowerQuery.length > 0 &&
        catalogPowers.some((p) => normalizeText(p.name) === normalizedPowerQuery);
    const isNewPowerTyped = normalizedPowerQuery.length > 0 && !hasExactPowerMatch;

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        setHeader(prev => ({ ...prev, [name]: value }));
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

    const selectCompany = (comp: Company) => {
        setHeader(prev => ({
            ...prev,
            companyId: comp.id,
            companyCode: comp.code,
            companyName: comp.name,
            companyRif: comp.rif || '',
            isNewCompany: false,
        }));
        setShowCompanyDropdown(false);
        setHighlightedIndex(-1);
        focusElement('input-power');
    };

    const handleCompanyCodeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const value = e.target.value;
        setHeader(prev => ({
            ...prev,
            companyCode: value,
            companyId: '',
        }));
    };

    const handleCompanyNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const value = e.target.value;
        setHeader(prev => {
            if (prev.isNewCompany) {
                return { ...prev, companyName: value };
            }
            return { ...prev, companyName: value, companyId: '', companyCode: '', companyRif: '', isNewCompany: false };
        });

        const hasQuery = value.trim().length > 0;
        setShowCompanyDropdown(hasQuery);
        setHighlightedIndex(-1);
    };

    const handleCompanyNameKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Escape' && showCompanyDropdown) {
            setShowCompanyDropdown(false);
            setHighlightedIndex(-1);
            return;
        }

        if (showCompanyDropdown && filteredCompanies.length > 0) {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setHighlightedIndex(prev => (prev + 1) % filteredCompanies.length);
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                setHighlightedIndex(prev => (prev <= 0 ? filteredCompanies.length - 1 : prev - 1));
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                if (highlightedIndex >= 0 && highlightedIndex < filteredCompanies.length) {
                    selectCompany(filteredCompanies[highlightedIndex]);
                } else if (!header.isNewCompany && filteredCompanies.length === 1) {
                    selectCompany(filteredCompanies[0]);
                } else {
                    setShowCompanyDropdown(false);
                    setHighlightedIndex(-1);
                    focusElement(header.isNewCompany ? 'input-companyRif' : 'input-power');
                }
                return;
            }
        }

        if (e.key === 'Enter' && showCompanyDropdown) {
            setShowCompanyDropdown(false);
            setHighlightedIndex(-1);
        }

        handleEnterFocus(e, header.isNewCompany ? 'input-companyRif' : 'input-power');
    };

    const handleCompanyAutoFill = (codeToSearch: string) => {
        const trimmed = codeToSearch.trim();
        if (!trimmed) return;
        const found = catalogCompanies.find(c => c.code.toLowerCase() === trimmed.toLowerCase());
        if (found) {
            setHeader(prev => ({
                ...prev,
                companyId: found.id,
                companyCode: found.code,
                companyName: found.name,
                companyRif: found.rif || '',
                isNewCompany: false,
            }));
            setShowCompanyDropdown(false);
            setHighlightedIndex(-1);
            focusElement('input-power');
        } else {
            setHeader(prev => {
                const nameBelongsToExisting = catalogCompanies.some(
                    c => normalizeText(c.name) === normalizeText(prev.companyName)
                );
                return {
                    ...prev,
                    companyId: '',
                    companyName: nameBelongsToExisting ? '' : prev.companyName,
                    companyRif: nameBelongsToExisting ? '' : prev.companyRif,
                    isNewCompany: true,
                };
            });
            focusElement('input-companyName');
        }
    };

    const selectBrand = (brand: Brand) => {
        setHeader(prev => ({ ...prev, brand: brand.name }));
        setShowBrandDropdown(false);
        setBrandHighlightedIndex(-1);
        focusElement('input-serial');
    };

    const handleBrandChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setHeader(prev => ({ ...prev, brand: e.target.value }));
        setShowBrandDropdown(true);
        setBrandHighlightedIndex(-1);
    };

    const handleBrandKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (!showBrandDropdown) {
                setShowBrandDropdown(true);
            }
            if (filteredBrands.length > 0) {
                setBrandHighlightedIndex(prev => (prev + 1) % filteredBrands.length);
            }
            return;
        }
        if (e.key === 'ArrowUp' && showBrandDropdown && filteredBrands.length > 0) {
            e.preventDefault();
            setBrandHighlightedIndex(prev => (prev <= 0 ? filteredBrands.length - 1 : prev - 1));
            return;
        }
        if (e.key === 'Enter') {
            e.preventDefault();
            if (
                showBrandDropdown &&
                brandHighlightedIndex >= 0 &&
                brandHighlightedIndex < filteredBrands.length
            ) {
                selectBrand(filteredBrands[brandHighlightedIndex]);
            } else {
                setShowBrandDropdown(false);
                setBrandHighlightedIndex(-1);
                focusElement('input-serial');
            }
            return;
        }
        if (e.key === 'Escape') {
            setShowBrandDropdown(false);
            setBrandHighlightedIndex(-1);
        }
    };

    const handleBrandCreated = (created: Brand) => {
        setCatalogBrands((prev) =>
            [...prev, created].sort((a, b) =>
                a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
            )
        );
    };

    const selectPower = (power: Power) => {
        setHeader(prev => ({ ...prev, power: power.name }));
        setShowPowerDropdown(false);
        setPowerHighlightedIndex(-1);
        focusElement('input-tipoM');
    };

    const handlePowerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setHeader(prev => ({ ...prev, power: e.target.value }));
        setShowPowerDropdown(true);
        setPowerHighlightedIndex(-1);
    };

    const handlePowerKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (!showPowerDropdown) {
                setShowPowerDropdown(true);
            }
            if (filteredPowers.length > 0) {
                setPowerHighlightedIndex(prev => (prev + 1) % filteredPowers.length);
            }
            return;
        }
        if (e.key === 'ArrowUp' && showPowerDropdown && filteredPowers.length > 0) {
            e.preventDefault();
            setPowerHighlightedIndex(prev => (prev <= 0 ? filteredPowers.length - 1 : prev - 1));
            return;
        }
        if (e.key === 'Enter') {
            e.preventDefault();
            if (
                showPowerDropdown &&
                powerHighlightedIndex >= 0 &&
                powerHighlightedIndex < filteredPowers.length
            ) {
                selectPower(filteredPowers[powerHighlightedIndex]);
            } else {
                setShowPowerDropdown(false);
                setPowerHighlightedIndex(-1);
                focusElement('input-tipoM');
            }
            return;
        }
        if (e.key === 'Escape') {
            setShowPowerDropdown(false);
            setPowerHighlightedIndex(-1);
        }
    };

    const handlePowerCreated = (created: Power) => {
        setCatalogPowers((prev) =>
            [...prev, created].sort((a, b) =>
                a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
            )
        );
    };

    const getHeaderHighlight = (field: keyof typeof header) => {
        if (!isEditing || !originalHeader) return '';
        return String(header[field]) !== String(originalHeader[field])
            ? 'bg-warning/20 border-warning'
            : '';
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!header.code.trim()) {
            await showAlert({
                title: 'Dato requerido',
                message: 'Ingresa el código de la solicitud.',
                variant: 'warning',
            });
            focusElement('input-code');
            return;
        }
        if (!header.companyCode.trim()) {
            await showAlert({
                title: 'Empresa requerida',
                message: 'Selecciona una empresa del listado o ingresa un código de empresa para crear una nueva.',
                variant: 'warning',
            });
            focusElement('input-companyCode');
            return;
        }
        const trimmedCompanyCode = header.companyCode.trim();
        const existingCompany = catalogCompanies.find(
            (c) => c.code.toLowerCase() === trimmedCompanyCode.toLowerCase()
        );
        const willCreateCompany = !existingCompany && (!header.companyId.trim() || header.isNewCompany);

        if (willCreateCompany && !header.companyRif.trim()) {
            await showAlert({
                title: 'RIF requerido',
                message: 'Ingresa el RIF de la nueva empresa antes de guardar.',
                variant: 'warning',
            });
            focusElement('input-companyRif');
            return;
        }

        if (isEditing && isLockedProcessStatus(header.status)) {
            const confirmed = await showConfirm(
                getStatusLockConfirmOptions(header.status, header.code.trim())
            );
            if (!confirmed) return;
        }
        try {
            setIsSaving(true);

            let resolvedCompanyId = header.companyId.trim();

            if (existingCompany) {
                resolvedCompanyId = existingCompany.id;
            } else if (willCreateCompany) {
                const createdCompany = await catalogService.createCompany({
                    code: trimmedCompanyCode,
                    name: header.companyName.trim(),
                    rif: header.companyRif.trim().toUpperCase(),
                });
                resolvedCompanyId = createdCompany.id;
                setCatalogCompanies((prev) => [...prev, createdCompany]);
            }

            const processDTO = {
                code: header.code.trim(),
                companyId: resolvedCompanyId,
                mainProcess: header.mainProcess.trim(),
                power: header.power.trim(),
                tipoM: header.tipoM,
                serial: header.serial,
                brand: header.brand.trim(),
                location: header.location,
                status: isEditing ? header.status : DEFAULT_PROCESS_STATUS,
            };

            if (isEditing && editProcessId) {
                const updated = await apuService.updateProcess(editProcessId, processDTO);
                await showAlert({
                    title: 'Proceso actualizado',
                    message: `Proceso ${updated.code} actualizado correctamente.`,
                    variant: 'success',
                });
                navigate(`/apus/detalle?id=${encodeURIComponent(updated.id)}`);
            } else {
                const created = await apuService.createProcess(processDTO);
                await showAlert({
                    title: 'Proceso creado',
                    message: `Proceso ${created.code} creado. Ahora puedes agregar sus servicios.`,
                    variant: 'success',
                });
                navigate(`/apus/detalle?id=${encodeURIComponent(created.id)}`);
            }
        } catch (error: unknown) {
            await showAlert({
                title: `Error al ${isEditing ? 'actualizar' : 'crear'} proceso`,
                message: extractApiErrorMessage(error, 'Revisa los campos'),
                variant: 'error',
            });
        } finally {
            setIsSaving(false);
        }
    };

    const handleGoBack = () => {
        if (window.history.state?.idx > 0) {
            navigate(-1);
        } else if (isEditing && editProcessId) {
            navigate(`/apus/detalle?id=${encodeURIComponent(editProcessId)}`);
        } else {
            navigate('/apus');
        }
    };

    return (
        <div className="p-4 sm:p-6 bg-base-100 rounded-box shadow max-w-4xl mx-auto border border-base-200">
            <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 mb-3 lg:mb-6">
                <div className="min-w-0">
                    <h1 className="text-xl sm:text-2xl font-bold mb-1">
                        {isEditing ? 'Editar Proceso (Obra)' : 'Crear Nuevo Proceso (Obra)'}
                    </h1>
                    <p className="text-sm text-base-content/70">
                        Define la información general de la obra y especificaciones del equipo. Los servicios (APUs) se agregan dentro de la obra.
                    </p>
                </div>

                {/* BOTONES ESQUINA: VOLVER Y CREACIÓN RÁPIDA DE POTENCIA Y MARCA */}
                <div className="flex flex-wrap justify-center items-start gap-3 sm:gap-4 lg:flex-col lg:items-end lg:justify-start lg:gap-2 w-full lg:w-auto">
                    <button
                        type="button"
                        onClick={handleGoBack}
                        className="btn btn-outline btn-sm whitespace-nowrap w-48"
                    >
                        Volver
                    </button>
                    <QuickPowerButton
                        buttonClassName="w-48"
                        existingPowers={catalogPowers}
                        onPowerCreated={handlePowerCreated}
                        isOpen={activeQuickCreate === 'power'}
                        onOpenChange={(open) =>
                            setActiveQuickCreate((prev) =>
                                open ? 'power' : prev === 'power' ? null : prev
                            )
                        }
                    />
                    <QuickBrandButton
                        buttonClassName="w-48"
                        existingBrands={catalogBrands}
                        onBrandCreated={handleBrandCreated}
                        isOpen={activeQuickCreate === 'brand'}
                        onOpenChange={(open) =>
                            setActiveQuickCreate((prev) =>
                                open ? 'brand' : prev === 'brand' ? null : prev
                            )
                        }
                    />
                </div>
            </div>

            <form onSubmit={handleSubmit}>
                {/* CABECERA */}
                <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-4 mb-6 border-b border-base-300 pb-6">
                    <div className="form-control sm:col-span-1">
                        <label className="label"><span className="label-text font-bold">Solicitud (Código)*</span></label>
                        <input
                            id="input-code"
                            type="text"
                            name="code"
                            value={header.code}
                            onChange={handleInputChange}
                            onKeyDown={(e) => handleEnterFocus(e, 'input-mainProcess')}
                            className={`input input-bordered w-full ${getHeaderHighlight('code')}`}
                            placeholder="Ej: SR-2026-001"
                            required
                            autoFocus={!isEditing}
                        />
                    </div>
                    <div className={`form-control sm:col-span-2 ${isEditing ? 'lg:col-span-2' : 'lg:col-span-3'}`}>
                        <label className="label"><span className="label-text font-bold">Proceso Principal*</span></label>
                        <input
                            id="input-mainProcess"
                            type="text"
                            name="mainProcess"
                            value={header.mainProcess}
                            onChange={handleInputChange}
                            onKeyDown={(e) => handleEnterFocus(e, 'input-companyCode')}
                            className={`input input-bordered w-full ${getHeaderHighlight('mainProcess')}`}
                            placeholder="Ej: Rebobinado y Mantenimiento General Motor 50HP"
                            required
                        />
                    </div>
                    {isEditing && (
                        <div className="form-control sm:col-span-3 lg:col-span-1">
                            <label className="label" htmlFor="input-status">
                                <span className="label-text font-bold">Estado*</span>
                            </label>
                            <ProcessStatusMenu
                                id="input-status"
                                value={header.status}
                                onChange={(nextStatus) =>
                                    setHeader((prev) => ({ ...prev, status: nextStatus }))
                                }
                                size="md"
                                fullWidth
                                highlightClass={getHeaderHighlight('status')}
                            />
                        </div>
                    )}

                    <div className="form-control sm:col-span-1">
                        <label className="label"><span className="label-text font-bold">Empresa (Código)*</span></label>
                        <input
                            id="input-companyCode"
                            type="text"
                            name="companyCode"
                            value={header.companyCode}
                            onChange={handleCompanyCodeChange}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleCompanyAutoFill(e.currentTarget.value);
                                }
                            }}
                            onBlur={(e) => handleCompanyAutoFill(e.target.value)}
                            className={`input input-bordered w-full ${getHeaderHighlight('companyCode')}`}
                            placeholder="Ej: EMP-001"
                            required
                        />
                    </div>
                    <div
                        className="form-control sm:col-span-2 lg:col-span-2 relative"
                        ref={companyDropdownRef}
                        onBlur={(e) => {
                            const nextFocused = e.relatedTarget as Node | null;
                            if (nextFocused && e.currentTarget.contains(nextFocused)) return;
                            setShowCompanyDropdown(false);
                            setHighlightedIndex(-1);
                        }}
                    >
                        <label className="label">
                            <span className="label-text font-bold">
                                Nombre de la Empresa {header.isNewCompany && <span className="text-error ml-2">(Creando Nueva)</span>}
                            </span>
                        </label>
                        <input
                            id="input-companyName"
                            type="text"
                            name="companyName"
                            value={header.companyName}
                            onChange={handleCompanyNameChange}
                            onFocus={() => {
                                if (header.companyName.trim().length > 0 && !header.companyCode) {
                                    setShowCompanyDropdown(true);
                                }
                            }}
                            onKeyDown={handleCompanyNameKeyDown}
                            className={`input input-bordered w-full ${getHeaderHighlight('companyName')}`}
                            placeholder="Buscar empresa por nombre..."
                            autoComplete="off"
                            required
                        />

                        {showCompanyDropdown && (
                            <ul
                                tabIndex={-1}
                                className="menu block w-full bg-base-100 rounded-box shadow-xl border border-base-300 absolute left-0 right-0 top-full mt-1 z-50 max-h-56 overflow-y-auto overflow-x-hidden p-1"
                            >
                                {filteredCompanies.length > 0 ? (
                                    filteredCompanies.map((comp, idx) => (
                                        <li key={comp.id}>
                                            <button
                                                type="button"
                                                onMouseDown={(e) => {
                                                    e.preventDefault();
                                                    selectCompany(comp);
                                                }}
                                                className={`flex justify-between items-center gap-2 text-left w-full ${
                                                    idx === highlightedIndex ? 'active' : ''
                                                }`}
                                            >
                                                <span className="font-medium truncate">{comp.name}</span>
                                                <span className="flex items-center gap-1.5 shrink-0">
                                                    {comp.rif && <span className="text-xs font-mono text-base-content/60">{comp.rif}</span>}
                                                    <span className="badge badge-ghost badge-sm font-mono">{comp.code}</span>
                                                </span>
                                            </button>
                                        </li>
                                    ))
                                ) : (
                                    <li className="disabled">
                                        <span className="text-xs text-base-content/60 py-2">
                                            No hay empresas que empiecen por &ldquo;{header.companyName.trim()}&rdquo;
                                            {!header.isNewCompany && ' — ingresa un código para crearla nueva.'}
                                        </span>
                                    </li>
                                )}
                            </ul>
                        )}
                    </div>
                    <div className="form-control sm:col-span-3 lg:col-span-1">
                        <label className="label">
                            <span className="label-text font-bold">
                                RIF{header.isNewCompany ? '*' : ''}
                            </span>
                        </label>
                        <input
                            id="input-companyRif"
                            type="text"
                            name="companyRif"
                            value={header.companyRif}
                            onChange={handleInputChange}
                            onKeyDown={(e) => handleEnterFocus(e, 'input-power')}
                            readOnly={!header.isNewCompany}
                            required={header.isNewCompany}
                            maxLength={30}
                            className={`input input-bordered w-full uppercase ${!header.isNewCompany ? 'bg-base-200/70 text-base-content/75' : ''} ${getHeaderHighlight('companyRif')}`}
                            placeholder="Ej: J-30022544-5"
                        />
                    </div>
                </div>

                {/* ESPECIFICACIONES DEL EQUIPO */}
                <h2 className="text-lg font-semibold mb-3">Especificaciones del Equipo</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
                    <div
                        className="form-control relative"
                        ref={powerDropdownRef}
                        onBlur={(e) => {
                            const nextFocused = e.relatedTarget as Node | null;
                            if (nextFocused && e.currentTarget.contains(nextFocused)) return;
                            setShowPowerDropdown(false);
                            setPowerHighlightedIndex(-1);
                        }}
                    >
                        <label className="label">
                            <span className="label-text">
                                Potencia
                                {isNewPowerTyped && (
                                    <span className="text-info text-xs font-semibold ml-1.5">(Nueva)</span>
                                )}
                            </span>
                        </label>
                        <input
                            id="input-power"
                            type="text"
                            name="power"
                            value={header.power}
                            onChange={handlePowerChange}
                            onFocus={() => setShowPowerDropdown(true)}
                            onKeyDown={handlePowerKeyDown}
                            placeholder="Buscar o escribir potencia..."
                            autoComplete="off"
                            maxLength={50}
                            className={`input input-bordered input-sm w-full ${getHeaderHighlight('power')}`}
                        />

                        {showPowerDropdown && (
                            <ul
                                tabIndex={-1}
                                className="menu block w-full bg-base-100 rounded-box shadow-xl border border-base-300 absolute left-0 right-0 top-full mt-1 z-50 max-h-52 overflow-y-auto overflow-x-hidden p-1"
                            >
                                {filteredPowers.length > 0 ? (
                                    filteredPowers.map((power, idx) => (
                                        <li key={power.id}>
                                            <button
                                                type="button"
                                                onMouseDown={(e) => {
                                                    e.preventDefault();
                                                    selectPower(power);
                                                }}
                                                className={`text-left w-full text-sm ${
                                                    idx === powerHighlightedIndex ? 'active' : ''
                                                }`}
                                            >
                                                {power.name}
                                            </button>
                                        </li>
                                    ))
                                ) : (
                                    <li className="disabled">
                                        <span className="text-xs text-base-content/60 py-2">
                                            {normalizedPowerQuery
                                                ? `Sin coincidencias para "${header.power.trim()}"`
                                                : 'No hay potencias registradas aún.'}
                                        </span>
                                    </li>
                                )}
                                {isNewPowerTyped && (
                                    <li className="disabled border-t border-base-200 mt-1 pt-1">
                                        <span className="text-xs text-info py-1">
                                            Se creará &ldquo;{header.power.trim()}&rdquo; al guardar la obra
                                        </span>
                                    </li>
                                )}
                            </ul>
                        )}
                    </div>
                    <div className="form-control">
                        <label className="label"><span className="label-text">Tipo de Motor</span></label>
                        <select
                            id="input-tipoM"
                            name="tipoM"
                            value={header.tipoM}
                            onChange={handleInputChange}
                            className={`select select-bordered select-sm w-full ${getHeaderHighlight('tipoM')}`}
                        >
                            <option value="">Seleccionar...</option>
                            {MOTOR_TYPE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div
                        className="form-control relative"
                        ref={brandDropdownRef}
                        onBlur={(e) => {
                            const nextFocused = e.relatedTarget as Node | null;
                            if (nextFocused && e.currentTarget.contains(nextFocused)) return;
                            setShowBrandDropdown(false);
                            setBrandHighlightedIndex(-1);
                        }}
                    >
                        <label className="label">
                            <span className="label-text">
                                Marca
                                {isNewBrandTyped && (
                                    <span className="text-info text-xs font-semibold ml-1.5">(Nueva)</span>
                                )}
                            </span>
                        </label>
                        <input
                            id="input-brand"
                            type="text"
                            name="brand"
                            value={header.brand}
                            onChange={handleBrandChange}
                            onFocus={() => setShowBrandDropdown(true)}
                            onKeyDown={handleBrandKeyDown}
                            placeholder="Buscar o escribir marca..."
                            autoComplete="off"
                            maxLength={100}
                            className={`input input-bordered input-sm w-full ${getHeaderHighlight('brand')}`}
                        />

                        {showBrandDropdown && (
                            <ul
                                tabIndex={-1}
                                className="menu block w-full bg-base-100 rounded-box shadow-xl border border-base-300 absolute left-0 right-0 top-full mt-1 z-50 max-h-52 overflow-y-auto overflow-x-hidden p-1"
                            >
                                {filteredBrands.length > 0 ? (
                                    filteredBrands.map((brand, idx) => (
                                        <li key={brand.id}>
                                            <button
                                                type="button"
                                                onMouseDown={(e) => {
                                                    e.preventDefault();
                                                    selectBrand(brand);
                                                }}
                                                className={`text-left w-full text-sm ${
                                                    idx === brandHighlightedIndex ? 'active' : ''
                                                }`}
                                            >
                                                {brand.name}
                                            </button>
                                        </li>
                                    ))
                                ) : (
                                    <li className="disabled">
                                        <span className="text-xs text-base-content/60 py-2">
                                            {normalizedBrandQuery
                                                ? `Sin coincidencias para "${header.brand.trim()}"`
                                                : 'No hay marcas registradas aún.'}
                                        </span>
                                    </li>
                                )}
                                {isNewBrandTyped && (
                                    <li className="disabled border-t border-base-200 mt-1 pt-1">
                                        <span className="text-xs text-info py-1">
                                            Se creará &ldquo;{header.brand.trim()}&rdquo; al guardar la obra
                                        </span>
                                    </li>
                                )}
                            </ul>
                        )}
                    </div>
                    <div className="form-control">
                        <label className="label"><span className="label-text">Serial</span></label>
                        <input
                            id="input-serial"
                            type="text"
                            name="serial"
                            value={header.serial}
                            onChange={handleInputChange}
                            onKeyDown={(e) => handleEnterFocus(e, 'input-location')}
                            className={`input input-bordered input-sm w-full ${getHeaderHighlight('serial')}`}
                        />
                    </div>
                    <div className="form-control sm:col-span-2 lg:col-span-1">
                        <label className="label"><span className="label-text">Ubicación</span></label>
                        <input
                            id="input-location"
                            type="text"
                            name="location"
                            value={header.location}
                            onChange={handleInputChange}
                            className={`input input-bordered input-sm w-full ${getHeaderHighlight('location')}`}
                        />
                    </div>
                </div>

                <div className="flex flex-col-reverse sm:flex-row justify-center lg:justify-end items-center gap-3 border-t border-base-300 pt-6">
                    <button
                        type="button"
                        onClick={handleGoBack}
                        className="btn btn-ghost w-48"
                        disabled={isSaving}
                    >
                        Cancelar
                    </button>
                    <button type="submit" className="btn btn-primary w-48" disabled={isSaving}>
                        {isSaving ? <span className="loading loading-spinner"></span> : (isEditing ? 'Guardar Cambios' : 'Crear Proceso')}
                    </button>
                </div>
            </form>
        </div>
    );
}
