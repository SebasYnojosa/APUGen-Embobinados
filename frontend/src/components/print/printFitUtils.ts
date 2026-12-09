// Utilidad para ajustar automáticamente cada hoja de APU a una sola página Carta
// (215.9mm x 279.4mm con márgenes @page de 9mm -> área útil: 197.9mm x 261.4mm).
// Se deja un margen de seguridad (~11.4mm) para absorber diferencias de métricas
// tipográficas entre pantalla y motor de impresión/PDF y evitar páginas en blanco extra.

const TARGET_PAGE_HEIGHT_MM = 250;
const FALLBACK_PX_PER_MM = 96 / 25.4;
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 1;
const RECENT_FIT_WINDOW_MS = 1000;

let lastFitTimestamp = 0;
let activeListenerCount = 0;

function measureMmToPx(mm: number): number {
    if (typeof document === 'undefined' || !document.body) {
        return mm * FALLBACK_PX_PER_MM;
    }

    const probe = document.createElement('div');
    probe.style.position = 'fixed';
    probe.style.top = '0';
    probe.style.left = '-10000px';
    probe.style.width = '0';
    probe.style.height = `${mm}mm`;
    probe.style.visibility = 'hidden';
    probe.style.pointerEvents = 'none';
    document.body.appendChild(probe);

    const measured = probe.getBoundingClientRect().height;
    document.body.removeChild(probe);

    return measured > 0 ? measured : mm * FALLBACK_PX_PER_MM;
}

function findHiddenContainer(element: HTMLElement): HTMLElement | null {
    let current: HTMLElement | null = element;
    let hiddenAncestor: HTMLElement | null = null;

    while (current && current !== document.body && current !== document.documentElement) {
        if (window.getComputedStyle(current).display === 'none') {
            hiddenAncestor = current;
        }
        current = current.parentElement;
    }

    return hiddenAncestor;
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function fitSingleApuPage(section: HTMLElement, maxHeightPx: number): void {
    const inner = section.querySelector<HTMLElement>('[data-apu-fit-inner="true"]');
    if (!inner) return;

    section.classList.remove('apu-print-compact');
    inner.style.removeProperty('zoom');

    let height = section.getBoundingClientRect().height;
    if (height <= 0 || height <= maxHeightPx) {
        return;
    }

    // Paso 1: compactar únicamente espacios verticales fijos (logo y separación entre tablas)
    // antes de reducir el tamaño de letra.
    section.classList.add('apu-print-compact');
    height = section.getBoundingClientRect().height;
    if (height <= maxHeightPx) {
        return;
    }

    // Paso 2: encontrar el mayor factor de zoom que mantenga el APU dentro de 1 sola página.
    let high = MAX_ZOOM;
    let guess = clamp((maxHeightPx / height) * 0.96, MIN_ZOOM, 0.995);

    inner.style.setProperty('zoom', String(guess));
    let measured = section.getBoundingClientRect().height;

    for (let step = 0; step < 4 && measured > maxHeightPx && guess > MIN_ZOOM; step++) {
        guess = clamp(guess * (maxHeightPx / measured) * 0.95, MIN_ZOOM, guess - 0.01);
        inner.style.setProperty('zoom', String(guess));
        measured = section.getBoundingClientRect().height;
    }

    if (measured > maxHeightPx) {
        inner.style.setProperty('zoom', String(MIN_ZOOM));
        return;
    }

    let low = guess;
    for (let step = 0; step < 6; step++) {
        const mid = (low + high) / 2;
        inner.style.setProperty('zoom', String(mid));
        const midHeight = section.getBoundingClientRect().height;
        if (midHeight <= maxHeightPx) {
            low = mid;
        } else {
            high = mid;
        }
    }

    let finalZoom = Math.max(MIN_ZOOM, Math.floor(low * 1000) / 1000);
    inner.style.setProperty('zoom', String(finalZoom));

    if (section.getBoundingClientRect().height > maxHeightPx && finalZoom > MIN_ZOOM) {
        finalZoom = Math.max(MIN_ZOOM, Math.floor((finalZoom - 0.005) * 1000) / 1000);
        inner.style.setProperty('zoom', String(finalZoom));
    }
}

export function fitApuPrintPagesToSinglePage(): void {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    const pages = Array.from(document.querySelectorAll<HTMLElement>('[data-apu-fit-page="true"]'));
    if (pages.length === 0) return;

    const hiddenContainers = new Set<HTMLElement>();
    for (const page of pages) {
        const hidden = findHiddenContainer(page);
        if (hidden) {
            hiddenContainers.add(hidden);
        }
    }

    hiddenContainers.forEach((container) => container.classList.add('apu-print-measuring'));

    try {
        const maxHeightPx = measureMmToPx(TARGET_PAGE_HEIGHT_MM);
        for (const page of pages) {
            fitSingleApuPage(page, maxHeightPx);
        }
        lastFitTimestamp = performance.now();
    } finally {
        hiddenContainers.forEach((container) => container.classList.remove('apu-print-measuring'));
    }
}

export function resetApuPrintPageFit(): void {
    if (typeof document === 'undefined') return;

    const pages = document.querySelectorAll<HTMLElement>('[data-apu-fit-page="true"]');
    pages.forEach((section) => {
        section.classList.remove('apu-print-compact');
        const inner = section.querySelector<HTMLElement>('[data-apu-fit-inner="true"]');
        inner?.style.removeProperty('zoom');
    });

    lastFitTimestamp = 0;
}

function handleBeforePrint(): void {
    if (performance.now() - lastFitTimestamp < RECENT_FIT_WINDOW_MS) {
        return;
    }
    fitApuPrintPagesToSinglePage();
}

function handleAfterPrint(): void {
    resetApuPrintPageFit();
}

export function registerApuPrintFitListeners(): () => void {
    if (typeof window === 'undefined') {
        return () => {};
    }

    if (activeListenerCount === 0) {
        window.addEventListener('beforeprint', handleBeforePrint);
        window.addEventListener('afterprint', handleAfterPrint);
    }
    activeListenerCount += 1;

    return () => {
        activeListenerCount = Math.max(0, activeListenerCount - 1);
        if (activeListenerCount === 0) {
            window.removeEventListener('beforeprint', handleBeforePrint);
            window.removeEventListener('afterprint', handleAfterPrint);
            resetApuPrintPageFit();
        }
    };
}
