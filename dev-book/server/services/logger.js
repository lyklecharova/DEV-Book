const { randomUUID } = require('node:crypto');

function requestId(req, res, next) {
    req.requestId = randomUUID();
    res.set('X-Request-Id', req.requestId);
    next();
}

function logFailure(event, req, status = 500) {
    console.error(JSON.stringify({ event, requestId: req?.requestId, status }));
}

function logStartupFailure(stage, error) {
    const codes = [error.code, error.cause?.code];
    const knownCodes = ['ECONNREFUSED', 'ETIMEDOUT', 'ETIMEOUT', 'ENOTFOUND',
        'EAI_AGAIN', 'EADDRINUSE', 'EACCES', 'ENODATA', 'EINVAL', 13, 18, 85, 86];
    console.error(JSON.stringify({
        event: 'startup_failed',
        stage,
        reason: error.code === 'INVALID_ENV' ? error.message :
            (codes.find((code) => knownCodes.includes(code)) ?? 'operation_failed'),
        status: 500,
    }));
}

module.exports = { requestId, logFailure, logStartupFailure };
