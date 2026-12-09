import axios from 'axios';

export const AUTH_TOKEN_KEY = 'apu_gen_token';
export const AUTH_UNAUTHORIZED_EVENT = 'apu-auth-unauthorized';
export const SERVER_RECONNECTED_EVENT = 'apu-server-reconnected';

const resolveApiBaseUrl = (): string => {
    const raw = import.meta.env.VITE_API_URL?.trim();
    if (!raw) {
        return 'http://localhost:8080/api';
    }
    const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const clean = withProtocol.replace(/\/+$/, '');
    return clean.endsWith('/api') ? clean : `${clean}/api`;
};

const apiBaseUrl = resolveApiBaseUrl();

const api = axios.create({
    baseURL: apiBaseUrl,
    headers: {
        'Content-Type': 'application/json',
    },
});

const SLOW_REQUEST_DELAY_MS = 2500;
const HEALTH_CHECK_TIMEOUT_MS = 10000;
const HEALTH_RETRY_DELAY_MS = 2500;
const FOCUS_DEDUPE_MS = 200;
const REQUEST_TRACKING_ID = Symbol('apuRequestTrackingId');

interface TrackableRequestConfig {
    [REQUEST_TRACKING_ID]?: number;
}

let nextRequestId = 1;
const pendingTimers = new Map<number, number>();
const slowRequestIds = new Set<number>();
const waitingListeners = new Set<() => void>();

// Arranca bloqueado desde el milisegundo 0 hasta confirmar respuesta del servidor
let isHealthBlocking = typeof window !== 'undefined';
let isWaitingSnapshot = isHealthBlocking;
let healthCheckInFlight: Promise<boolean> | null = null;
let healthRetryTimer: number | null = null;
let lastHealthSuccessAt = 0;

const notifyServerWaitingChange = () => {
    const nextWaiting = isHealthBlocking || slowRequestIds.size > 0;
    if (nextWaiting !== isWaitingSnapshot) {
        isWaitingSnapshot = nextWaiting;
        waitingListeners.forEach((listener) => listener());
    }
};

const clearHealthRetryTimer = () => {
    if (healthRetryTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(healthRetryTimer);
        healthRetryTimer = null;
    }
};

const scheduleHealthRetry = () => {
    if (typeof window === 'undefined' || healthRetryTimer !== null) return;
    healthRetryTimer = window.setTimeout(() => {
        healthRetryTimer = null;
        void checkServerConnection({ force: true });
    }, HEALTH_RETRY_DELAY_MS);
};

export const checkServerConnection = (options?: { force?: boolean }): Promise<boolean> => {
    if (typeof window === 'undefined') {
        return Promise.resolve(true);
    }

    if (healthCheckInFlight) {
        return healthCheckInFlight;
    }

    const force = options?.force ?? false;
    if (!force && !isHealthBlocking && performance.now() - lastHealthSuccessAt < FOCUS_DEDUPE_MS) {
        return Promise.resolve(true);
    }

    clearHealthRetryTimer();

    // Bloquea desde el milisegundo 0 antes de lanzar la petición al backend
    isHealthBlocking = true;
    notifyServerWaitingChange();

    const runCheck = async (): Promise<boolean> => {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            scheduleHealthRetry();
            return false;
        }

        try {
            const response = await axios.get(`${apiBaseUrl}/health`, {
                timeout: HEALTH_CHECK_TIMEOUT_MS,
                params: { _t: Date.now() },
            });

            if (response.status >= 200 && response.status < 300) {
                isHealthBlocking = false;
                lastHealthSuccessAt = performance.now();
                clearHealthRetryTimer();
                notifyServerWaitingChange();
                window.dispatchEvent(new Event(SERVER_RECONNECTED_EVENT));
                return true;
            }
        } catch {
            // El servidor sigue dormido o sin conexión; mantener bloqueo y reintentar
        }

        isHealthBlocking = true;
        notifyServerWaitingChange();
        scheduleHealthRetry();
        return false;
    };

    healthCheckInFlight = runCheck().finally(() => {
        healthCheckInFlight = null;
    });

    return healthCheckInFlight;
};

export const startServerConnectionMonitor = (): (() => void) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
        return () => {};
    }

    const handleFocus = () => {
        void checkServerConnection();
    };

    const handleVisibilityChange = () => {
        if (document.visibilityState === 'visible') {
            void checkServerConnection();
        }
    };

    const handleOnline = () => {
        void checkServerConnection({ force: true });
    };

    const handleOffline = () => {
        isHealthBlocking = true;
        notifyServerWaitingChange();
        scheduleHealthRetry();
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    void checkServerConnection({ force: true });

    return () => {
        window.removeEventListener('focus', handleFocus);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
        clearHealthRetryTimer();
    };
};

const beginRequestTracking = (config?: unknown) => {
    if (!config || typeof config !== 'object' || typeof window === 'undefined') return;
    const trackable = config as TrackableRequestConfig;
    if (trackable[REQUEST_TRACKING_ID] !== undefined) return;

    const id = nextRequestId++;
    trackable[REQUEST_TRACKING_ID] = id;

    const timer = window.setTimeout(() => {
        pendingTimers.delete(id);
        slowRequestIds.add(id);
        notifyServerWaitingChange();
    }, SLOW_REQUEST_DELAY_MS);

    pendingTimers.set(id, timer);
};

const endRequestTracking = (config?: unknown) => {
    if (!config || typeof config !== 'object' || typeof window === 'undefined') return;
    const trackable = config as TrackableRequestConfig;
    const id = trackable[REQUEST_TRACKING_ID];
    if (id === undefined) return;

    delete trackable[REQUEST_TRACKING_ID];
    const timer = pendingTimers.get(id);
    if (timer !== undefined) {
        window.clearTimeout(timer);
        pendingTimers.delete(id);
    }

    if (slowRequestIds.delete(id)) {
        notifyServerWaitingChange();
    }
};

export const subscribeServerWaiting = (listener: () => void): (() => void) => {
    waitingListeners.add(listener);
    return () => {
        waitingListeners.delete(listener);
    };
};

export const getServerWaitingSnapshot = (): boolean => isWaitingSnapshot;

// Adjunta automáticamente el token JWT en cada petición saliente y monitorea respuestas lentas
api.interceptors.request.use(
    (config) => {
        const token = localStorage.getItem(AUTH_TOKEN_KEY);
        if (token) {
            config.headers = config.headers ?? {};
            config.headers.Authorization = `Bearer ${token}`;
        }
        beginRequestTracking(config);
        return config;
    },
    (error) => {
        endRequestTracking(error?.config);
        return Promise.reject(error);
    }
);

// Intercepta respuestas 401 (sesión vencida o inválida) y caídas temporales del servidor
api.interceptors.response.use(
    (response) => {
        endRequestTracking(response.config);
        return response;
    },
    (error) => {
        endRequestTracking(error?.config);

        const status = error.response?.status;
        const requestUrl: string = error.config?.url || '';

        if (!axios.isCancel(error) && (!error.response || status === 502 || status === 503 || status === 504)) {
            void checkServerConnection({ force: true });
        }

        if (status === 401 && !requestUrl.includes('/auth/login')) {
            localStorage.removeItem(AUTH_TOKEN_KEY);
            window.dispatchEvent(new Event(AUTH_UNAUTHORIZED_EVENT));
        }

        if (error.response && error.response.data) {
            console.error('Error del backend:', error.response.data.message);
        }
        return Promise.reject(error);
    }
);

export default api;