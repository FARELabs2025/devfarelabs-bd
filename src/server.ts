import * as dotenv from "dotenv";
import logger from "./utils/logger";
import { createServer } from "http";
import app from "./app";
import mongoose from "mongoose";
import { browserPool } from "./services/pdf/browserPool";

dotenv.config();

const PORT = Number(process.env.PORT || 3002);
const MONGODB_URI = process.env.MONGODB_URI || "";

const connectDB = async () => {
    if (!MONGODB_URI) {
        throw new Error("MONGODB_URI is required");
    }
    await mongoose.connect(MONGODB_URI);
    logger.info("MongoDB connected", { service: "database" });
};

const server = createServer(app);

const startServer = async () => {
    await connectDB();

    logger.info("Initializing browser pool...", { service: "browserPool" });
    await browserPool.initialize();
    logger.info("Browser pool initialized", { service: "browserPool" });

    server.listen(PORT, () => {
        logger.info(`BD service is running on port ${PORT}`, { service: "server" });
    });
};

const shutdownServer = async () => {
    logger.info("Server shutting down...", { service: "server" });

    server.close(() => {
        Promise.all([
            browserPool.shutdown(),
            mongoose.connection.close(),
        ]).then(() => {
            process.exit(0);
        }).catch((err) => {
            logger.error("Error during shutdown", { service: "cleanup", error: err });
            process.exit(1);
        });
    });

    setTimeout(() => {
        process.exit(1);
    }, 10000);
};

process.on("SIGTERM", shutdownServer);
process.on("SIGINT", shutdownServer);

startServer().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error ? error.stack : undefined;
    logger.error("Failed to start server", { service: "server", message, stack });
    process.exit(1);
});

export default server;
