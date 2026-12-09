import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
    AUTH_TOKEN_KEY,
    AUTH_UNAUTHORIZED_EVENT,
    SERVER_RECONNECTED_EVENT,
} from '../services/api';
import { authService } from '../services/authService';
import type { AuthUser, LoginRequest } from '../types';

interface AuthContextValue {
    user: AuthUser | null;
    isAuthenticated: boolean;
    isAdmin: boolean;
    isCatalogEditor: boolean;
    canManageProcesses: boolean;
    isLoading: boolean;
    login: (credentials: LoginRequest) => Promise<AuthUser>;
    logout: () => void;
    updateUser: (updatedUser: AuthUser) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<AuthUser | null>(null);
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const pendingSessionRetryRef = useRef<boolean>(false);

    const verifySession = useCallback(async () => {
        const token = authService.getStoredToken();
        if (!token) {
            pendingSessionRetryRef.current = false;
            setUser(null);
            setIsLoading(false);
            return;
        }

        try {
            const currentUser = await authService.getCurrentUser();
            pendingSessionRetryRef.current = false;
            setUser(currentUser);
            setIsLoading(false);
        } catch (err: unknown) {
            const status =
                err && typeof err === 'object' && 'response' in err
                    ? (err as { response?: { status?: number } }).response?.status
                    : undefined;

            if (status === 401 || status === 403) {
                pendingSessionRetryRef.current = false;
                authService.clearToken();
                setUser(null);
                setIsLoading(false);
                return;
            }

            if (!status || status === 502 || status === 503 || status === 504) {
                // Si el servidor estaba dormido o sin conexión, no cerrar la sesión:
                // se reintentará automáticamente al recuperarse la conexión.
                pendingSessionRetryRef.current = true;
                return;
            }

            pendingSessionRetryRef.current = false;
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        void verifySession();
    }, [verifySession]);

    useEffect(() => {
        const handleUnauthorized = () => {
            pendingSessionRetryRef.current = false;
            authService.clearToken();
            setUser(null);
            setIsLoading(false);
        };

        const handleServerReconnected = () => {
            if (pendingSessionRetryRef.current) {
                void verifySession();
            }
        };

        const handleStorageChange = (event: StorageEvent) => {
            if (event.key !== AUTH_TOKEN_KEY) return;
            if (!event.newValue) {
                pendingSessionRetryRef.current = false;
                setUser(null);
            } else {
                setIsLoading(true);
                void verifySession();
            }
        };

        window.addEventListener(AUTH_UNAUTHORIZED_EVENT, handleUnauthorized);
        window.addEventListener(SERVER_RECONNECTED_EVENT, handleServerReconnected);
        window.addEventListener('storage', handleStorageChange);

        return () => {
            window.removeEventListener(AUTH_UNAUTHORIZED_EVENT, handleUnauthorized);
            window.removeEventListener(SERVER_RECONNECTED_EVENT, handleServerReconnected);
            window.removeEventListener('storage', handleStorageChange);
        };
    }, [verifySession]);

    const login = useCallback(async (credentials: LoginRequest): Promise<AuthUser> => {
        const response = await authService.login(credentials);
        authService.saveToken(response.token);
        setUser(response.user);
        return response.user;
    }, []);

    const logout = useCallback(() => {
        authService.clearToken();
        setUser(null);
    }, []);

    const updateUser = useCallback((updatedUser: AuthUser) => {
        setUser(updatedUser);
    }, []);

    const value: AuthContextValue = {
        user,
        isAuthenticated: Boolean(user),
        isAdmin: user?.role === 'ADMIN',
        isCatalogEditor: user?.role === 'CATALOG_EDITOR',
        canManageProcesses: user?.role === 'ADMIN' || user?.role === 'USER',
        isLoading,
        login,
        logout,
        updateUser,
    };

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error('useAuth debe utilizarse dentro de un AuthProvider.');
    }
    return context;
}
