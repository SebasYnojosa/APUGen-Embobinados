import { useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { userService } from '../services/userService';
import { backupService, extractBlobErrorMessage } from '../services/backupService';
import RestoreBackupModal from '../components/RestoreBackupModal';
import { useAuth } from '../context/AuthContext';
import { useDialog } from '../context/DialogContext';
import type { AuthUser, UserRole } from '../types';

interface UserFormState {
    id: string;
    username: string;
    fullName: string;
    password: string;
    role: UserRole;
    mustChangePassword: boolean;
}

const INITIAL_FORM: UserFormState = {
    id: '',
    username: '',
    fullName: '',
    password: '',
    role: 'USER',
    mustChangePassword: true,
};

const getErrorMessage = (err: unknown, fallback: string): string => {
    if (isAxiosError<{ message?: string }>(err)) {
        return err.response?.data?.message || fallback;
    }
    return fallback;
};

const formatCreatedAt = (isoDate?: string): string => {
    if (!isoDate) return '—';
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) return '—';
    return parsed.toLocaleDateString('es-VE', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
    });
};

const getRoleLabel = (role: UserRole): string => {
    if (role === 'ADMIN') return 'Administrador';
    if (role === 'CATALOG_EDITOR') return 'Editor de Catálogos';
    return 'Usuario';
};

const getRoleBadgeClass = (role: UserRole): string => {
    if (role === 'ADMIN') return 'badge-primary';
    if (role === 'CATALOG_EDITOR') return 'badge-secondary';
    return 'badge-ghost';
};

export default function UserManager() {
    const { user: currentUser, updateUser } = useAuth();
    const { showConfirm } = useDialog();

    const [users, setUsers] = useState<AuthUser[]>([]);
    const [loading, setLoading] = useState<boolean>(true);
    const [downloadingBackup, setDownloadingBackup] = useState<boolean>(false);
    const [isRestoreModalOpen, setIsRestoreModalOpen] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);

    // Modal Crear / Editar usuario
    const [isUserModalOpen, setIsUserModalOpen] = useState<boolean>(false);
    const [isEditing, setIsEditing] = useState<boolean>(false);
    const [formState, setFormState] = useState<UserFormState>(INITIAL_FORM);
    const [modalError, setModalError] = useState<string | null>(null);
    const [submittingUser, setSubmittingUser] = useState<boolean>(false);

    // Modal Resetear contraseña
    const [resetTarget, setResetTarget] = useState<AuthUser | null>(null);
    const [resetPasswordValue, setResetPasswordValue] = useState<string>('');
    const [resetMustChange, setResetMustChange] = useState<boolean>(true);
    const [resetError, setResetError] = useState<string | null>(null);
    const [submittingReset, setSubmittingReset] = useState<boolean>(false);

    const fetchUsers = async () => {
        try {
            setLoading(true);
            setError(null);
            const data = await userService.getUsers();
            setUsers(data);
        } catch (err: unknown) {
            setError(getErrorMessage(err, 'Error al cargar los usuarios desde el servidor.'));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void fetchUsers();
    }, []);

    const openCreateModal = () => {
        setIsEditing(false);
        setFormState(INITIAL_FORM);
        setModalError(null);
        setIsUserModalOpen(true);
    };

    const openEditModal = (target: AuthUser) => {
        setIsEditing(true);
        setFormState({
            id: target.id,
            username: target.username,
            fullName: target.fullName,
            password: '',
            role: target.role,
            mustChangePassword: target.mustChangePassword,
        });
        setModalError(null);
        setIsUserModalOpen(true);
    };

    const closeUserModal = () => {
        setIsUserModalOpen(false);
        setModalError(null);
    };

    const handleUserSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setModalError(null);
        setError(null);
        setSuccessMessage(null);

        if (!isEditing && formState.password.length < 6) {
            setModalError('La contraseña temporal debe tener al menos 6 caracteres.');
            return;
        }

        try {
            setSubmittingUser(true);
            if (isEditing) {
                const updated = await userService.updateUser(formState.id, {
                    fullName: formState.fullName.trim(),
                    role: formState.role,
                });
                if (currentUser && updated.id === currentUser.id) {
                    updateUser(updated);
                }
                setSuccessMessage(`Usuario "${updated.username}" actualizado correctamente.`);
            } else {
                const created = await userService.createUser({
                    username: formState.username.trim(),
                    fullName: formState.fullName.trim(),
                    password: formState.password,
                    role: formState.role,
                    mustChangePassword: formState.mustChangePassword,
                });
                setSuccessMessage(`Usuario "${created.username}" creado exitosamente.`);
            }

            await fetchUsers();
            closeUserModal();
        } catch (err: unknown) {
            setModalError(getErrorMessage(err, 'No se pudo guardar el usuario.'));
        } finally {
            setSubmittingUser(false);
        }
    };

    const handleToggleStatus = async (target: AuthUser) => {
        const nextActive = !target.active;
        const actionLabel = nextActive ? 'activar' : 'desactivar';
        const confirmed = await showConfirm({
            title: nextActive ? 'Activar usuario' : 'Desactivar usuario',
            message: `¿Estás seguro de ${actionLabel} al usuario "${target.username}" (${target.fullName})?`,
            variant: nextActive ? 'info' : 'warning',
            confirmText: nextActive ? 'Activar' : 'Desactivar',
        });
        if (!confirmed) {
            return;
        }

        setError(null);
        setSuccessMessage(null);

        try {
            const updated = await userService.updateUserStatus(target.id, nextActive);
            setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
            setSuccessMessage(
                `Usuario "${updated.username}" ${nextActive ? 'activado' : 'desactivado'} correctamente.`
            );
        } catch (err: unknown) {
            setError(getErrorMessage(err, `No se pudo ${actionLabel} el usuario.`));
        }
    };

    const openResetModal = (target: AuthUser) => {
        setResetTarget(target);
        setResetPasswordValue('');
        setResetMustChange(true);
        setResetError(null);
    };

    const closeResetModal = () => {
        setResetTarget(null);
        setResetPasswordValue('');
        setResetError(null);
    };

    const handleResetPasswordSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!resetTarget) return;

        setResetError(null);
        setError(null);
        setSuccessMessage(null);

        if (resetPasswordValue.length < 6) {
            setResetError('La nueva contraseña debe tener al menos 6 caracteres.');
            return;
        }

        try {
            setSubmittingReset(true);
            const updated = await userService.resetPassword(resetTarget.id, {
                newPassword: resetPasswordValue,
                mustChangePassword: resetMustChange,
            });
            setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
            if (currentUser && updated.id === currentUser.id) {
                updateUser(updated);
            }
            setSuccessMessage(
                `Contraseña de "${updated.username}" restablecida correctamente.`
            );
            closeResetModal();
        } catch (err: unknown) {
            setResetError(getErrorMessage(err, 'No se pudo restablecer la contraseña.'));
        } finally {
            setSubmittingReset(false);
        }
    };

    const handleDownloadBackup = async () => {
        try {
            setDownloadingBackup(true);
            setError(null);
            setSuccessMessage(null);
            const result = await backupService.downloadDatabaseBackup();
            setSuccessMessage(`Respaldo "${result.filename}" descargado correctamente.`);
        } catch (err: unknown) {
            const msg = await extractBlobErrorMessage(
                err,
                'No se pudo generar el respaldo de la base de datos.'
            );
            setError(msg);
        } finally {
            setDownloadingBackup(false);
        }
    };

    return (
        <div className="p-4 sm:p-6 bg-base-100 rounded-box shadow max-w-7xl mx-auto border border-base-200">
            <div className="flex flex-col lg:flex-row lg:justify-between lg:items-center gap-3 mb-5 sm:mb-6">
                <div className="min-w-0">
                    <h1 className="text-xl sm:text-2xl font-bold">Gestión de Usuarios</h1>
                    <p className="text-sm text-base-content/70">
                        Administra las cuentas con acceso al sistema APU Gen y gestiona respaldos de la base de datos.
                    </p>
                </div>
                <div className="flex flex-wrap justify-center lg:justify-end items-center gap-2 w-full lg:w-auto shrink-0">
                    <button
                        type="button"
                        className="btn apu-btn-action btn-secondary btn-sm w-48"
                        onClick={handleDownloadBackup}
                        disabled={downloadingBackup}
                    >
                        {downloadingBackup ? (
                            <>
                                <span className="loading loading-spinner loading-xs" />
                                Generando respaldo...
                            </>
                        ) : (
                            'Descargar Respaldo BD'
                        )}
                    </button>
                    <button
                        type="button"
                        className="btn apu-btn-action btn-warning btn-sm w-48"
                        onClick={() => {
                            setError(null);
                            setSuccessMessage(null);
                            setIsRestoreModalOpen(true);
                        }}
                        disabled={downloadingBackup}
                    >
                        Restaurar Respaldo BD
                    </button>
                    <button
                        type="button"
                        className="btn apu-btn-action btn-primary btn-sm w-48"
                        onClick={openCreateModal}
                    >
                        + Nuevo Usuario
                    </button>
                </div>
            </div>

            {error && (
                <div className="alert alert-error mb-4 shadow-sm">
                    <span>{error}</span>
                </div>
            )}
            {successMessage && (
                <div className="alert alert-success mb-4 shadow-sm">
                    <span>{successMessage}</span>
                </div>
            )}

            {/* VISTA EN TARJETAS (< lg) */}
            <div className="lg:hidden space-y-3">
                {loading ? (
                    <div className="text-center py-8 text-base-content/70">Cargando usuarios...</div>
                ) : users.length === 0 ? (
                    <div className="text-center py-8 text-base-content/70">No hay usuarios registrados.</div>
                ) : (
                    users.map((u) => {
                        const isSelf = currentUser?.id === u.id;
                        return (
                            <article
                                key={u.id}
                                className="p-4 rounded-box bg-base-200/40 border border-base-300 space-y-2.5"
                            >
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                                        <span className="font-bold text-base break-all">{u.username}</span>
                                        {isSelf && (
                                            <span className="badge badge-xs badge-info badge-outline">
                                                Tú
                                            </span>
                                        )}
                                    </div>
                                    <span
                                        className={`badge badge-sm shrink-0 ${getRoleBadgeClass(u.role)}`}
                                    >
                                        {getRoleLabel(u.role)}
                                    </span>
                                </div>

                                <p className="text-sm font-medium break-words">{u.fullName}</p>

                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                        className={`badge badge-sm ${
                                            u.active
                                                ? 'badge-success badge-outline'
                                                : 'badge-error badge-outline'
                                        }`}
                                    >
                                        {u.active ? 'Activo' : 'Inactivo'}
                                    </span>
                                    {u.mustChangePassword && (
                                        <span className="badge badge-sm badge-warning badge-outline">
                                            Cambio pendiente
                                        </span>
                                    )}
                                </div>

                                <div className="pt-2 border-t border-base-300/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                                    <span className="text-xs text-base-content/70 tabular-nums">
                                        <span className="font-semibold">Creado:</span> {formatCreatedAt(u.createdAt)}
                                    </span>
                                    <div className="flex flex-wrap items-center justify-center sm:justify-end gap-1.5">
                                        <button
                                            type="button"
                                            className="btn apu-btn-table btn-warning w-28"
                                            onClick={() => openEditModal(u)}
                                        >
                                            Editar
                                        </button>
                                        <button
                                            type="button"
                                            className="btn apu-btn-table btn-info w-28"
                                            onClick={() => openResetModal(u)}
                                        >
                                            Resetear clave
                                        </button>
                                        <button
                                            type="button"
                                            className={`btn apu-btn-table w-28 ${
                                                u.active ? 'btn-error' : 'btn-success'
                                            }`}
                                            disabled={isSelf}
                                            title={
                                                isSelf
                                                    ? 'No puedes desactivar tu propia cuenta'
                                                    : undefined
                                            }
                                            onClick={() => handleToggleStatus(u)}
                                        >
                                            {u.active ? 'Desactivar' : 'Activar'}
                                        </button>
                                    </div>
                                </div>
                            </article>
                        );
                    })
                )}
            </div>

            {/* VISTA EN TABLA (lg+) */}
            <div className="hidden lg:block overflow-x-auto">
                <table className="table table-zebra table-sm w-full [&_th]:px-2.5 [&_td]:px-2.5">
                    <thead>
                        <tr>
                            <th className="text-center whitespace-nowrap">Usuario</th>
                            <th className="text-center whitespace-nowrap">Nombre Completo</th>
                            <th className="text-center whitespace-nowrap">Rol</th>
                            <th className="text-center whitespace-nowrap">Estado</th>
                            <th className="text-center whitespace-nowrap">Creado</th>
                            <th className="text-center whitespace-nowrap">Acciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? (
                            <tr>
                                <td colSpan={6} className="text-center py-6">
                                    Cargando usuarios...
                                </td>
                            </tr>
                        ) : users.length === 0 ? (
                            <tr>
                                <td colSpan={6} className="text-center py-6">
                                    No hay usuarios registrados.
                                </td>
                            </tr>
                        ) : (
                            users.map((u) => {
                                const isSelf = currentUser?.id === u.id;
                                return (
                                    <tr key={u.id}>
                                        <td className="font-semibold">
                                            <div className="flex items-center gap-2">
                                                <span>{u.username}</span>
                                                {isSelf && (
                                                    <span className="badge badge-xs badge-info badge-outline">
                                                        Tú
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="break-words">{u.fullName}</td>
                                        <td>
                                            <span
                                                className={`badge badge-sm ${getRoleBadgeClass(u.role)}`}
                                            >
                                                {getRoleLabel(u.role)}
                                            </span>
                                        </td>
                                        <td>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span
                                                    className={`badge badge-sm ${
                                                        u.active
                                                            ? 'badge-success badge-outline'
                                                            : 'badge-error badge-outline'
                                                    }`}
                                                >
                                                    {u.active ? 'Activo' : 'Inactivo'}
                                                </span>
                                                {u.mustChangePassword && (
                                                    <span className="badge badge-sm badge-warning badge-outline">
                                                        Cambio pendiente
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="text-xs text-base-content/70 whitespace-nowrap tabular-nums">
                                            {formatCreatedAt(u.createdAt)}
                                        </td>
                                        <td className="whitespace-nowrap">
                                            <div className="flex items-center justify-center gap-1.5">
                                                <button
                                                    type="button"
                                                    className="btn apu-btn-table btn-warning w-28"
                                                    onClick={() => openEditModal(u)}
                                                >
                                                    Editar
                                                </button>
                                                <button
                                                    type="button"
                                                    className="btn apu-btn-table btn-info w-28"
                                                    onClick={() => openResetModal(u)}
                                                >
                                                    Resetear clave
                                                </button>
                                                <button
                                                    type="button"
                                                    className={`btn apu-btn-table w-28 ${
                                                        u.active ? 'btn-error' : 'btn-success'
                                                    }`}
                                                    disabled={isSelf}
                                                    title={
                                                        isSelf
                                                            ? 'No puedes desactivar tu propia cuenta'
                                                            : undefined
                                                    }
                                                    onClick={() => handleToggleStatus(u)}
                                                >
                                                    {u.active ? 'Desactivar' : 'Activar'}
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

            {/* MODAL CREAR / EDITAR USUARIO */}
            {isUserModalOpen && (
                <div className="modal modal-open" role="dialog" aria-modal="true">
                    <div className="modal-box w-11/12 max-w-md max-h-[90vh] overflow-y-auto">
                        <h3 className="font-bold text-lg mb-4">
                            {isEditing ? 'Editar Usuario' : 'Registrar Nuevo Usuario'}
                        </h3>

                        {modalError && (
                            <div className="alert alert-error py-2 mb-4 text-sm shadow-sm">
                                <span>{modalError}</span>
                            </div>
                        )}

                        <form onSubmit={handleUserSubmit} className="flex flex-col gap-4">
                            <div className="form-control">
                                <label className="label" htmlFor="user-username">
                                    <span className="label-text font-medium">Usuario*</span>
                                </label>
                                <input
                                    id="user-username"
                                    type="text"
                                    value={formState.username}
                                    onChange={(e) =>
                                        setFormState((prev) => ({
                                            ...prev,
                                            username: e.target.value,
                                        }))
                                    }
                                    placeholder="ej. jperez"
                                    className="input input-bordered w-full"
                                    required
                                    disabled={isEditing || submittingUser}
                                />
                            </div>

                            <div className="form-control">
                                <label className="label" htmlFor="user-fullname">
                                    <span className="label-text font-medium">
                                        Nombre completo*
                                    </span>
                                </label>
                                <input
                                    id="user-fullname"
                                    type="text"
                                    value={formState.fullName}
                                    onChange={(e) =>
                                        setFormState((prev) => ({
                                            ...prev,
                                            fullName: e.target.value,
                                        }))
                                    }
                                    placeholder="ej. Juan Pérez"
                                    className="input input-bordered w-full"
                                    required
                                    disabled={submittingUser}
                                />
                            </div>

                            <div className="form-control">
                                <label className="label" htmlFor="user-role">
                                    <span className="label-text font-medium">Rol*</span>
                                </label>
                                <select
                                    id="user-role"
                                    value={formState.role}
                                    onChange={(e) =>
                                        setFormState((prev) => ({
                                            ...prev,
                                            role: e.target.value as UserRole,
                                        }))
                                    }
                                    className="select select-bordered w-full"
                                    disabled={submittingUser}
                                >
                                    <option value="USER">Usuario estándar</option>
                                    <option value="CATALOG_EDITOR">Editor de Catálogos (solo catálogos)</option>
                                    <option value="ADMIN">Administrador</option>
                                </select>
                            </div>

                            {!isEditing && (
                                <>
                                    <div className="form-control">
                                        <label className="label" htmlFor="user-password">
                                            <span className="label-text font-medium">
                                                Contraseña temporal*
                                            </span>
                                        </label>
                                        <input
                                            id="user-password"
                                            type="password"
                                            value={formState.password}
                                            onChange={(e) =>
                                                setFormState((prev) => ({
                                                    ...prev,
                                                    password: e.target.value,
                                                }))
                                            }
                                            placeholder="Mínimo 6 caracteres"
                                            className="input input-bordered w-full"
                                            minLength={6}
                                            required
                                            disabled={submittingUser}
                                        />
                                    </div>

                                    <label className="label cursor-pointer justify-start gap-3 whitespace-normal">
                                        <input
                                            type="checkbox"
                                            className="checkbox checkbox-primary checkbox-sm shrink-0"
                                            checked={formState.mustChangePassword}
                                            onChange={(e) =>
                                                setFormState((prev) => ({
                                                    ...prev,
                                                    mustChangePassword: e.target.checked,
                                                }))
                                            }
                                            disabled={submittingUser}
                                        />
                                        <span className="label-text text-sm">
                                            Exigir cambio de contraseña en el primer ingreso
                                        </span>
                                    </label>
                                </>
                            )}

                            <div className="modal-action flex-wrap justify-center sm:justify-end gap-2 mt-2">
                                <button
                                    type="button"
                                    className="btn apu-btn-action btn-neutral w-36"
                                    onClick={closeUserModal}
                                    disabled={submittingUser}
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    className="btn apu-btn-action btn-primary w-36"
                                    disabled={submittingUser}
                                >
                                    {submittingUser ? (
                                        <>
                                            <span className="loading loading-spinner loading-xs" />
                                            Guardando...
                                        </>
                                    ) : isEditing ? (
                                        'Actualizar'
                                    ) : (
                                        'Crear usuario'
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                    <div className="modal-backdrop" onClick={closeUserModal} />
                </div>
            )}

            {/* MODAL RESETEAR CONTRASEÑA */}
            {resetTarget && (
                <div className="modal modal-open" role="dialog" aria-modal="true">
                    <div className="modal-box w-11/12 max-w-md max-h-[90vh] overflow-y-auto">
                        <h3 className="font-bold text-lg mb-1">Resetear contraseña</h3>
                        <p className="text-sm text-base-content/70 mb-4 break-words">
                            Establece una nueva contraseña para{' '}
                            <span className="font-semibold">{resetTarget.fullName}</span> (
                            <code>{resetTarget.username}</code>).
                        </p>

                        {resetError && (
                            <div className="alert alert-error py-2 mb-4 text-sm shadow-sm">
                                <span>{resetError}</span>
                            </div>
                        )}

                        <form
                            onSubmit={handleResetPasswordSubmit}
                            className="flex flex-col gap-4"
                        >
                            <div className="form-control">
                                <label className="label" htmlFor="reset-new-password">
                                    <span className="label-text font-medium">
                                        Nueva contraseña temporal*
                                    </span>
                                </label>
                                <input
                                    id="reset-new-password"
                                    type="password"
                                    value={resetPasswordValue}
                                    onChange={(e) => setResetPasswordValue(e.target.value)}
                                    placeholder="Mínimo 6 caracteres"
                                    className="input input-bordered w-full"
                                    minLength={6}
                                    required
                                    autoFocus
                                    disabled={submittingReset}
                                />
                            </div>

                            <label className="label cursor-pointer justify-start gap-3 whitespace-normal">
                                <input
                                    type="checkbox"
                                    className="checkbox checkbox-primary checkbox-sm shrink-0"
                                    checked={resetMustChange}
                                    onChange={(e) => setResetMustChange(e.target.checked)}
                                    disabled={submittingReset}
                                />
                                <span className="label-text text-sm">
                                    Exigir cambio de contraseña al iniciar sesión
                                </span>
                            </label>

                            <div className="modal-action flex-wrap justify-center sm:justify-end gap-2 mt-2">
                                <button
                                    type="button"
                                    className="btn apu-btn-action btn-neutral w-44"
                                    onClick={closeResetModal}
                                    disabled={submittingReset}
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    className="btn apu-btn-action btn-info w-44"
                                    disabled={submittingReset}
                                >
                                    {submittingReset ? (
                                        <>
                                            <span className="loading loading-spinner loading-xs" />
                                            Actualizando...
                                        </>
                                    ) : (
                                        'Restablecer contraseña'
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                    <div className="modal-backdrop" onClick={closeResetModal} />
                </div>
            )}

            <RestoreBackupModal
                isOpen={isRestoreModalOpen}
                onClose={() => setIsRestoreModalOpen(false)}
                onSuccess={(result) => {
                    setError(null);
                    setSuccessMessage(result.message);
                    void fetchUsers();
                }}
            />
        </div>
    );
}
