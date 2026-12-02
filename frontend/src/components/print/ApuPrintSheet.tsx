import { useEffect } from 'react';
import type { ServiceResponseDTO } from '../../types';
import { formatMotorType } from '../../utils/codificationUtils';
import { formatDateTime } from '../../utils/dateUtils';
import {
    COMPANY_LOGO_SRC,
    COMPANY_NAME,
    COMPANY_RIF,
    calculateWorkDays,
    calculateWorkHours,
    formatPrintDecimal,
    formatPrintFactor,
    formatPrintMoney,
    formatPrintPercentNumber,
    formatPrintQuantity,
    preloadPrintLogo,
} from './printFormatters';

interface ApuPrintSheetProps {
    data: ServiceResponseDTO;
    partidaNumber?: number;
    totalPartidas?: number;
}

export default function ApuPrintSheet({
    data,
    partidaNumber,
    totalPartidas,
}: ApuPrintSheetProps) {
    useEffect(() => {
        preloadPrintLogo();
    }, []);

    const {
        process,
        service,
        materials,
        equipments,
        labors,
        totalMaterials,
        totalEquipmentsDaily,
        totalLaborsBase,
        socialLawsCost,
        totalLaborsDaily,
    } = data;

    const specParts: string[] = [];
    if (process.power) specParts.push(`Pot.: ${process.power}`);
    if (process.tipoM) specParts.push(`Motor: ${formatMotorType(process.tipoM)}`);
    if (process.brand) specParts.push(`Marca: ${process.brand}`);
    if (process.serial) specParts.push(`Serial: ${process.serial}`);
    if (process.location) specParts.push(`Ubic.: ${process.location}`);
    const specsSummary = specParts.length > 0 ? specParts.join('  ·  ') : 'Sin especificaciones adicionales';

    const workDays = calculateWorkDays(service.performance);
    const workHours = calculateWorkHours(service.performance);
    const emittedAt = formatDateTime(service.updatedAt || service.createdAt);

    return (
        <section className="apu-print-page">
            {/* MEMBRETE */}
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
                        Análisis de Precio Unitario (A.P.U.)
                    </span>
                    <span className="apu-print-doc-sub">
                        {partidaNumber !== undefined
                            ? `Partida ${partidaNumber}${totalPartidas ? ` de ${totalPartidas}` : ''}  ·  Código: ${service.code}`
                            : `Código APU: ${service.code}`}
                    </span>
                    <span className="apu-print-doc-sub">
                        Duración est.: {formatPrintDecimal(workDays, 2)} días ({formatPrintDecimal(workHours, 2)} hrs)  ·  Act.: {emittedAt}
                    </span>
                </div>
            </header>

            {/* DATOS GENERALES DE LA OBRA Y PARTIDA */}
            <table className="apu-sheet-table">
                <colgroup>
                    <col style={{ width: '12%' }} />
                    <col style={{ width: '35%' }} />
                    <col style={{ width: '9%' }} />
                    <col style={{ width: '15%' }} />
                    <col style={{ width: '12%' }} />
                    <col style={{ width: '17%' }} />
                </colgroup>
                <tbody>
                    <tr>
                        <td className="apu-sheet-meta-label">Cliente:</td>
                        <td className="apu-sheet-meta-value" style={{ fontWeight: 600 }}>
                            {process.company?.name || 'N/A'}
                        </td>
                        <td className="apu-sheet-meta-label">Proceso:</td>
                        <td className="apu-sheet-meta-value apu-sheet-center" style={{ fontWeight: 600 }}>
                            {process.code}
                        </td>
                        <td className="apu-sheet-meta-label">Código APU:</td>
                        <td className="apu-sheet-meta-value apu-sheet-center" style={{ fontWeight: 700 }}>
                            {service.code}
                        </td>
                    </tr>
                    <tr>
                        <td className="apu-sheet-meta-label">Obra:</td>
                        <td className="apu-sheet-meta-value" colSpan={5}>
                            {process.mainProcess}
                        </td>
                    </tr>
                    <tr>
                        <td className="apu-sheet-meta-label">Descripción:</td>
                        <td className="apu-sheet-meta-value" colSpan={5} style={{ fontWeight: 700 }}>
                            {service.description}
                        </td>
                    </tr>
                    <tr>
                        <td className="apu-sheet-meta-label">Equipo:</td>
                        <td className="apu-sheet-meta-value" style={{ fontSize: '7.6pt', color: '#334155' }}>
                            {specsSummary}
                        </td>
                        <td className="apu-sheet-meta-label">Cantidad:</td>
                        <td className="apu-sheet-meta-value apu-sheet-center" style={{ fontWeight: 700 }}>
                            {formatPrintQuantity(service.itemQuantity)}
                        </td>
                        <td className="apu-sheet-meta-label">Rendimiento:</td>
                        <td className="apu-sheet-meta-value apu-sheet-center" style={{ fontWeight: 700 }}>
                            {formatPrintDecimal(service.performance, 3)}
                        </td>
                    </tr>
                </tbody>
            </table>

            {/* 1. MATERIALES */}
            <table className="apu-sheet-table apu-sheet-zebra">
                <colgroup>
                    <col style={{ width: '12%' }} />
                    <col style={{ width: '40%' }} />
                    <col style={{ width: '10%' }} />
                    <col style={{ width: '11%' }} />
                    <col style={{ width: '13.5%' }} />
                    <col style={{ width: '13.5%' }} />
                </colgroup>
                <thead>
                    <tr>
                        <th colSpan={6} className="apu-sheet-section-bar">
                            1. Materiales
                        </th>
                    </tr>
                    <tr className="apu-sheet-col-head">
                        <th className="apu-sheet-center">Cód.</th>
                        <th style={{ textAlign: 'left' }}>Descripción</th>
                        <th className="apu-sheet-center">Unid.</th>
                        <th className="apu-sheet-num">Cantidad</th>
                        <th className="apu-sheet-num">Costo (USD)</th>
                        <th className="apu-sheet-num">Monto (USD)</th>
                    </tr>
                </thead>
                <tbody>
                    {materials.length === 0 ? (
                        <tr>
                            <td colSpan={6} className="apu-sheet-center" style={{ color: '#64748b', fontStyle: 'italic' }}>
                                Sin materiales registrados en esta partida
                            </td>
                        </tr>
                    ) : (
                        materials.map((m) => (
                            <tr key={m.id}>
                                <td className="apu-sheet-code apu-sheet-center">{m.material.code}</td>
                                <td>{m.descriptionSnapshot}</td>
                                <td className="apu-sheet-center">{m.unitSnapshot}</td>
                                <td className="apu-sheet-num">{formatPrintDecimal(m.quantity, 2)}</td>
                                <td className="apu-sheet-num">{formatPrintMoney(m.costApplied)}</td>
                                <td className="apu-sheet-num" style={{ fontWeight: 600 }}>
                                    {formatPrintMoney(m.amount)}
                                </td>
                            </tr>
                        ))
                    )}
                </tbody>
                <tfoot>
                    <tr className="apu-sheet-subtotal-row">
                        <td colSpan={4} style={{ textAlign: 'right' }}>
                            Total Materiales
                        </td>
                        <td className="apu-sheet-center">USD</td>
                        <td className="apu-sheet-num">{formatPrintMoney(totalMaterials)}</td>
                    </tr>
                    <tr className="apu-sheet-unit-row">
                        <td colSpan={2} />
                        <td colSpan={2} className="apu-sheet-unit-box" style={{ textAlign: 'right' }}>
                            Costo Unitario Materiales
                        </td>
                        <td className="apu-sheet-unit-box apu-sheet-center">USD</td>
                        <td className="apu-sheet-unit-box apu-sheet-num">
                            {formatPrintMoney(service.materialUnitCost)}
                        </td>
                    </tr>
                </tfoot>
            </table>

            {/* 2. EQUIPOS */}
            <table className="apu-sheet-table apu-sheet-zebra">
                <colgroup>
                    <col style={{ width: '12%' }} />
                    <col style={{ width: '40%' }} />
                    <col style={{ width: '10%' }} />
                    <col style={{ width: '11%' }} />
                    <col style={{ width: '13.5%' }} />
                    <col style={{ width: '13.5%' }} />
                </colgroup>
                <thead>
                    <tr>
                        <th colSpan={6} className="apu-sheet-section-bar">
                            2. Equipos
                        </th>
                    </tr>
                    <tr className="apu-sheet-col-head">
                        <th className="apu-sheet-center">Cód.</th>
                        <th style={{ textAlign: 'left' }}>Descripción</th>
                        <th className="apu-sheet-center">Cantidad</th>
                        <th className="apu-sheet-num">Valor (USD)</th>
                        <th className="apu-sheet-num">Factor Depr.</th>
                        <th className="apu-sheet-num">Costo (USD/Día)</th>
                    </tr>
                </thead>
                <tbody>
                    {equipments.length === 0 ? (
                        <tr>
                            <td colSpan={6} className="apu-sheet-center" style={{ color: '#64748b', fontStyle: 'italic' }}>
                                Sin equipos registrados en esta partida
                            </td>
                        </tr>
                    ) : (
                        equipments.map((e) => (
                            <tr key={e.id}>
                                <td className="apu-sheet-code apu-sheet-center">{e.equipment.code}</td>
                                <td>{e.descriptionSnapshot}</td>
                                <td className="apu-sheet-center">{formatPrintQuantity(e.quantity)}</td>
                                <td className="apu-sheet-num">{formatPrintMoney(e.valueApplied)}</td>
                                <td className="apu-sheet-num">{formatPrintFactor(e.depreciationFactorApplied)}</td>
                                <td className="apu-sheet-num" style={{ fontWeight: 600 }}>
                                    {formatPrintMoney(e.dailyUseCost)}
                                </td>
                            </tr>
                        ))
                    )}
                </tbody>
                <tfoot>
                    <tr className="apu-sheet-subtotal-row">
                        <td colSpan={4} style={{ textAlign: 'right' }}>
                            Total Equipos
                        </td>
                        <td className="apu-sheet-center">USD/Día</td>
                        <td className="apu-sheet-num">{formatPrintMoney(totalEquipmentsDaily)}</td>
                    </tr>
                    <tr className="apu-sheet-unit-row">
                        <td colSpan={2} />
                        <td colSpan={2} className="apu-sheet-unit-box" style={{ textAlign: 'right' }}>
                            Costo Unitario Equipos
                        </td>
                        <td className="apu-sheet-unit-box apu-sheet-center">USD</td>
                        <td className="apu-sheet-unit-box apu-sheet-num">
                            {formatPrintMoney(service.equipmentUnitCost)}
                        </td>
                    </tr>
                </tfoot>
            </table>

            {/* 3. MANO DE OBRA */}
            <table className="apu-sheet-table apu-sheet-zebra">
                <colgroup>
                    <col style={{ width: '12%' }} />
                    <col style={{ width: '40%' }} />
                    <col style={{ width: '10%' }} />
                    <col style={{ width: '11%' }} />
                    <col style={{ width: '13.5%' }} />
                    <col style={{ width: '13.5%' }} />
                </colgroup>
                <thead>
                    <tr>
                        <th colSpan={6} className="apu-sheet-section-bar">
                            3. Mano de Obra
                        </th>
                    </tr>
                    <tr className="apu-sheet-col-head">
                        <th className="apu-sheet-center">Cód.</th>
                        <th colSpan={2} style={{ textAlign: 'left' }}>
                            Descripción
                        </th>
                        <th className="apu-sheet-num">Dotación</th>
                        <th className="apu-sheet-num">Salar. (USD/Día)</th>
                        <th className="apu-sheet-num">Costo (USD/Día)</th>
                    </tr>
                </thead>
                <tbody>
                    {labors.length === 0 ? (
                        <tr>
                            <td colSpan={6} className="apu-sheet-center" style={{ color: '#64748b', fontStyle: 'italic' }}>
                                Sin mano de obra registrada en esta partida
                            </td>
                        </tr>
                    ) : (
                        labors.map((l) => (
                            <tr key={l.id}>
                                <td className="apu-sheet-code apu-sheet-center">{l.labor.code}</td>
                                <td colSpan={2}>{l.descriptionSnapshot}</td>
                                <td className="apu-sheet-num">{formatPrintDecimal(l.dotation, 2)}</td>
                                <td className="apu-sheet-num">{formatPrintMoney(l.dailyWageApplied)}</td>
                                <td className="apu-sheet-num" style={{ fontWeight: 600 }}>
                                    {formatPrintMoney(l.dailyCost)}
                                </td>
                            </tr>
                        ))
                    )}
                </tbody>
                <tfoot>
                    <tr className="apu-sheet-subtotal-row">
                        <td colSpan={4} style={{ textAlign: 'right' }}>
                            Total en Mano de Obra
                        </td>
                        <td className="apu-sheet-center">USD/Día</td>
                        <td className="apu-sheet-num">{formatPrintMoney(totalLaborsBase)}</td>
                    </tr>
                    <tr>
                        <td colSpan={2} className="apu-sheet-num" style={{ fontWeight: 600, backgroundColor: '#f8fafc' }}>
                            {formatPrintPercentNumber(service.socialLawsPercentage)} %
                        </td>
                        <td colSpan={2} style={{ fontWeight: 600, backgroundColor: '#f8fafc' }}>
                            Leyes Sociales
                        </td>
                        <td className="apu-sheet-center" style={{ backgroundColor: '#f8fafc' }}>
                            USD/Día
                        </td>
                        <td className="apu-sheet-num" style={{ fontWeight: 600, backgroundColor: '#f8fafc' }}>
                            {formatPrintMoney(socialLawsCost)}
                        </td>
                    </tr>
                    <tr className="apu-sheet-subtotal-row">
                        <td colSpan={4} style={{ textAlign: 'right' }}>
                            Costo Diario Personal
                        </td>
                        <td className="apu-sheet-center">USD/Día</td>
                        <td className="apu-sheet-num">{formatPrintMoney(totalLaborsDaily)}</td>
                    </tr>
                    <tr className="apu-sheet-unit-row">
                        <td colSpan={2} />
                        <td colSpan={2} className="apu-sheet-unit-box" style={{ textAlign: 'right' }}>
                            Costo Unitario Mano de Obra
                        </td>
                        <td className="apu-sheet-unit-box apu-sheet-center">USD</td>
                        <td className="apu-sheet-unit-box apu-sheet-num">
                            {formatPrintMoney(service.laborUnitCost)}
                        </td>
                    </tr>
                </tfoot>
            </table>

            {/* 4. RESUMEN DE COSTOS Y PRECIO UNITARIO */}
            <div className="apu-print-keep">
                <table className="apu-sheet-summary-table">
                    <colgroup>
                        <col style={{ width: '12%' }} />
                        <col style={{ width: '40%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '11%' }} />
                        <col style={{ width: '13.5%' }} />
                        <col style={{ width: '13.5%' }} />
                    </colgroup>
                    <tbody>
                        <tr>
                            <td className="apu-sheet-center" style={{ fontWeight: 700 }}>
                                *
                            </td>
                            <td colSpan={3} style={{ fontWeight: 600 }}>
                                Costo Unitario Directo
                            </td>
                            <td className="apu-sheet-center" style={{ fontWeight: 600 }}>
                                USD
                            </td>
                            <td className="apu-sheet-num" style={{ fontWeight: 600 }}>
                                {formatPrintMoney(service.directUnitCost)}
                            </td>
                        </tr>
                        <tr>
                            <td className="apu-sheet-num" style={{ fontWeight: 600 }}>
                                {formatPrintPercentNumber(service.adminPercentage)} %
                            </td>
                            <td colSpan={3}>Administración</td>
                            <td className="apu-sheet-center">USD</td>
                            <td className="apu-sheet-num">{formatPrintMoney(service.adminCostValue)}</td>
                        </tr>
                        <tr>
                            <td className="apu-sheet-center" style={{ fontWeight: 700 }}>
                                *
                            </td>
                            <td colSpan={3} style={{ fontWeight: 600 }}>
                                Costo Unitario Total
                            </td>
                            <td className="apu-sheet-center" style={{ fontWeight: 600 }}>
                                USD
                            </td>
                            <td className="apu-sheet-num" style={{ fontWeight: 600 }}>
                                {formatPrintMoney(service.totalUnitCost)}
                            </td>
                        </tr>
                        <tr>
                            <td className="apu-sheet-num" style={{ fontWeight: 600 }}>
                                {formatPrintPercentNumber(service.utilityContingencyPercentage)} %
                            </td>
                            <td colSpan={3}>Utilidad y Costos Imprevistos</td>
                            <td className="apu-sheet-center">USD</td>
                            <td className="apu-sheet-num">{formatPrintMoney(service.utilityCostValue)}</td>
                        </tr>
                        <tr className="apu-sheet-calc-row">
                            <td colSpan={4} style={{ textAlign: 'right' }}>
                                Precio Unitario Calculado
                            </td>
                            <td className="apu-sheet-center">USD</td>
                            <td className="apu-sheet-num">{formatPrintMoney(service.calculatedUnitPrice)}</td>
                        </tr>
                        <tr className="apu-sheet-proposed-row">
                            <td colSpan={4} style={{ textAlign: 'right', letterSpacing: '0.03em' }}>
                                PRECIO UNITARIO PROPUESTO
                            </td>
                            <td className="apu-sheet-center">USD</td>
                            <td className="apu-sheet-num">{formatPrintMoney(service.proposedUnitPrice)}</td>
                        </tr>
                    </tbody>
                </table>

                <footer className="apu-print-footer-note">
                    <span>
                        {COMPANY_NAME} · {COMPANY_RIF}
                    </span>
                    <span>
                        Proceso: {process.code} · APU: {service.code}
                    </span>
                </footer>
            </div>
        </section>
    );
}
