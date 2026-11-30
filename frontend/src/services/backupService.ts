import { isAxiosError } from 'axios';
import api from './api';

export interface BackupDownloadResult {
    filename: string;
    method: string;
}

export interface RestoreBackupResult {
    message: string;
    method: string;
    statementsExecuted: number;
    restoredAt: string;
}

const extractFilename = (contentDisposition?: string): string => {
    if (contentDisposition) {
        const utf8Match = contentDisposition.match(/filename\*=UTF-8''([^;\n]+)/i);
        if (utf8Match?.[1]) {
            return decodeURIComponent(utf8Match[1].replace(/["']/g, '').trim());
        }
        const standardMatch = contentDisposition.match(/filename="?([^";\n]+)"?/i);
        if (standardMatch?.[1]) {
            return standardMatch[1].trim();
        }
    }
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    return `apugen_backup_${stamp}.sql`;
};

export const extractBlobErrorMessage = async (error: unknown, fallback: string): Promise<string> => {
    if (isAxiosError(error)) {
        const data = error.response?.data;
        if (data instanceof Blob) {
            try {
                const text = await data.text();
                const parsed = JSON.parse(text) as { message?: string };
                if (parsed?.message) return parsed.message;
            } catch {
                // La respuesta de error no era JSON válido
            }
        } else if (data && typeof data === 'object' && 'message' in data) {
            const msg = (data as { message?: string }).message;
            if (msg) return msg;
        }
    }
    return fallback;
};

export const backupService = {
    downloadDatabaseBackup: async (): Promise<BackupDownloadResult> => {
        const response = await api.get<Blob>('/admin/backup', {
            responseType: 'blob',
            timeout: 120000,
        });

        const contentDisposition = response.headers['content-disposition'] as string | undefined;
        const method = (response.headers['x-backup-method'] as string | undefined) || 'sql';
        const filename = extractFilename(contentDisposition);

        const blob = new Blob([response.data], { type: 'application/sql;charset=utf-8' });
        const objectUrl = window.URL.createObjectURL(blob);
        try {
            const link = document.createElement('a');
            link.href = objectUrl;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            link.remove();
        } finally {
            window.URL.revokeObjectURL(objectUrl);
        }

        return { filename, method };
    },

    restoreDatabaseBackup: async (file: File, password: string): Promise<RestoreBackupResult> => {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('password', password);

        const response = await api.post<RestoreBackupResult>('/admin/backup/restore', formData, {
            headers: {
                'Content-Type': 'multipart/form-data',
            },
            timeout: 180000,
        });

        return response.data;
    },
};
