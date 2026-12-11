const COOKIE_NAME = "lvc_sso";
const COOKIE_MAX_AGE = 2592000;

function getStorageKey(): string {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY ?? "";
  return `firebase:authUser:${apiKey}:[DEFAULT]`;
}

function getCookieDomainAttr(): string {
  const domain = (import.meta.env.VITE_SSO_COOKIE_DOMAIN ?? "").trim();
  return domain ? `; Domain=${domain}` : "";
}

function getSecureAttr(): string {
  return typeof window !== "undefined" && window.location.protocol === "https:"
    ? "; Secure"
    : "";
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${name}=`;
  const parts = document.cookie.split("; ");
  for (const part of parts) {
    if (part.startsWith(prefix)) {
      return part.slice(prefix.length);
    }
  }
  return null;
}

export function publicarSesion(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  try {
    const raw = window.localStorage.getItem(getStorageKey());
    if (!raw) return;
    const encoded = window.btoa(unescape(encodeURIComponent(raw)));
    document.cookie = `${COOKIE_NAME}=${encoded}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax${getCookieDomainAttr()}${getSecureAttr()}`;
  } catch {
    // Ignorar errores de almacenamiento o codificación
  }
}

export function importarSesion(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  try {
    const key = getStorageKey();
    if (window.localStorage.getItem(key)) return;
    const encoded = readCookie(COOKIE_NAME);
    if (!encoded) return;
    const raw = decodeURIComponent(escape(window.atob(encoded)));
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.stsTokenManager?.refreshToken) {
      window.localStorage.setItem(key, raw);
    }
  } catch {
    // Si la cookie es inválida o caducó, Firebase pedirá login normal
  }
}

export function borrarSesionCompartida(): void {
  if (typeof document === "undefined") return;
  document.cookie = `${COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax${getCookieDomainAttr()}${getSecureAttr()}`;
}