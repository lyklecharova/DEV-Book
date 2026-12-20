require('dotenv').config({ quiet: true });

const mongoose = require('mongoose');
const dns = require('node:dns');
const { validateEnvironment } = require('./constants/constants');
const { createApp } = require('./app');
const { mongoCounter } = require('./middleware/rateLimit');
const { logStartupFailure } = require('./services/logger');
const Book = require('./models/Books');

let stage = 'environment';
let controls;
let server;
let stopping = false;

async function main() {
    const config = validateEnvironment(process.env);
    stage = 'mongodb_connect';
    if (!config.production && config.mongoUri.startsWith('mongodb+srv://')) {
        // Preserve the existing local Atlas resolver. Production uses its platform DNS.
        dns.setServers(['8.8.8.8', '1.1.1.1']);
    }
    await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
    const db = mongoose.connection.db;
    stage = 'rate_limit_index';
    await db.collection('rate_limits').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    stage = 'mongodb_connect';
    controls = new mongoose.mongo.MongoClient(config.mongoUri, {
        serverSelectionTimeoutMS: 1500,
        connectTimeoutMS: 1000,
        waitQueueTimeoutMS: 400,
        socketTimeoutMS: 1100,
        maxPoolSize: 8,
        retryReads: false,
        retryWrites: false,
    });
    await controls.connect();
    const controlDb = controls.db(db.databaseName);
    const counters = controlDb.collection('rate_limits');

    stage = 'catalog_connect';
    const catalog = await mongoose.createConnection(config.mongoUri, {
        dbName: db.databaseName,
        autoCreate: false,
        autoIndex: false,
        bufferCommands: false,
        maxPoolSize: 4,
        minPoolSize: 0,
        serverSelectionTimeoutMS: 1500,
        connectTimeoutMS: 1000,
        waitQueueTimeoutMS: 400,
        socketTimeoutMS: 2000,
        retryReads: false,
        retryWrites: false,
    }).asPromise();
    if (stopping) return;
    const app = createApp({
        config,
        CatalogBook: catalog.model(Book.modelName, Book.schema, Book.collection.name),
        consume: mongoCounter(counters),
        isReady: (signal) => {
            if (mongoose.connection.readyState !== 1) throw new Error('Database disconnected');
            return controlDb.command({ ping: 1, maxTimeMS: 500 }, { signal, readPreference: 'primary' });
        },
    });
    stage = 'listen';
    await new Promise((resolve, reject) => {
        server = app.listen(config.port, '0.0.0.0', resolve);
        server.once('error', reject);
    });
    console.info(JSON.stringify({ event: 'api_listening', port: config.port }));
}

const startup = main().catch((error) => {
    logStartupFailure(stage, error);
    process.exitCode = 1;
    shutdown();
});

async function shutdown() {
    if (stopping) return;
    stopping = true;
    // Bound shutdown even if startup or a request on the data pool stalls.
    setTimeout(() => process.exit(1), 25000).unref();
    await startup;
    if (server?.listening) {
        const drain = setTimeout(() => server.closeAllConnections(), 15000);
        await new Promise((resolve) => server.close(resolve));
        clearTimeout(drain);
    }
    // disconnect() closes both Mongoose connections, not the native control client.
    const results = await Promise.allSettled([mongoose.disconnect(), controls?.close()]);
    if (results.some(result => result.status === 'rejected')) process.exitCode = 1;
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
