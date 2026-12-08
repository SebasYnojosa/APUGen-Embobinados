import api from './api';
import type {
    Process,
    ProcessRequestDTO,
    ProcessResponseDTO,
    ProcessService,
    ProcessStatus,
    ServiceRequestDTO,
    ServiceResponseDTO,
} from '../types';

export const apuService = {
    // ==========================================
    // PROCESOS (OBRAS)
    // ==========================================
    getAllProcesses: async (): Promise<Process[]> => {
        const response = await api.get<Process[]>('/apus');
        return response.data;
    },

    searchProcesses: async (filters: Record<string, string | number | boolean>): Promise<Process[]> => {
        const response = await api.get<Process[]>('/apus/buscar', { params: filters });
        return response.data;
    },

    getProcessById: async (id: string): Promise<ProcessResponseDTO> => {
        const response = await api.get<ProcessResponseDTO>('/apus/porId', {
            params: { id },
        });
        return response.data;
    },

    getProcessByCode: async (code: string): Promise<ProcessResponseDTO> => {
        const response = await api.get<ProcessResponseDTO>('/apus/porCodigo', {
            params: { code },
        });
        return response.data;
    },

    createProcess: async (processDTO: ProcessRequestDTO): Promise<Process> => {
        const response = await api.post<Process>('/apus', processDTO);
        return response.data;
    },

    updateProcess: async (id: string, processDTO: ProcessRequestDTO): Promise<Process> => {
        const response = await api.put<Process>('/apus', processDTO, {
            params: { id },
        });
        return response.data;
    },

    updateProcessStatus: async (id: string, status: ProcessStatus): Promise<Process> => {
        const response = await api.patch<Process>(
            '/apus/estado',
            { status },
            { params: { id } }
        );
        return response.data;
    },

    deleteProcess: async (id: string): Promise<void> => {
        await api.delete('/apus', {
            params: { id },
        });
    },

    // ==========================================
    // SERVICIOS (APUs INDIVIDUALES DE UNA OBRA)
    // ==========================================
    getServicesByProcess: async (processId: string): Promise<ProcessService[]> => {
        const response = await api.get<ProcessService[]>('/apus/servicios', {
            params: { processId },
        });
        return response.data;
    },

    getServiceById: async (serviceId: string): Promise<ServiceResponseDTO> => {
        const response = await api.get<ServiceResponseDTO>('/apus/servicios/porId', {
            params: { serviceId },
        });
        return response.data;
    },

    createService: async (processId: string, serviceDTO: ServiceRequestDTO): Promise<ProcessService> => {
        const response = await api.post<ProcessService>('/apus/servicios', serviceDTO, {
            params: { processId },
        });
        return response.data;
    },

    updateService: async (serviceId: string, serviceDTO: ServiceRequestDTO): Promise<ProcessService> => {
        const response = await api.put<ProcessService>('/apus/servicios', serviceDTO, {
            params: { serviceId },
        });
        return response.data;
    },

    deleteService: async (serviceId: string): Promise<void> => {
        await api.delete('/apus/servicios', {
            params: { serviceId },
        });
    },
};