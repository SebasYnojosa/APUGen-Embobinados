import { useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import {
    backupService,
    extractBlobErrorMessage,
    type RestoreBackupResult,
} from '../services/backupService';

interface RestoreBackupModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess?: (result: RestoreBackupResult) => void;
}

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024;

const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export default function RestoreBackupModal({
    isOpen,
    onClose,
    onSuccess,
}: RestoreBackupModalProps) {
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [downloadingPreBackup, setDownloadingPreBackup] = useState(false);
    const [preBackupNotice, setPreBackupNotice] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    if (!isOpen) return null;

    const resetForm = () => {
        setSelectedFile(null);
        setPassword('');
        setError(null);
        setPreBackupNotice(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    const handleClose = () => {
        if (submitting) return;
        resetForm();
        onClose();
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setError(null);
        const file = e.target.files?.[0] ?? null;
        if (!file) {
            setSelectedFile(null);
            return;
        }
        if (!file.name.toLowerCase().endsWith('.sql')) {
            setSelectedFile(null);
            setError('Solo se permiten archivos de respaldo con extensión .sql.');
            e.target.value = '';
            return;
        }
        if (file.size === 0) {
            setSelectedFile(null);
            setError('El archivo seleccionado está vacío.');
            e.target.value = '';
            return;
        }
        if (file.size > MAX_FILE_SIZE_BYTES) {
            setSelectedFile(null);
            setError('El archivo excede el tamaño máximo permitido (50 MB).');
            e.target.value = '';
            return;
        }
        setSelectedFile(file);
    };

    const handleDownloadCurrentBackup = async () => {
        if (downloadingPreBackup || submitting) return;
        setError(null);
        setPreBackupNotice(null);
        try {
            setDownloadingPreBackup(true);
            const result = await backupService.downloadDatabaseBackup();
            setPreBackupNotice(`Respaldo de seguridad "${result.filename}" descargado.`);
        } catch (err: unknown) {
            const msg = await extractBlobErrorMessage(
                err,
                'No se pudo descargar el respaldo actual.'
            );
            setError(msg);
        } finally {
            setDownloadingPreBackup(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        if (!selectedFile) {
            setError('Debes seleccionar un archivo de respaldo (.sql).');
            return;
        }

        if (!password.trim()) {
            setError('Debes ingresar tu contraseña de administrador para confirmar.');
            return;
        }

        try {
            setSubmitting(true);
            const result = await backupService.restoreDatabaseBackup(selectedFile, password);
            resetForm();
            onSuccess?.(result);
            onClose();
        } catch (err: unknown) {
            if (isAxiosError<{ message?: string }>(err)) {
                setError(
                    err.response?.data?.message ||
                        'No se pudo restaurar la base de datos. Verifica el archivo SQL y tu contraseña.'
                );
            } else {
                setError('Ocurrió un error inesperado al restaurar la base de datos.');
            }
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="modal modal-open" role="dialog" aria-modal="true">
            <div className="modal-box w-11/12 max-w-lg max-h-[90vh] overflow-y-auto">
                <h3 className="font-bold text-lg mb-2">Restaurar Base de Datos</h3>

                <div className="alert alert-warning py-3 mb-4 text-sm flex flex-col items-start gap-2">
                    <p>
                        <strong>Acción destructiva:</strong> Esta operación sobrescribirá los datos
                        actuales del sistema con el contenido del archivo <code>.sql</code>{' '}
                        seleccionado. Si ocurre algún error durante la restauración, los cambios se
                        revertirán automáticamente.
                    </p>
                    <button
                        type="button"
                        className="btn apu-btn-action btn-xs btn-secondary"
                        onClick={handleDownloadCurrentBackup}
                        disabled={downloadingPreBackup || submitting}
                    >
                        {downloadingPreBackup ? (
                            <>
                                <span className="loading loading-spinner loading-xs" />
                                Descargando respaldo actual...
                            </>
                        ) : (
                            'Descargar respaldo actual primero'
                        )}
                    </button>
                </div>

                {preBackupNotice && (
                    <div className="alert alert-success py-2.5 mb-4 text-sm">
                        <span>{preBackupNotice}</span>
                    </div>
                )}

                {error && (
                    <div className="alert alert-error py-2.5 mb-4 text-sm">
                        <span>{error}</span>
                    </div>
                )}

                <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                    <div className="form-control">
                        <label className="label" htmlFor="restore-backup-file">
                            <span className="label-text font-medium">Archivo de respaldo (.sql)*</span>
                        </label>
                        <input
                            ref={fileInputRef}
                            id="restore-backup-file"
                            type="file"
                            accept=".sql,application/sql,text/plain"
                            onChange={handleFileChange}
                            className="file-input file-input-bordered w-full"
                            disabled={submitting}
                            required
                        />
                        {selectedFile ? (
                            <label className="label">
                                <span className="label-text-alt text-base-content/80">
                                    Archivo seleccionado: <strong>{selectedFile.name}</strong> (
                                    {formatFileSize(selectedFile.size)})
                                </span>
                            </label>
                        ) : (
                            <label className="label">
                                <span className="label-text-alt text-base-content/60">
                                    Tamaño máximo: 50 MB.
                                </span>
                            </label>
                        )}
                    </div>

                    <div className="form-control">
                        <label className="label" htmlFor="restore-admin-password">
                            <span className="label-text font-medium">
                                Contraseña de administrador*
                            </span>
                        </label>
                        <input
                            id="restore-admin-password"
                            type="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            className="input input-bordered w-full"
                            placeholder="Confirma tu contraseña actual"
                            autoComplete="current-password"
                            disabled={submitting}
                            required
                        />
                        <label className="label">
                            <span className="label-text-alt text-base-content/60">
                                Requerida para confirmar la restauración.
                            </span>
                        </label>
                    </div>

                    <div className="modal-action flex-wrap justify-center sm:justify-end gap-2 mt-2">
                        <button
                            type="button"
                            className="btn apu-btn-action btn-neutral w-44"
                            onClick={handleClose}
                            disabled={submitting}
                        >
                            Cancelar
                        </button>
                        <button
                            type="submit"
                            className="btn apu-btn-action btn-error w-44"
                            disabled={submitting || !selectedFile || !password.trim()}
                        >
                            {submitting ? (
                                <>
                                    <span className="loading loading-spinner loading-xs" />
                                    Restaurando...
                                </>
                            ) : (
                                'Restaurar BD'
                            )}
                        </button>
                    </div>
                </form>
            </div>
            <div className="modal-backdrop" onClick={handleClose} />
        </div>
    );
}
