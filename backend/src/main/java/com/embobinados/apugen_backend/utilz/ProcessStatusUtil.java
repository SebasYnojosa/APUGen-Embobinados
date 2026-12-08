package com.embobinados.apugen_backend.utilz;

import java.util.List;
import java.util.Locale;

public final class ProcessStatusUtil {

    public static final String APPROVED = "aprobado";
    public static final String PENDING = "en espera";
    public static final String EXPIRED = "vencido";
    public static final String DEFAULT_STATUS = PENDING;

    public static final List<String> VALID_STATUSES = List.of(APPROVED, PENDING, EXPIRED);

    private ProcessStatusUtil() {
    }

    /**
     * Normaliza y valida el estado de una obra.
     * Si es null o vacío, retorna el estado por defecto ("en espera").
     */
    public static String normalizeAndValidate(String rawStatus) {
        if (rawStatus == null || rawStatus.isBlank()) {
            return DEFAULT_STATUS;
        }
        String normalized = rawStatus.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
        if (!VALID_STATUSES.contains(normalized)) {
            throw new RuntimeException("Estado de obra inválido. Debe ser aprobado, en espera o vencido.");
        }
        return normalized;
    }

    /**
     * Normaliza y valida un filtro opcional de estado para búsquedas.
     * Si es null o vacío, retorna null (sin filtro).
     */
    public static String normalizeFilter(String rawStatus) {
        if (rawStatus == null || rawStatus.isBlank()) {
            return null;
        }
        return normalizeAndValidate(rawStatus);
    }

    /**
     * Indica si el estado bloquea la obra contra modificaciones ("aprobado" o "vencido").
     */
    public static boolean isLockedStatus(String status) {
        if (status == null || status.isBlank()) {
            return false;
        }
        String normalized = status.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
        return APPROVED.equals(normalized) || EXPIRED.equals(normalized);
    }
}
