const { isIP } = require('node:net');

const JWT_SECRET = process.env.JWT_SECRET;
const defaults = ['http://localhost:5173', 'http://127.0.0.1:5173'];
const list = (value) => (value || '').split(',').map((part) => part.trim()).filter(Boolean);

function validOrigin(value, production) {
    try {
        const url = new URL(value);
        return url.origin === value && (url.protocol === 'https:' || (!production && url.protocol === 'http:'));
    } catch {
        return false;
    }
}

function validProxy(value) {
    const [address, mask, ...extra] = value.split('/');
    const family = isIP(address);
    return !extra.length && family && (mask === undefined ||
        (/^\d+$/.test(mask) && Number(mask) >= 1 && Number(mask) <= (family === 4 ? 32 : 128)));
}

function validateEnvironment(env) {
    const production = env.NODE_ENV === 'production';
    const port = Number(env.PORT ?? 3030);
    const secret = env.JWT_SECRET;
    const mongoUri = env.MONGO_DB_CONNECTION_STRING;
    const origins = env.CORS_ORIGINS ? list(env.CORS_ORIGINS) : production ? [] : defaults;
    const trustedProxies = list(env.TRUSTED_PROXY_CIDRS);
    const invalid = [];
    if (!Number.isInteger(port) || port < 1 || port > 65535) invalid.push('PORT');
    if (!secret?.trim() || (production && Buffer.byteLength(secret) < 32)) invalid.push('JWT_SECRET');
    if (!/^mongodb(?:\+srv)?:\/\/\S+$/i.test(mongoUri || '')) invalid.push('MONGO_DB_CONNECTION_STRING');
    if (!origins.length || !origins.every((value) => validOrigin(value, production))) invalid.push('CORS_ORIGINS');
    if (!trustedProxies.every(validProxy)) invalid.push('TRUSTED_PROXY_CIDRS');
    if (production && !env.GCS_BUCKET?.trim()) invalid.push('GCS_BUCKET');
    if (invalid.length) {
        const error = new Error('invalid_env: ' + invalid.join(', '));
        error.code = 'INVALID_ENV';
        throw error;
    }
    return { production, port, secret, mongoUri, origins, trustedProxies };
}

module.exports = { JWT_SECRET, validateEnvironment };
