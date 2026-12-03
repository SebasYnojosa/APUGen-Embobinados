import axios from 'axios';

export const AUTH_TOKEN_KEY = 'apu_gen_token';
export const AUTH_UNAUTHORIZED_EVENT = 'apu-auth-unauthorized';

const resolveApiBaseUrl = (): string => {
    const raw = import.meta.env.VITE_API_URL?.trim();
    if (!raw) {
        return 'http://localhost:8080/api';
    }
    const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const clean = withProtocol.replace(/\/+$/, '');
    return clean.endsWith('/api') ? clean : `${clean}/api`;
};

const api = axios.create({
    baseURL: resolveApiBaseUrl(),
    headers: {
        'Content-Type': 'application/json',
    },
});

const SLOW_REQUEST_DELAY_MS = 2500;
const REQUEST_TRACKING_ID = Symbol('apuRequestTrackingId');

interface TrackableRequestConfig {
    [REQUEST_TRACKING_ID]?: number;
}

let nextRequestId = 1;
const pendingTimers = new Map<number, number>();
const slowRequestIds = new Set<number>();
const waitingListeners = new Set<() => void>();
let isWaitingSnapshot = false;

const notifyServerWaitingChange = () => {
    const nextWaiting = slowRequestIds.size > 0;
    if (nextWaiting !== isWaitingSnapshot) {
        isWaitingSnapshot = nextWaiting;
        waitingListeners.forEach((listener) => listener());
    }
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

// Intercepta respuestas 401 (sesión vencida o inválida) para forzar cierre de sesión
api.interceptors.response.use(
    (response) => {
        endRequestTracking(response.config);
        return response;
    },
    (error) => {
        endRequestTracking(error?.config);

        const status = error.response?.status;
        const requestUrl: string = error.config?.url || '';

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