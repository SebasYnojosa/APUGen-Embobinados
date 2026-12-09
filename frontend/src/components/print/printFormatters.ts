import logoEmbobinados from '../../assets/logo-embobinados-caroni.png';

export const COMPANY_LOGO_SRC = logoEmbobinados;
export const COMPANY_NAME = 'EMBOBINADOS CARONÍ, C.A.';
export const COMPANY_RIF = 'RIF: J-30022544-5';

let logoPreloaded = false;

export const preloadPrintLogo = () => {
    if (logoPreloaded || typeof window === 'undefined') return;
    logoPreloaded = true;
    const img = new Image();
    img.src = COMPANY_LOGO_SRC;
};

export const formatPrintMoney = (value?: number | null): string =>
    (value ?? 0).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });

export const formatPrintSignedMoney = (value?: number | null): string => {
    const num = value ?? 0;
    if (Math.abs(num) < 0.005) return '-';
    if (num < 0) return `(${formatPrintMoney(Math.abs(num))})`;
    return formatPrintMoney(num);
};

export const formatPrintQuantity = (value?: number | null): string => {
    const num = value ?? 0;
    if (Number.isInteger(num)) {
        return num.toLocaleString('en-US');
    }
    return num.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 3,
    });
};

export const formatPrintDecimal = (value?: number | null, digits = 2): string =>
    (value ?? 0).toLocaleString('en-US', {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });

export const formatPrintFactor = (value?: number | null): string =>
    (value ?? 0).toLocaleString('en-US', {
        minimumFractionDigits: 6,
        maximumFractionDigits: 6,
    });

export const formatPrintPercentNumber = (decimalValue?: number | null): string =>
    ((decimalValue ?? 0) * 100).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });

export const calculateWorkDays = (performance?: number | null): number => {
    if (!performance || performance <= 0) return 0;
    return 1 / performance;
};

export const calculateWorkHours = (performance?: number | null): number => {
    if (!performance || performance <= 0) return 0;
    return 8 / performance;
};

export const formatPrintApuShortCode = (
    serviceCode?: string | null,
    processCode?: string | null
): string => {
    const cleanService = (serviceCode ?? '').trim();
    if (!cleanService) return '';

    const cleanProcess = (processCode ?? '').trim();
    if (cleanProcess) {
        const expectedPrefix = `${cleanProcess}-`;
        if (
            cleanService.length > expectedPrefix.length &&
            cleanService.slice(0, expectedPrefix.length).toLowerCase() === expectedPrefix.toLowerCase()
        ) {
            return cleanService.slice(expectedPrefix.length);
        }
    }

    const lastDashIndex = cleanService.lastIndexOf('-');
    if (lastDashIndex !== -1 && lastDashIndex < cleanService.length - 1) {
        return cleanService.slice(lastDashIndex + 1);
    }

    return cleanService;
};
