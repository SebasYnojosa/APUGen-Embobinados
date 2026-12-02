import { useEffect } from 'react';
import type { ProcessResponseDTO, ServiceResponseDTO } from '../../types';
import { formatMotorType } from '../../utils/codificationUtils';
import { formatDateTime } from '../../utils/dateUtils';
import ApuPrintSheet from './ApuPrintSheet';
import {
    COMPANY_LOGO_SRC,
    COMPANY_NAME,
    COMPANY_RIF,
    calculateWorkDays,
    calculateWorkHours,
    formatPrintDecimal,
    formatPrintMoney,
    formatPrintSignedMoney,
    preloadPrintLogo,
} from './printFormatters';

interface ProcessPrintDocumentProps {
    data: ProcessResponseDTO;
    serviceDetails?: ServiceResponseDTO[];
    includeServiceSheets?: boolean;
}

export default function ProcessPrintDocument({
    data,
    serviceDetails = [],
    includeServiceSheets = true,
}: ProcessPrintDocumentProps) {
    useEffect(() => {
        preloadPrintLogo();
    }, []);

    const { process, services, servicesCount, totalCalculatedPrice, totalProposedPrice } = data;

    const totalHours = services.reduce((acc, srv) => acc + calculateWorkHours(srv.performance), 0);
    const totalDays = services.reduce((acc, srv) => acc + calculateWorkDays(srv.performance), 0);
    const totalDiff = totalProposedPrice - totalCalculatedPrice;
    const emittedAt = formatDateTime(process.updatedAt || process.createdAt);

    return (
        <div className="apu-print-root">
            {/* PÁGINA 1: RESUMEN GENERAL DE LA OBRA */}
            <section className="apu-print-page">
                <header className="apu-print-letterhead">
                    <img
                        src={COMPANY_LOGO_SRC}
                        alt={COMPANY_NAME}
                        className="apu-print-logo"
                        loading="eager"
                        decoding="sync"
                    />
                    <div className="apu-print-doc-meta">
                        <span className="apu-print-doc-badge">
                            Resumen General de Obra
                        </span>
                        <span className="apu-print-doc-sub">
                            Proceso: {process.code}  ·  {servicesCount} {servicesCount === 1 ? 'Partida' : 'Partidas'}
                        </span>
                        <span className="apu-print-doc-sub">
                            Última actualización: {emittedAt}
                        </span>
                    </div>
                </header>

                {/* DATOS DE LA OBRA Y ESPECIFICACIONES DEL EQUIPO */}
                <table className="apu-sheet-table">
                    <colgroup>
                        <col style={{ width: '13%' }} />
                        <col style={{ width: '37%' }} />
                        <col style={{ width: '13%' }} />
                        <col style={{ width: '17%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '10%' }} />
                    </colgroup>
                    <tbody>
                        <tr>
                            <td className="apu-sheet-meta-label">Cliente:</td>
                            <td className="apu-sheet-meta-value" style={{ fontWeight: 700 }}>
                                {process.company?.name || 'N/A'}
                            </td>
                            <td className="apu-sheet-meta-label">Proceso:</td>
                            <td className="apu-sheet-meta-value apu-sheet-center" style={{ fontWeight: 700 }}>
                                {process.code}
                            </td>
                            <td className="apu-sheet-meta-label">Partidas:</td>
                            <td className="apu-sheet-meta-value apu-sheet-center" style={{ fontWeight: 700 }}>
                                {servicesCount}
                            </td>
                        </tr>
                        <tr>
                            <td className="apu-sheet-meta-label">Obra:</td>
                            <td className="apu-sheet-meta-value" colSpan={5} style={{ fontWeight: 600 }}>
                                {process.mainProcess}
                            </td>
                        </tr>
                        <tr>
                            <td className="apu-sheet-meta-label">Potencia:</td>
                            <td className="apu-sheet-meta-value">{process.power || 'N/A'}</td>
                            <td className="apu-sheet-meta-label">Tipo Motor:</td>
                            <td className="apu-sheet-meta-value">{formatMotorType(process.tipoM)}</td>
                            <td className="apu-sheet-meta-label">Marca:</td>
                            <td className="apu-sheet-meta-value">{process.brand || 'N/A'}</td>
                        </tr>
                        <tr>
                            <td className="apu-sheet-meta-label">Ubicación:</td>
                            <td className="apu-sheet-meta-value" colSpan={2}>
                                {process.location || 'N/A'}
                            </td>
                            <td className="apu-sheet-meta-label">Serial:</td>
                            <td className="apu-sheet-meta-value" colSpan={2}>
                                {process.serial || 'N/A'}
                            </td>
                        </tr>
                    </tbody>
                </table>

                {/* TABLA RESUMEN DE PARTIDAS */}
                <table className="apu-sheet-table apu-sheet-zebra">
                    <colgroup>
                        <col style={{ width: '12%' }} />
                        <col style={{ width: '36%' }} />
                        <col style={{ width: '8%' }} />
                        <col style={{ width: '7%' }} />
                        <col style={{ width: '7%' }} />
                        <col style={{ width: '11%' }} />
                        <col style={{ width: '11%' }} />
                        <col style={{ width: '8%' }} />
                    </colgroup>
                    <thead>
                        <tr>
                            <th colSpan={8} className="apu-sheet-section-bar">
                                Resumen de Partidas / Servicios (A.P.U.)
                            </th>
                        </tr>
                        <tr className="apu-sheet-col-head">
                            <th className="apu-sheet-center">Partida</th>
                            <th style={{ textAlign: 'left' }}>Descripción</th>
                            <th className="apu-sheet-num">Rend.</th>
                            <th className="apu-sheet-num">Horas</th>
                            <th className="apu-sheet-num">Días</th>
                            <th className="apu-sheet-num">Precio Calc.</th>
                            <th className="apu-sheet-num" style={{ backgroundColor: '#dbeafe' }}>
                                Precio Prop.
                            </th>
                            <th className="apu-sheet-num">Dif.</th>
                        </tr>
                    </thead>
                    <tbody>
                        {services.length === 0 ? (
                            <tr>
                                <td colSpan={8} className="apu-sheet-center" style={{ color: '#64748b', fontStyle: 'italic' }}>
                                    Esta obra no tiene partidas registradas
                                </td>
                            </tr>
                        ) : (
                            services.map((srv, idx) => {
                                const hours = calculateWorkHours(srv.performance);
                                const days = calculateWorkDays(srv.performance);
                                const diff = (srv.proposedUnitPrice ?? 0) - (srv.calculatedUnitPrice ?? 0);
                                return (
                                    <tr key={srv.id}>
                                        <td className="apu-sheet-center">
                                            <div style={{ fontWeight: 700 }}>PARTIDA {idx + 1}</div>
                                            <div className="apu-sheet-code" style={{ fontSize: '6.8pt' }}>
                                                {srv.code}
                                            </div>
                                        </td>
                                        <td>{srv.description}</td>
                                        <td className="apu-sheet-num">{formatPrintDecimal(srv.performance, 3)}</td>
                                        <td className="apu-sheet-num">{formatPrintDecimal(hours, 2)}</td>
                                        <td className="apu-sheet-num">{formatPrintDecimal(days, 2)}</td>
                                        <td className="apu-sheet-num">{formatPrintMoney(srv.calculatedUnitPrice)}</td>
                                        <td className="apu-sheet-num" style={{ fontWeight: 700 }}>
                                            {formatPrintMoney(srv.proposedUnitPrice)}
                                        </td>
                                        <td
                                            className="apu-sheet-num"
                                            style={{
                                                fontWeight: 600,
                                                color: diff < -0.005 ? '#b91c1c' : diff > 0.005 ? '#15803d' : '#475569',
                                            }}
                                        >
                                            {formatPrintSignedMoney(diff)}
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                    <tfoot>
                        <tr className="apu-sheet-subtotal-row">
                            <td colSpan={3} style={{ textAlign: 'right' }}>
                                TOTALES DE LA OBRA (USD)
                            </td>
                            <td className="apu-sheet-num">{formatPrintDecimal(totalHours, 2)}</td>
                            <td className="apu-sheet-num">{formatPrintDecimal(totalDays, 2)}</td>
                            <td className="apu-sheet-num">{formatPrintMoney(totalCalculatedPrice)}</td>
                            <td className="apu-sheet-num" style={{ fontWeight: 700 }}>
                                {formatPrintMoney(totalProposedPrice)}
                            </td>
                            <td className="apu-sheet-num">{formatPrintSignedMoney(totalDiff)}</td>
                        </tr>
                    </tfoot>
                </table>

                {/* RESUMEN FINANCIERO DESTACADO DE LA OBRA */}
                <div className="apu-print-keep">
                    <table className="apu-sheet-summary-table">
                        <colgroup>
                            <col style={{ width: '58%' }} />
                            <col style={{ width: '14%' }} />
                            <col style={{ width: '14%' }} />
                            <col style={{ width: '14%' }} />
                        </colgroup>
                        <tbody>
                            <tr>
                                <td style={{ fontWeight: 600 }}>Tiempo Total Estimado de Ejecución</td>
                                <td className="apu-sheet-center">
                                    <strong>{formatPrintDecimal(totalHours, 2)}</strong> hrs
                                </td>
                                <td className="apu-sheet-center">
                                    <strong>{formatPrintDecimal(totalDays, 2)}</strong> días
                                </td>
                                <td className="apu-sheet-center" style={{ color: '#475569', fontSize: '7.5pt' }}>
                                    Jornada 8h/día
                                </td>
                            </tr>
                            <tr className="apu-sheet-calc-row">
                                <td colSpan={2} style={{ textAlign: 'right' }}>
                                    Total Calculado Real de la Obra
                                </td>
                                <td className="apu-sheet-center">USD</td>
                                <td className="apu-sheet-num">{formatPrintMoney(totalCalculatedPrice)}</td>
                            </tr>
                            <tr className="apu-sheet-proposed-row">
                                <td colSpan={2} style={{ textAlign: 'right', letterSpacing: '0.03em' }}>
                                    TOTAL PROPUESTO DE LA OBRA
                                </td>
                                <td className="apu-sheet-center">USD</td>
                                <td className="apu-sheet-num">{formatPrintMoney(totalProposedPrice)}</td>
                            </tr>
                        </tbody>
                    </table>

                    <footer className="apu-print-footer-note">
                        <span>
                            {COMPANY_NAME} · {COMPANY_RIF}
                        </span>
                        <span>
                            Proceso: {process.code} · Resumen General
                        </span>
                    </footer>
                </div>
            </section>

            {/* PÁGINAS 2..N: APUs INDIVIDUALES DE CADA PARTIDA */}
            {includeServiceSheets &&
                serviceDetails.map((detail, idx) => (
                    <ApuPrintSheet
                        key={detail.service.id}
                        data={detail}
                        partidaNumber={idx + 1}
                        totalPartidas={serviceDetails.length}
                    />
                ))}
        </div>
    );
}
