const env = require('./config/env');
const { connectDB, registerGracefulShutdown } = require('./config/db');

/**
 * Boots the application: connects to MongoDB first, then initializes Express/MongoStore and listens.
 */
async function startServer() {
  try {
    await connectDB(env.MONGO_URI);
    // Require app only after DB is connected so MongoStore reuses the Mongoose client
    const app = require('./app');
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
