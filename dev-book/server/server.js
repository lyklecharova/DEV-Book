require('dotenv').config({ quiet: true });

const mongoose = require('mongoose');
const dns = require('node:dns');
const { validateEnvironment } = require('./constants/constants');
const { createApp } = require('./app');
const { mongoCounter } = require('./middleware/rateLimit');
const { logStartupFailure } = require('./services/logger');

let stage = 'environment';
async function main() {
    const config = validateEnvironment(process.env);
    stage = 'mongodb_connect';
    if (!config.production && config.mongoUri.startsWith('mongodb+srv://')) {
        // Preserve the existing local Atlas resolver. Production uses its platform DNS.
        dns.setServers(['8.8.8.8', '1.1.1.1']);
    }
    await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
    stage = 'rate_limit_index';
    const db = mongoose.connection.db;
    const counters = db.collection('rate_limits');
    await counters.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    const app = createApp({
        config,
        consume: mongoCounter(counters),
        isReady: () => db.command({ ping: 1 }, { timeoutMS: 1200 }),
    });
    stage = 'listen';
    await new Promise((resolve, reject) => {
        const server = app.listen(config.port, '0.0.0.0', resolve);
        server.once('error', reject);
    });
    console.info(JSON.stringify({ event: 'api_listening', port: config.port }));
}

main().catch((error) => {
    logStartupFailure(stage, error);
    process.exit(1);
});
