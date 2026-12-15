const env = require('./config/env');
const { connectDB, registerGracefulShutdown } = require('./config/db');
const { seedTickets } = require('../seed/seed');
const { seedDemoUsers } = require('../seed/seedDemoUsers');

/**
 * Boots the application: connects to MongoDB first, optionally seeds demo data,
 * then initializes Express/MongoStore and listens.
 */
async function startServer() {
  try {
    await connectDB(env.MONGO_URI);

    if (process.env.AUTO_SEED_DEMO !== 'false') {
      const ticketSeed = await seedTickets();
      const userSeed = await seedDemoUsers();
      console.log(
        `[Seed] Tickets inserted=${ticketSeed.insertedCount} (skipped=${ticketSeed.skipped}); Demo users created=${userSeed.createdCount}, activated=${userSeed.activatedCount}, skipped=${userSeed.skippedCount}`
      );
    }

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
