const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../constants/constants');

function verifyToken(req, res, next) {
    const token = req.headers['x-authorization'];
    if (!token) {
        return next();
    }
    try {
        const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
        if (typeof decoded.userId !== 'string' || !/^[\da-f]{24}$/i.test(decoded.userId) ||
            !Number.isFinite(decoded.exp)) {
            return res.status(401).json({ error: 'Invalid or expired token' });
        }
        req.userId = decoded.userId;
    } catch {
        return res.status(401).json({ error: 'Invalid or expired token' });
    }
    next();
}

module.exports = verifyToken;
