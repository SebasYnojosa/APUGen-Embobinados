import { useState, useEffect } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { apuService } from '../services/apuServices';
import { formatMotorType } from '../utils/codificationUtils';
import { formatDateTime } from '../utils/dateUtils';
import { useAuth } from '../context/AuthContext';
import { useDialog } from '../context/DialogContext';
import ProcessPrintDocument from '../components/print/ProcessPrintDocument';
import { fitApuPrintPagesToSinglePage } from '../components/print/printFitUtils';
import ProcessStatusMenu from '../components/ProcessStatusMenu';
import {
    getProcessStatusMeta,
    getStatusLockConfirmOptions,
    isLockedProcessStatus,
} from '../utils/processStatusUtils';
import type { ProcessResponseDTO, ProcessStatus, ServiceResponseDTO } from '../types';

export default function ProcessDetail() {
    const { canManageProcesses } = useAuth();
    const { showAlert, showConfirm } = useDialog();
    const [searchParams] = useSearchParams();
    const processId = searchParams.get('id');
    const navigate = useNavigate();

    const [data, setData] = useState<ProcessResponseDTO | null>(null);
    const [serviceDetails, setServiceDetails] = useState<ServiceResponseDTO[]>([]);
    const [preparingPrint, setPreparingPrint] = useState<boolean>(false);
    const [updatingStatus, setUpdatingStatus] = useState<boolean>(false);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);

    const fetchProcess = async () => {
        if (!processId) return;
        try {
            setLoading(true);
            const response = await apuService.getProcessById(processId);
            setData(response);
            setServiceDetails([]);
            setError(null);
        } catch (err: any) {
            setError(err.response?.data?.message || 'Error al cargar los detalles del proceso.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchProcess();
    }, [processId]);

    const handleStatusChange = async (nextStatus: ProcessStatus) => {
        if (!data || isLockedProcessStatus(data.process.status)) return;
        if (isLockedProcessStatus(nextStatus)) {
            const confirmed = await showConfirm(
                getStatusLockConfirmOptions(nextStatus, data.process.code)
            );
            if (!confirmed) return;
        }
        try {
            setUpdatingStatus(true);
            const updated = await apuService.updateProcessStatus(data.process.id, nextStatus);
            setData((prev) =>
                prev
                    ? {
                          ...prev,
                          process: {
                              ...prev.process,
                              status: updated.status,
                              updatedAt: updated.updatedAt,
                          },
                      }
                    : prev
            );
        } catch (err: unknown) {
            const message =
                (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
                'Error al actualizar el estado de la obra.';
            await showAlert({
                title: 'Error al cambiar estado',
                message,
                variant: 'error',
            });
        } finally {
            setUpdatingStatus(false);
        }
    };

    const handleDeleteProcess = async () => {
        if (!data) return;
        const confirmed = await showConfirm({
            title: 'Eliminar obra',
            message: `¿Estás seguro de eliminar la obra ${data.process.code} y TODOS sus servicios asociados?`,
            variant: 'error',
            confirmText: 'Eliminar',
        });
        if (!confirmed) return;
        try {
            await apuService.deleteProcess(data.process.id);
            navigate('/apus');
        } catch (err: unknown) {
            const message =
                (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
                'Error al eliminar la obra.';
            await showAlert({
                title: 'Error al eliminar',
                message,
                variant: 'error',
            });
        }
    };

    const handleDeleteService = async (serviceId: string, serviceCode: string) => {
        if (data && isLockedProcessStatus(data.process.status)) return;
        const confirmed = await showConfirm({
            title: 'Eliminar servicio',
            message: `¿Estás seguro de eliminar el servicio ${serviceCode}?`,
            variant: 'error',
            confirmText: 'Eliminar',
        });
        if (!confirmed) return;
        try {
            await apuService.deleteService(serviceId);
            fetchProcess();
        } catch (err: any) {
            await showAlert({
                title: 'Error al eliminar',
                message: err.response?.data?.message || 'Error al eliminar el servicio.',
                variant: 'error',
            });
        }
    };

    const handlePrintProcess = async () => {
        if (!data || preparingPrint) return;
        try {
            const currentIds = data.services.map((s) => s.id).join(',');
            const loadedIds = serviceDetails.map((d) => d.service.id).join(',');

            if (data.services.length > 0 && currentIds !== loadedIds) {
                setPreparingPrint(true);
                const details = await Promise.all(
                    data.services.map((srv) => apuService.getServiceById(srv.id))
                );
                setServiceDetails(details);
            }

            const previousTitle = document.title;
            document.title = `OBRA_${data.process.code.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
            window.requestAnimationFrame(() => {
                window.requestAnimationFrame(() => {
                    fitApuPrintPagesToSinglePage();
                    window.print();
                    window.setTimeout(() => {
                        document.title = previousTitle;
                    }, 300);
                });
            });
        } catch (err: any) {
            await showAlert({
                title: 'Error al preparar impresión',
                message: err.response?.data?.message || 'No se pudieron cargar todos los APUs para imprimir la obra.',
                variant: 'error',
            });
        } finally {
            setPreparingPrint(false);
        }
    };

    const formatCurrency = (amount: number) =>
        `$${(amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    if (loading) {
        return (
            <div className="flex justify-center items-center h-64">
                <span className="loading loading-spinner loading-lg text-primary"></span>
            </div>
        );
    }

    if (error || !data) {
        return (
            <div className="max-w-4xl mx-auto mt-8 alert alert-error shadow-lg">
                <span>{error || 'Proceso no encontrado'}</span>
                <button className="btn btn-sm" onClick={() => navigate('/apus')}>Volver al inicio</button>
            </div>
        );
    }

    const { process, services, servicesCount, totalCalculatedPrice, totalProposedPrice } = data;
    const isLocked = isLockedProcessStatus(process.status);
    const canEditProcess = canManageProcesses && !isLocked;
    const statusLabel = getProcessStatusMeta(process.status).label;

    return (
        <>
        <div className="max-w-7xl mx-auto p-3 sm:p-4 space-y-5 sm:space-y-6 print:hidden">
            {/* ENCABEZADO DE LA OBRA */}
            <div className="flex flex-col lg:flex-row lg:justify-between lg:items-center gap-4 bg-base-100 p-4 sm:p-6 rounded-box shadow border border-base-200">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-2">
                        <div className="badge badge-primary font-bold">Obra / Proceso</div>
                        <ProcessStatusMenu
                            value={process.status}
                            readOnly={!canEditProcess}
                            locked={isLocked}
                            loading={updatingStatus}
                            size="sm"
                            onChange={handleStatusChange}
                        />
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-bold break-words">{process.code}</h1>
                    <p className="text-base-content/70 text-base sm:text-lg break-words">
                        {process.mainProcess} - <span className="font-semibold text-base-content">{process.company?.name}</span>
                    </p>
                    <p className="text-xs text-base-content/60 mt-1 flex flex-wrap gap-x-4 gap-y-1">
                        <span><strong>Creada:</strong> {formatDateTime(process.createdAt)}</span>
                        <span><strong>Última actualización:</strong> {formatDateTime(process.updatedAt)}</span>
                    </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2.5 sm:gap-3 lg:grid lg:grid-cols-2 lg:gap-2 w-full lg:w-auto shrink-0">
                    <button type="button" className="btn btn-outline btn-sm whitespace-nowrap w-48" onClick={() => navigate('/apus')}>Volver</button>
                    {canEditProcess && (
                        <button
                            type="button"
                            className="btn btn-warning btn-outline btn-sm whitespace-nowrap w-48"
                            onClick={() => navigate(`/apus/editar?id=${encodeURIComponent(process.id)}`)}
                        >
                            Editar Obra
                        </button>
                    )}
                    <button
                        type="button"
                        disabled={preparingPrint}
                        className="btn btn-secondary btn-outline btn-sm whitespace-nowrap w-48"
                        onClick={handlePrintProcess}
                    >
                        {preparingPrint ? 'Preparando PDF...' : '🖨️ Imprimir Obra / PDF'}
                    </button>
                    {canEditProcess && (
                        <Link
                            to={`/apus/servicio/nuevo?processId=${encodeURIComponent(process.id)}`}
                            className="btn btn-primary btn-sm whitespace-nowrap w-48"
                        >
                            + Agregar Servicio
                        </Link>
                    )}
                    {canManageProcesses && isLocked && (
                        <button
                            type="button"
                            className="btn btn-error btn-outline btn-sm whitespace-nowrap w-48"
                            onClick={handleDeleteProcess}
                        >
                            Eliminar Obra
                        </button>
                    )}
                </div>
            </div>

            {isLocked && (
                <div className="alert alert-warning shadow-sm text-sm">
                    <span>
                        Esta obra está en estado <strong>{statusLabel}</strong> y se encuentra bloqueada. No se puede editar, cambiar de estado ni modificar sus servicios; solo puede ser eliminada.
                    </span>
                </div>
            )}

            {/* ESPECIFICACIONES DEL EQUIPO */}
            <div className="bg-base-100 p-4 sm:p-6 rounded-box shadow border border-base-200 print:shadow-none">
                <h3 className="text-lg font-bold mb-4 border-b border-base-300 pb-2">Especificaciones del Equipo</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 text-sm">
                    <div className="min-w-0">
                        <span className="font-semibold block text-base-content/60">Potencia</span>
                        <span className="break-words">{process.power || 'N/A'}</span>
                    </div>
                    <div className="min-w-0">
                        <span className="font-semibold block text-base-content/60">Tipo de Motor</span>
                        <span className="break-words">{formatMotorType(process.tipoM)}</span>
                    </div>
                    <div className="min-w-0">
                        <span className="font-semibold block text-base-content/60">Serial</span>
                        <span className="break-words">{process.serial || 'N/A'}</span>
                    </div>
                    <div className="min-w-0">
                        <span className="font-semibold block text-base-content/60">Marca</span>
                        <span className="break-words">{process.brand || 'N/A'}</span>
                    </div>
                    <div className="min-w-0 col-span-2 sm:col-span-1">
                        <span className="font-semibold block text-base-content/60">Ubicación</span>
                        <span className="break-words">{process.location || 'N/A'}</span>
                    </div>
                </div>
            </div>

            {/* LISTADO DE SERVICIOS (APUs DE LA OBRA) */}
            <div className="bg-base-100 p-4 sm:p-6 rounded-box shadow border border-base-200 print:shadow-none print:p-0">
                <div className="flex flex-col sm:flex-row items-center sm:justify-between gap-2 mb-4 border-b border-base-300 pb-2">
                    <h3 className="text-lg font-bold">
                        Servicios de la Obra ({servicesCount})
                    </h3>
                    {canEditProcess && (
                        <Link
                            to={`/apus/servicio/nuevo?processId=${encodeURIComponent(process.id)}`}
                            className="btn btn-primary btn-sm whitespace-nowrap w-48 print:hidden"
                        >
                            + Nuevo Servicio
                        </Link>
                    )}
                </div>

                {/* VISTA EN TARJETAS (< lg, oculta al imprimir) */}
                <div className="lg:hidden print:hidden space-y-3">
                    {services.length === 0 ? (
                        <div className="text-center py-8 text-sm text-base-content/60">
                            {canEditProcess ? (
                                <>Esta obra aún no tiene servicios registrados. Haz clic en <strong>+ Agregar Servicio</strong> para crear el primero.</>
                            ) : (
                                'Esta obra aún no tiene servicios registrados.'
                            )}
                        </div>
                    ) : (
                        services.map((srv) => (
                            <article
                                key={srv.id}
                                className="p-3.5 sm:p-4 rounded-box bg-base-200/40 border border-base-300 space-y-2.5"
                            >
                                <div className="flex items-start justify-between gap-3">
                                    <span className="font-mono text-xs font-bold badge badge-ghost h-auto py-1 break-all">
                                        {srv.code}
                                    </span>
                                    <div className="text-right shrink-0">
                                        <span className="block font-bold text-primary font-mono text-base whitespace-nowrap">
                                            ${srv.proposedUnitPrice?.toLocaleString('en-US')}
                                        </span>
                                        <span className="block text-[11px] text-base-content/60 font-mono whitespace-nowrap">
                                            Calc.: {formatCurrency(srv.calculatedUnitPrice)}
                                        </span>
                                    </div>
                                </div>

                                <p className="font-medium text-sm leading-snug break-words">
                                    {srv.description}
                                </p>

                                <div className="pt-2 border-t border-base-300/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                                    <div className="text-xs text-base-content/70 tabular-nums flex flex-wrap gap-x-3 gap-y-0.5">
                                        <span><span className="font-semibold">Creado:</span> {formatDateTime(srv.createdAt)}</span>
                                        <span><span className="font-semibold">Act.:</span> {formatDateTime(srv.updatedAt)}</span>
                                    </div>
                                    <div className="flex flex-wrap items-center justify-center sm:justify-end gap-1.5">
                                        <Link
                                            to={`/apus/servicio/detalle?serviceId=${encodeURIComponent(srv.id)}`}
                                            className="btn btn-xs btn-outline btn-info whitespace-nowrap w-20"
                                        >
                                            Detalle
                                        </Link>
                                        {canEditProcess && (
                                            <>
                                                <Link
                                                    to={`/apus/servicio/editar?serviceId=${encodeURIComponent(srv.id)}`}
                                                    className="btn btn-xs btn-outline btn-warning whitespace-nowrap w-20"
                                                >
                                                    Editar
                                                </Link>
                                                <button
                                                    type="button"
                                                    className="btn btn-xs btn-outline btn-error whitespace-nowrap w-20"
                                                    onClick={() => handleDeleteService(srv.id, srv.code)}
                                                >
                                                    Eliminar
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </div>
                            </article>
                        ))
                    )}
                </div>

                {/* VISTA EN TABLA (lg+ y siempre al imprimir) */}
                <div className="hidden lg:block print:block overflow-x-auto">
                    <table className="table table-zebra table-sm w-full [&_th]:px-2.5 [&_td]:px-2.5">
                        <thead>
                        <tr className="bg-base-200">
                            <th className="whitespace-nowrap">Código Servicio</th>
                            <th>Descripción del Servicio</th>
                            <th className="text-right whitespace-nowrap">Precio Calc.</th>
                            <th className="text-right whitespace-nowrap">Precio Propuesto</th>
                            <th className="whitespace-nowrap print:hidden">Fechas</th>
                            <th className="text-center whitespace-nowrap print:hidden">Acciones</th>
                        </tr>
                        </thead>
                        <tbody>
                        {services.length === 0 ? (
                            <tr>
                                <td colSpan={6} className="text-center py-8 text-base-content/60">
                                    {canEditProcess ? (
                                        <>Esta obra aún no tiene servicios registrados. Haz clic en <strong>+ Agregar Servicio</strong> para crear el primero.</>
                                    ) : (
                                        'Esta obra aún no tiene servicios registrados.'
                                    )}
                                </td>
                            </tr>
                        ) : (
                            services.map((srv) => (
                                <tr key={srv.id}>
                                    <td className="font-mono text-xs font-bold whitespace-nowrap">{srv.code}</td>
                                    <td className="font-medium break-words">{srv.description}</td>
                                    <td className="text-right font-mono whitespace-nowrap">{formatCurrency(srv.calculatedUnitPrice)}</td>
                                    <td className="text-right font-bold text-primary font-mono whitespace-nowrap">
                                        ${srv.proposedUnitPrice?.toLocaleString('en-US')}
                                    </td>
                                    <td className="text-xs text-base-content/70 whitespace-nowrap tabular-nums leading-tight print:hidden">
                                        <div><span className="font-semibold">Creado:</span> {formatDateTime(srv.createdAt)}</div>
                                        <div><span className="font-semibold">Act.:</span> {formatDateTime(srv.updatedAt)}</div>
                                    </td>
                                    <td className="whitespace-nowrap print:hidden">
                                        <div className="flex items-center justify-center gap-1">
                                            <Link
                                                to={`/apus/servicio/detalle?serviceId=${encodeURIComponent(srv.id)}`}
                                                className="btn btn-xs btn-outline btn-info whitespace-nowrap w-[4.5rem] px-1.5"
                                            >
                                                Detalle
                                            </Link>
                                            {canEditProcess && (
                                                <>
                                                    <Link
                                                        to={`/apus/servicio/editar?serviceId=${encodeURIComponent(srv.id)}`}
                                                        className="btn btn-xs btn-outline btn-warning whitespace-nowrap w-[4.5rem] px-1.5"
                                                    >
                                                        Editar
                                                    </Link>
                                                    <button
                                                        type="button"
                                                        className="btn btn-xs btn-outline btn-error whitespace-nowrap w-[4.5rem] px-1.5"
                                                        onClick={() => handleDeleteService(srv.id, srv.code)}
                                                    >
                                                        Eliminar
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            ))
                        )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* RESUMEN FINANCIERO GENERAL DE LA OBRA */}
            <div className="stats stats-vertical md:stats-horizontal shadow w-full border border-base-200 print:shadow-none print:border-black">
                <div className="stat">
                    <div className="stat-title text-base-content/70">Total de Servicios</div>
                    <div className="stat-value text-xl sm:text-2xl font-mono">{servicesCount}</div>
                    <div className="stat-desc">Partidas / APUs en la obra</div>
                </div>
                <div className="stat">
                    <div className="stat-title text-base-content/70">Total Calculado Real</div>
                    <div className="stat-value text-xl sm:text-2xl font-mono">{formatCurrency(totalCalculatedPrice)}</div>
                    <div className="stat-desc">Suma exacta sin redondeo</div>
                </div>
                <div className="stat bg-primary text-primary-content">
                    <div className="stat-title text-primary-content/80 font-bold">Total Propuesto de la Obra</div>
                    <div className="stat-value text-2xl sm:text-3xl">${totalProposedPrice.toLocaleString('en-US')}</div>
                    <div className="stat-desc text-primary-content/80">Suma de precios propuestos</div>
                </div>
            </div>
        </div>

        {/* PLANTILLA DE IMPRESIÓN TIPO EXCEL (RESUMEN GENERAL + CADA APU DE PARTIDA) */}
        <div className="hidden print:block">
            <ProcessPrintDocument
                data={data}
                serviceDetails={serviceDetails}
                includeServiceSheets
            />
        </div>
        </>
    );
}
