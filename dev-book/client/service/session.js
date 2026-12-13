export function readSession() {
    try {
        return JSON.parse(localStorage.getItem('UserInfo'));
    } catch {
        return null;
    }
}

export function clearSession() {
    try {
        localStorage.removeItem('UserInfo');
    } catch {
        // The in-memory session is cleared by the caller.
    }
}
