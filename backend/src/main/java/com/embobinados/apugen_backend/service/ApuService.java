package com.embobinados.apugen_backend.service;

import com.embobinados.apugen_backend.dto.ProcessResponseDTO;
import com.embobinados.apugen_backend.dto.ServiceResponseDTO;
import com.embobinados.apugen_backend.entity.*;
import com.embobinados.apugen_backend.entity.Process;
import com.embobinados.apugen_backend.repository.*;
import com.embobinados.apugen_backend.utilz.MotorTypeUtil;
import com.embobinados.apugen_backend.utilz.ProcessStatusUtil;
import com.embobinados.apugen_backend.utilz.StringUtilz;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

@Service
@RequiredArgsConstructor
public class ApuService {
    private final ProcessRepository processRepository;
    private final ProcessServiceRepository processServiceRepository;
    private final CompanyRepository companyRepository;
    private final MaterialRepository materialRepository;
    private final EquipmentRepository equipmentRepository;
    private final LaborRepository laborRepository;
    private final ServiceMaterialRepository serviceMaterialRepository;
    private final ServiceEquipmentRepository serviceEquipmentRepository;
    private final ServiceLaborRepository serviceLaborRepository;
    private final BrandRepository brandRepository;
    private final PowerRepository powerRepository;

    // ==========================================
    // GESTIÓN DE PROCESOS (OBRAS)
    // ==========================================

    @Transactional
    public Process createProcess(Process process) {
        String cleanCode = validateProcessCode(process.getCode());
        if (processRepository.existsByCodeIgnoreCase(cleanCode)) {
            throw new RuntimeException("Ya existe un proceso registrado con el código: " + cleanCode);
        }
        process.setId(null);
        process.setCode(cleanCode);

        if (process.getCompany() == null || process.getCompany().getId() == null) {
            throw new RuntimeException("La empresa del proceso es obligatoria.");
        }
        Company company = companyRepository.findById(process.getCompany().getId())
                .orElseThrow(() -> new RuntimeException("Empresa no encontrada: " + process.getCompany().getId()));
        process.setCompany(company);
        process.setTipoM(normalizeAndValidateMotorType(process.getTipoM()));
        process.setPower(resolveOrCreatePower(process.getPower()));
        process.setBrand(resolveOrCreateBrand(process.getBrand()));
        String requestedStatus = ProcessStatusUtil.normalizeAndValidate(process.getStatus());
        if (!ProcessStatusUtil.DEFAULT_STATUS.equals(requestedStatus)) {
            throw new RuntimeException("Toda obra nueva debe crearse en estado 'en espera'. Solo puedes cambiar el estado una vez creada la obra.");
        }
        process.setStatus(ProcessStatusUtil.DEFAULT_STATUS);

        return processRepository.save(process);
    }

    public List<Process> getAllProcesses() {
        List<Process> processes = processRepository.findAll();
        processes.forEach(p -> sortServicesBySequence(p.getServices(), p.getCode()));
        return processes;
    }

    public ProcessResponseDTO getProcessById(String id) {
        Process process = processRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("No se encontró ningún proceso con el ID: " + id));
        return buildProcessResponse(process);
    }

    public ProcessResponseDTO getProcessByCode(String code) {
        String cleanCode = validateProcessCode(code);
        Process process = processRepository.findByCodeIgnoreCase(cleanCode)
                .orElseThrow(() -> new RuntimeException("No se encontró ningún proceso con el código: " + cleanCode));
        return buildProcessResponse(process);
    }

    private ProcessResponseDTO buildProcessResponse(Process process) {
        List<ProcessService> services = processServiceRepository.findByProcessId(process.getId());
        sortServicesBySequence(services, process.getCode());

        BigDecimal totalCalculatedPrice = services.stream()
                .map(s -> s.getCalculatedUnitPrice() != null ? s.getCalculatedUnitPrice() : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        long totalProposedPrice = services.stream()
                .mapToLong(s -> s.getProposedUnitPrice() != null ? s.getProposedUnitPrice().longValue() : 0L)
                .sum();

        return new ProcessResponseDTO(
                process,
                services,
                services.size(),
                totalCalculatedPrice,
                totalProposedPrice
        );
    }

    public List<Process> searchProcesses(
            String companyId,
            String companyName,
            String mainProcess,
            String description,
            String power,
            String serial,
            String brand,
            String location,
            String status,
            boolean exactMatch
    ) {
        companyId = StringUtilz.prepararFiltro(companyId, exactMatch);
        companyName = StringUtilz.prepararFiltro(companyName, exactMatch);
        mainProcess = StringUtilz.prepararFiltro(mainProcess, exactMatch);
        description = StringUtilz.prepararFiltro(description, exactMatch);
        power = StringUtilz.prepararFiltro(power, exactMatch);
        serial = StringUtilz.prepararFiltro(serial, exactMatch);
        brand = StringUtilz.prepararFiltro(brand, exactMatch);
        location = StringUtilz.prepararFiltro(location, exactMatch);
        String normalizedStatus = ProcessStatusUtil.normalizeFilter(status);

        List<Process> results = processRepository.searchApus(
                companyId, companyName, mainProcess, description, power, serial, brand, location, normalizedStatus
        );
        results.forEach(p -> sortServicesBySequence(p.getServices(), p.getCode()));
        return results;
    }

    @Transactional
    public Process updateProcess(String id, Process updatedData) {
        Process existing = processRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("No se encontró el proceso con el ID: " + id));
        ensureProcessIsEditable(existing);

        String oldCode = existing.getCode();
        String cleanCode = validateProcessCode(updatedData.getCode());
        if (!oldCode.equalsIgnoreCase(cleanCode) && processRepository.existsByCodeIgnoreCase(cleanCode)) {
            throw new RuntimeException("Ya existe un proceso registrado con el código: " + cleanCode);
        }

        if (updatedData.getCompany() == null || updatedData.getCompany().getId() == null) {
            throw new RuntimeException("La empresa del proceso es obligatoria.");
        }
        Company company = companyRepository.findById(updatedData.getCompany().getId())
                .orElseThrow(() -> new RuntimeException("Empresa no encontrada: " + updatedData.getCompany().getId()));

        existing.setCode(cleanCode);
        existing.setCompany(company);
        existing.setMainProcess(updatedData.getMainProcess());
        existing.setPower(resolveOrCreatePower(updatedData.getPower()));
        existing.setTipoM(normalizeAndValidateMotorType(updatedData.getTipoM()));
        existing.setSerial(updatedData.getSerial());
        existing.setBrand(resolveOrCreateBrand(updatedData.getBrand()));
        existing.setLocation(updatedData.getLocation());
        String statusToApply = updatedData.getStatus() != null && !updatedData.getStatus().isBlank()
                ? updatedData.getStatus()
                : existing.getStatus();
        existing.setStatus(ProcessStatusUtil.normalizeAndValidate(statusToApply));
        existing.touchUpdatedAt();

        if (!oldCode.equals(cleanCode)) {
            updateChildServiceCodesForProcess(existing, oldCode, cleanCode);
        }

        return processRepository.save(existing);
    }

    @Transactional
    public Process updateProcessStatus(String id, String rawStatus) {
        if (rawStatus == null || rawStatus.isBlank()) {
            throw new RuntimeException("El estado de la obra es obligatorio. Debe ser aprobado, en espera o vencido.");
        }
        Process existing = processRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("No se encontró el proceso con el ID: " + id));
        ensureProcessIsEditable(existing);
        existing.setStatus(ProcessStatusUtil.normalizeAndValidate(rawStatus));
        existing.touchUpdatedAt();
        return processRepository.save(existing);
    }

    private void ensureProcessIsEditable(Process process) {
        if (process != null && ProcessStatusUtil.isLockedStatus(process.getStatus())) {
            throw new RuntimeException(
                    "La obra '" + process.getCode() + "' está en estado '" + process.getStatus()
                            + "' y se encuentra bloqueada. No puede editarse ni cambiar de estado; solo puede eliminarse."
            );
        }
    }

    private void updateChildServiceCodesForProcess(Process process, String oldCode, String newCode) {
        List<ProcessService> services = processServiceRepository.findByProcessId(process.getId());
        if (services.isEmpty()) {
            return;
        }
        String oldPrefix = oldCode + "-";
        String newPrefix = newCode + "-";
        boolean onlyCaseChanged = oldCode.equalsIgnoreCase(newCode);

        for (ProcessService service : services) {
            String currentCode = service.getCode();
            if (currentCode != null && currentCode.regionMatches(true, 0, oldPrefix, 0, oldPrefix.length())) {
                String suffix = currentCode.substring(oldPrefix.length());
                String candidateCode = newPrefix + suffix;
                if (candidateCode.length() > 40) {
                    throw new RuntimeException("El código generado para el servicio (" + candidateCode + ") supera los 40 caracteres.");
                }
                if (!onlyCaseChanged && processServiceRepository.existsByCodeIgnoreCase(candidateCode)) {
                    throw new RuntimeException("Ya existe un servicio registrado con el código: " + candidateCode);
                }
                service.setCode(candidateCode);
                service.touchUpdatedAt();
            }
        }
    }

    private String validateProcessCode(String rawCode) {
        if (rawCode == null || rawCode.isBlank()) {
            throw new RuntimeException("El código de la solicitud de servicio (obra) es obligatorio.");
        }
        String cleaned = rawCode.trim();
        if (cleaned.length() > 20) {
            throw new RuntimeException("El código de la solicitud de servicio no puede superar los 20 caracteres.");
        }
        return cleaned;
    }

    private String resolveOrCreatePower(String rawPower) {
        if (rawPower == null || rawPower.isBlank()) {
            return null;
        }
        String cleanName = rawPower.trim();
        if (cleanName.length() > 50) {
            throw new RuntimeException("El nombre de la potencia no puede superar los 50 caracteres.");
        }
        return powerRepository.findByNameIgnoreCase(cleanName)
                .map(Power::getName)
                .orElseGet(() -> {
                    Power newPower = new Power();
                    newPower.setName(cleanName);
                    return powerRepository.save(newPower).getName();
                });
    }

    private String resolveOrCreateBrand(String rawBrand) {
        if (rawBrand == null || rawBrand.isBlank()) {
            return null;
        }
        String cleanName = rawBrand.trim();
        if (cleanName.length() > 100) {
            throw new RuntimeException("El nombre de la marca no puede superar los 100 caracteres.");
        }
        return brandRepository.findByNameIgnoreCase(cleanName)
                .map(Brand::getName)
                .orElseGet(() -> {
                    Brand newBrand = new Brand();
                    newBrand.setName(cleanName);
                    return brandRepository.save(newBrand).getName();
                });
    }

    private String normalizeAndValidateMotorType(String rawTipoM) {
        return MotorTypeUtil.normalizeSingleMotorType(rawTipoM);
    }

    @Transactional
    public void deleteProcess(String id) {
        if (!processRepository.existsById(id)) {
            throw new RuntimeException("No se puede eliminar: No se encontró ningún proceso con el ID " + id);
        }
        processRepository.deleteById(id);
    }

    // ==========================================
    // GESTIÓN DE SERVICIOS (APUs INDIVIDUALES)
    // ==========================================

    @Transactional
    public ProcessService createService(
            String processId,
            ProcessService service,
            List<ServiceMaterial> materials,
            List<ServiceEquipment> equipments,
            List<ServiceLabor> labors
    ) {
        Process parentProcess = processRepository.findById(processId)
                .orElseThrow(() -> new RuntimeException("No se encontró el proceso padre con el ID: " + processId));
        ensureProcessIsEditable(parentProcess);

        List<ServiceMaterial> safeMaterials = materials != null ? materials : Collections.emptyList();
        List<ServiceEquipment> safeEquipments = equipments != null ? equipments : Collections.emptyList();
        List<ServiceLabor> safeLabors = labors != null ? labors : Collections.emptyList();

        service.setId(null);
        service.setCode(generateNextServiceCode(parentProcess));
        service.setProcess(parentProcess);

        recalcularTotales(service, safeMaterials, safeEquipments, safeLabors);

        service.setMaterials(safeMaterials);
        service.setEquipments(safeEquipments);
        service.setLabors(safeLabors);

        parentProcess.touchUpdatedAt();
        return processServiceRepository.save(service);
    }

    public List<ProcessService> getServicesByProcess(String processId) {
        Process process = processRepository.findById(processId)
                .orElseThrow(() -> new RuntimeException("No se encontró ningún proceso con el ID: " + processId));
        List<ProcessService> services = processServiceRepository.findByProcessId(processId);
        sortServicesBySequence(services, process.getCode());
        return services;
    }

    public ServiceResponseDTO getServiceById(String serviceId) {
        ProcessService service = processServiceRepository.findById(serviceId)
                .orElseThrow(() -> new RuntimeException("No se encontró ningún servicio con el ID: " + serviceId));

        List<ServiceMaterial> materials = serviceMaterialRepository.findByServiceId(serviceId);
        List<ServiceEquipment> equipments = serviceEquipmentRepository.findByServiceId(serviceId);
        List<ServiceLabor> labors = serviceLaborRepository.findByServiceId(serviceId);

        BigDecimal totalMaterials = materials.stream()
                .map(ServiceMaterial::getAmount)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        BigDecimal totalEquipmentsDaily = equipments.stream()
                .map(ServiceEquipment::getDailyUseCost)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        BigDecimal totalLaborsBase = labors.stream()
                .map(ServiceLabor::getDailyCost)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        BigDecimal socialLawsCost = totalLaborsBase
                .multiply(service.getSocialLawsPercentage())
                .setScale(2, RoundingMode.HALF_UP);

        BigDecimal totalLaborsDaily = totalLaborsBase.add(socialLawsCost);

        return new ServiceResponseDTO(
                service.getProcess(),
                service,
                materials,
                equipments,
                labors,
                totalMaterials,
                totalEquipmentsDaily,
                totalLaborsBase,
                socialLawsCost,
                totalLaborsDaily
        );
    }

    @Transactional
    public ProcessService updateService(
            String serviceId,
            ProcessService updatedData,
            List<ServiceMaterial> newMaterials,
            List<ServiceEquipment> newEquipments,
            List<ServiceLabor> newLabors
    ) {
        ProcessService existing = processServiceRepository.findById(serviceId)
                .orElseThrow(() -> new RuntimeException("No se encontró el servicio con el ID: " + serviceId));
        ensureProcessIsEditable(existing.getProcess());

        List<ServiceMaterial> safeMaterials = newMaterials != null ? newMaterials : Collections.emptyList();
        List<ServiceEquipment> safeEquipments = newEquipments != null ? newEquipments : Collections.emptyList();
        List<ServiceLabor> safeLabors = newLabors != null ? newLabors : Collections.emptyList();

        existing.setDescription(updatedData.getDescription());
        existing.setItemQuantity(updatedData.getItemQuantity());
        existing.setPerformance(updatedData.getPerformance());
        existing.setSocialLawsPercentage(updatedData.getSocialLawsPercentage());
        existing.setAdminPercentage(updatedData.getAdminPercentage());
        existing.setUtilityContingencyPercentage(updatedData.getUtilityContingencyPercentage());

        existing.getMaterials().clear();
        existing.getEquipments().clear();
        existing.getLabors().clear();

        recalcularTotales(existing, safeMaterials, safeEquipments, safeLabors);
        existing.getMaterials().addAll(safeMaterials);
        existing.getEquipments().addAll(safeEquipments);
        existing.getLabors().addAll(safeLabors);
        existing.touchUpdatedAt();
        if (existing.getProcess() != null) {
            existing.getProcess().touchUpdatedAt();
        }

        return processServiceRepository.save(existing);
    }

    @Transactional
    public void deleteService(String serviceId) {
        ProcessService existing = processServiceRepository.findById(serviceId)
                .orElseThrow(() -> new RuntimeException("No se puede eliminar: No se encontró ningún servicio con el ID " + serviceId));

        Process parent = existing.getProcess();
        ensureProcessIsEditable(parent);
        if (parent != null) {
            if (parent.getServices() != null) {
                parent.getServices().remove(existing);
            }
            parent.touchUpdatedAt();
        }
        processServiceRepository.delete(existing);
    }

    // ==========================================
    // MOTOR DE CÁLCULO Y UTILIDADES DE SECUENCIA
    // ==========================================

    private String generateNextServiceCode(Process parentProcess) {
        List<ProcessService> existingServices = processServiceRepository.findByProcessId(parentProcess.getId());
        String prefix = parentProcess.getCode() + "-";
        int maxSuffix = -1;

        for (ProcessService s : existingServices) {
            int suffix = extractSequenceNumber(s.getCode(), prefix);
            if (suffix != Integer.MAX_VALUE && suffix > maxSuffix) {
                maxSuffix = suffix;
            }
        }

        int nextNumber = maxSuffix + 1;
        String candidate = prefix + nextNumber;
        while (processServiceRepository.existsByCodeIgnoreCase(candidate)) {
            nextNumber++;
            candidate = prefix + nextNumber;
        }
        if (candidate.length() > 40) {
            throw new RuntimeException("El código generado para el servicio (" + candidate + ") supera los 40 caracteres.");
        }
        return candidate;
    }

    private void sortServicesBySequence(List<ProcessService> services, String processCode) {
        if (services == null || services.isEmpty()) return;
        String prefix = processCode + "-";
        services.sort(Comparator.comparingInt(s -> extractSequenceNumber(s.getCode(), prefix)));
    }

    private int extractSequenceNumber(String serviceCode, String prefix) {
        if (serviceCode == null || !serviceCode.regionMatches(true, 0, prefix, 0, prefix.length())) {
            return Integer.MAX_VALUE;
        }
        try {
            return Integer.parseInt(serviceCode.substring(prefix.length()));
        } catch (NumberFormatException e) {
            return Integer.MAX_VALUE;
        }
    }

    private void recalcularTotales(
            ProcessService service,
            List<ServiceMaterial> materials,
            List<ServiceEquipment> equipments,
            List<ServiceLabor> labors
    ) {
        if (service.getPerformance() == null || service.getPerformance().compareTo(BigDecimal.ZERO) <= 0) {
            throw new RuntimeException("El rendimiento del servicio debe ser mayor a cero para poder calcular los costos.");
        }

        String processTipoM = service.getProcess() != null ? service.getProcess().getTipoM() : null;

        // CALCULO DE MATERIALES
        BigDecimal totalMateriales = BigDecimal.ZERO;
        for (ServiceMaterial sm : materials) {
            Material catMat = materialRepository.findById(sm.getMaterial().getId())
                    .orElseThrow(() -> new RuntimeException("Material no encontrado: " + sm.getMaterial().getId()));

            if (!MotorTypeUtil.isCompatible(catMat.getParaTipoM(), processTipoM)) {
                throw new RuntimeException(
                        "El material '" + catMat.getCode() + "' (" + catMat.getDescription()
                                + ") no corresponde a obras con motor tipo " + processTipoM + "."
                );
            }

            sm.setMaterial(catMat);
            sm.setDescriptionSnapshot(catMat.getDescription());
            sm.setUnitSnapshot(catMat.getUnit());
            sm.setCostApplied(catMat.getBaseCost());

            BigDecimal amount = sm.getCostApplied().multiply(sm.getQuantity()).setScale(2, RoundingMode.HALF_UP);
            sm.setAmount(amount);
            sm.setService(service);

            totalMateriales = totalMateriales.add(amount);
        }

        BigDecimal materialUnitCost = totalMateriales.multiply(service.getItemQuantity()).setScale(2, RoundingMode.HALF_UP);
        service.setMaterialUnitCost(materialUnitCost);

        // CALCULO DE EQUIPOS
        BigDecimal totalEquipos = BigDecimal.ZERO;
        for (ServiceEquipment se : equipments) {
            Equipment catEq = equipmentRepository.findById(se.getEquipment().getId())
                    .orElseThrow(() -> new RuntimeException("Equipo no encontrado: " + se.getEquipment().getId()));

            if (!MotorTypeUtil.isCompatible(catEq.getParaTipoM(), processTipoM)) {
                throw new RuntimeException(
                        "El equipo '" + catEq.getCode() + "' (" + catEq.getDescription()
                                + ") no corresponde a obras con motor tipo " + processTipoM + "."
                );
            }

            se.setEquipment(catEq);
            se.setDescriptionSnapshot(catEq.getDescription());
            se.setValueApplied(catEq.getBaseValue());
            se.setDepreciationFactorApplied(catEq.getDepreciationFactor());

            BigDecimal dailyUseCost = se.getValueApplied().multiply(se.getDepreciationFactorApplied().setScale(6, RoundingMode.HALF_UP));
            se.setDailyUseCost(dailyUseCost);
            se.setService(service);

            totalEquipos = totalEquipos.add(dailyUseCost);
        }

        BigDecimal equipmentUnitCost = totalEquipos.divide(service.getPerformance(), 2, RoundingMode.HALF_UP);
        service.setEquipmentUnitCost(equipmentUnitCost);

        // CALCULO DE MANO DE OBRA
        BigDecimal totalEnMano = BigDecimal.ZERO;
        for (ServiceLabor sl : labors) {
            Labor catLab = laborRepository.findById(sl.getLabor().getId())
                    .orElseThrow(() -> new RuntimeException("Mano de Obra no encontrada: " + sl.getLabor().getId()));

            if (!MotorTypeUtil.isCompatible(catLab.getParaTipoM(), processTipoM)) {
                throw new RuntimeException(
                        "El cargo de mano de obra '" + catLab.getCode() + "' (" + catLab.getDescription()
                                + ") no corresponde a obras con motor tipo " + processTipoM + "."
                );
            }

            sl.setLabor(catLab);
            sl.setDescriptionSnapshot(catLab.getDescription());
            sl.setDailyWageApplied(catLab.getBaseDailyWage());

            BigDecimal dailyCost = sl.getDailyWageApplied().multiply(sl.getDotation()).setScale(2, RoundingMode.HALF_UP);
            sl.setDailyCost(dailyCost);
            sl.setService(service);

            totalEnMano = totalEnMano.add(dailyCost);
        }

        BigDecimal costoLeyesSociales = totalEnMano.multiply(service.getSocialLawsPercentage());
        BigDecimal costoDiarioPersonal = totalEnMano.add(costoLeyesSociales);

        BigDecimal laborUnitCost = costoDiarioPersonal.divide(service.getPerformance(), 2, RoundingMode.HALF_UP);
        service.setLaborUnitCost(laborUnitCost);

        // TOTALES GENERALES DEL SERVICIO
        BigDecimal directUnitCost = materialUnitCost.add(equipmentUnitCost).add(laborUnitCost);
        service.setDirectUnitCost(directUnitCost);

        BigDecimal adminCostValue = directUnitCost.multiply(service.getAdminPercentage()).setScale(2, RoundingMode.HALF_UP);
        service.setAdminCostValue(adminCostValue);

        BigDecimal totalUnitCost = directUnitCost.add(adminCostValue);
        service.setTotalUnitCost(totalUnitCost);

        BigDecimal utilityCostValue = totalUnitCost.multiply(service.getUtilityContingencyPercentage()).setScale(2, RoundingMode.HALF_UP);
        service.setUtilityCostValue(utilityCostValue);

        BigDecimal calculatedUnitPrice = totalUnitCost.add(utilityCostValue);
        service.setCalculatedUnitPrice(calculatedUnitPrice);

        service.setProposedUnitPrice(calculatedUnitPrice.setScale(0, RoundingMode.HALF_UP).intValue());
    }
}
