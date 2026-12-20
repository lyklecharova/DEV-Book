const { createHmac } = require('node:crypto');
const { logFailure } = require('../services/logger');

const policies = {
    loginIp: { max: 30, seconds: 900, key: (req) => req.ip },
    loginPair: { max: 8, seconds: 900, key: (req) => {
        const email = req.body?.email;
        return typeof email === 'string' && email.length <= 254
            ? JSON.stringify([req.ip, email.toLowerCase()]) : null;
    } },
    register: { max: 10, seconds: 3600, key: (req) => req.ip },
    uploadIp: { max: 60, seconds: 900, key: (req) => req.ip },
    uploadUser: { max: 20, seconds: 900, key: (req) => req.userId },
};

function mongoCounter(collection) {
    let active = 0;
    return async (key, expiresAt) => {
        if (active >= 16) throw new Error('Rate limit store busy');
        active++;
        const update = { $inc: { count: 1 }, $setOnInsert: { expiresAt } };
        const options = { returnDocument: 'after', upsert: true, maxTimeMS: 750 };
        try {
            try {
                return (await collection.findOneAndUpdate({ _id: key }, update, options)).count;
            } catch (error) {
                if (error.code !== 11000) throw error;
                return (await collection.findOneAndUpdate({ _id: key }, update, { ...options, upsert: false })).count;
            }
        } finally {
            active--;
        }
    };
}

function createRateLimit(consume, secret, clock = Date.now) {
    return (name) => async (req, res, next) => {
        const { max, seconds, key } = policies[name];
        const identity = key(req);
        if (!identity) return next();
        const now = clock();
        const end = (Math.floor(now / (seconds * 1000)) + 1) * seconds * 1000;
        const id = createHmac('sha256', secret)
            .update(JSON.stringify([name, end, identity])).digest('hex');
        try {
            if (await consume(id, new Date(end)) <= max) return next();
            res.set('Retry-After', String(Math.ceil((end - now) / 1000)));
            return res.status(429).json({ error: 'Too many requests. Please try again later.' });
        } catch {
            logFailure('rate_limit_unavailable', req, 503);
            return res.status(503).json({ error: 'Service temporarily unavailable.' });
        }
    };
}

module.exports = { createRateLimit, mongoCounter };
