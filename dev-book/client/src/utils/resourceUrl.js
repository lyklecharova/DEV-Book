export function isHttpsResourceUrl(value) {
    if (typeof value !== 'string') return false;
    const input = value.trim();
    if (input.length > 2048 || !/^https:\/\/[^/\\\s]/i.test(input)) return false;
    try {
        const url = new URL(input);
        return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
    } catch {
        return false;
    }
}
