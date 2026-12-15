const env = require('./config/env');
const { connectDB, registerGracefulShutdown } = require('./config/db');
const app = require('./app');

/**
 * Boots the application: connects to MongoDB first, then starts the HTTP server.
 */
async function startServer() {
  try {
    await connectDB(env.MONGO_URI);
    const server = app.listen(env.PORT, () => {
      console.log(
        `[Server] IT Helpdesk Ticketing running on http://localhost:${env.PORT} (${env.NODE_ENV})`
      );
    });
    registerGracefulShutdown(server);
  } catch (err) {
    console.error('[Server] Startup failed:', err.message);
    process.exit(1);
  }
}

startServer();
