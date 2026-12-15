const mongoose = require('mongoose');
const env = require('./env');

const READY_STATE_LABELS = Object.freeze({
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
});

let listenersRegistered = false;
let shutdownRegistered = false;

/**
 * Registers Mongoose connection lifecycle event listeners once.
 */
function registerConnectionListeners() {
  if (listenersRegistered) {
    return;
  }

  mongoose.connection.on('connected', () => {
    if (!env.IS_TEST) {
      console.log('[DB] MongoDB connected');
    }
  });

  mongoose.connection.on('reconnected', () => {
    if (!env.IS_TEST) {
      console.log('[DB] MongoDB reconnected');
    }
  });

  mongoose.connection.on('disconnected', () => {
    if (!env.IS_TEST) {
      console.warn('[DB] MongoDB disconnected');
    }
  });

  mongoose.connection.on('error', (err) => {
    if (!env.IS_TEST) {
      console.error('[DB] MongoDB connection error:', err.message);
    }
  });

  listenersRegistered = true;
}

/**
 * Waits for the specified milliseconds.
 * @param {number} ms - Delay duration in milliseconds.
 * @returns {Promise<void>}
 */
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Connects to MongoDB with exponential backoff retries.
 * @param {string} [uri] - MongoDB connection URI.
 * @param {object} [options] - Retry options.
 * @param {number} [options.maxRetries=5] - Maximum connection attempts.
 * @param {number} [options.baseDelayMs=1000] - Base backoff delay in ms.
 * @returns {Promise<typeof mongoose>}
 */
async function connectDB(uri = env.MONGO_URI, { maxRetries = 5, baseDelayMs = 1000 } = {}) {
  registerConnectionListeners();

  let lastError;
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    try {
      await mongoose.connect(uri, {
        serverSelectionTimeoutMS: 5000,
      });
      return mongoose;
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries) {
        break;
      }
      const waitMs = baseDelayMs * 2 ** (attempt - 1);
      if (!env.IS_TEST) {
        console.warn(
          `[DB] Connection attempt ${attempt}/${maxRetries} failed (${err.message}). Retrying in ${waitMs}ms...`
        );
      }
      await delay(waitMs);
    }
  }

  throw new Error(`Unable to connect to MongoDB after ${maxRetries} attempts: ${lastError.message}`);
}

/**
 * Closes active Mongoose connections cleanly.
 * @returns {Promise<void>}
 */
async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

/**
 * Returns current Mongoose connection state for health checks.
 * @returns {{ readyState: number, status: string }}
 */
function getDBState() {
  const readyState = mongoose.connection.readyState;
  return {
    readyState,
    status: READY_STATE_LABELS[readyState] || 'unknown',
  };
}

/**
 * Registers SIGINT and SIGTERM handlers to gracefully close the HTTP server and DB connection.
 * @param {import('http').Server} httpServer - Running Express HTTP server.
 */
function registerGracefulShutdown(httpServer) {
  if (shutdownRegistered) {
    return;
  }

  const shutdown = async (signal) => {
    console.log(`\n[Server] Received ${signal}. Shutting down gracefully...`);
    const closeServer = () =>
      new Promise((resolve) => {
        if (!httpServer) {
          resolve();
          return;
        }
        httpServer.close(() => resolve());
      });

    try {
      await closeServer();
      await disconnectDB();
      console.log('[Server] Shutdown complete.');
      process.exit(0);
    } catch (err) {
      console.error('[Server] Error during shutdown:', err);
      process.exit(1);
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  shutdownRegistered = true;
}

module.exports = {
  connectDB,
  disconnectDB,
  getDBState,
  registerGracefulShutdown,
};
