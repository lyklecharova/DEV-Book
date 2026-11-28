const express = require('express');
const cors = require('cors');
const routes = require('./router/router');
const verifyToken = require('./middleware/authMidleware');
const { isLogUser } = require('./middleware/guards');
const { requestId, logFailure } = require('./services/logger');
const { createRateLimit } = require('./middleware/rateLimit');

function createApp({ config, consume, isReady }) {
    const app = express();
    const limit = createRateLimit(consume, config.secret);
    app.disable('x-powered-by');
    if (config.trustedProxies.length) app.set('trust proxy', config.trustedProxies);
    app.use(requestId);
    app.use((req, res, next) => {
        res.set({
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'DENY',
            'Referrer-Policy': 'no-referrer',
            'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
            'Cache-Control': 'no-store',
        });
        if (config.production) res.set('Strict-Transport-Security', 'max-age=31536000');
        if (req.headers.origin && !config.origins.includes(req.headers.origin)) {
            return res.status(403).json({ error: 'Origin not allowed' });
        }
        next();
    });
    app.use(cors({
        origin: config.origins,
        methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'X-Authorization'],
        exposedHeaders: ['Retry-After', 'X-Request-Id'],
    }));
    app.get('/health', (_req, res) => res.json({ status: 'ok' }));
    app.get('/ready', async (_req, res) => {
        let timer;
        try {
            await Promise.race([
                isReady(),
                new Promise((_, reject) => { timer = setTimeout(reject, 1500); }),
            ]);
            res.json({ status: 'ready' });
        } catch {
            res.status(503).json({ status: 'not ready' });
        } finally {
            clearTimeout(timer);
        }
    });

    app.post('/user/login', limit('loginIp'));
    app.post('/user/register', limit('register'));
    app.use(express.json({ limit: '100kb' }));
    app.use(express.urlencoded({ extended: false, limit: '100kb', parameterLimit: 12 }));
    app.use(verifyToken);
    app.post('/user/login', limit('loginPair'));
    app.post('/book/add', isLogUser, limit('uploadIp'), limit('uploadUser'));
    app.put('/book/:id', isLogUser, limit('uploadIp'), limit('uploadUser'));
    app.use(routes);
    app.use((error, req, res, next) => {
        if (res.headersSent) return next(error);
        if (error.type === 'entity.parse.failed') {
            return res.status(400).json({ error: 'Invalid request body' });
        }
        if (error.status === 413) {
            return res.status(413).json({ error: 'Request body too large' });
        }
        logFailure('unexpected_request_error', req);
        return res.status(500).json({ error: 'Internal server error' });
    });
    return app;
}

module.exports = { createApp };
