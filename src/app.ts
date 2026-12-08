import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import * as bodyParser from "body-parser";
import morgan from "morgan";
import path from "path";
import routes from "./routes";
import logger from "./utils/logger";

const app = express();

app.use(cors());
app.use(helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
}));
app.use(compression());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(morgan("dev"));

app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));

app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({ status: "OK", service: "devfarelabs-bd", timestamp: new Date().toISOString() });
});

app.use("/api", routes);

app.use((req: Request, res: Response) => {
    res.status(404).json({
        status: "error",
        message: `Route ${req.originalUrl} not found`,
    });
});

app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    logger.error("Application error", {
        service: "express",
        path: req.path,
        method: req.method,
        error: err.message,
    });

    res.status(500).json({
        status: "error",
        message: "Internal Server Error",
    });
});

export default app;
