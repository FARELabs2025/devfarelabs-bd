import { Request, Response } from "express";
import Entry from "../../models/entry.model";
import logger from "../../utils/logger";

function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const getAllEntry = async (req: Request, res: Response) => {
    try {
        const search = String(req.query.search || "").trim();
        const limit = Math.max(1, Math.min(100, parseInt(String(req.query.limit || "100"), 10) || 100));
        const filter: Record<string, unknown> = {
            safeDelete: { $ne: true },
            isActive: { $ne: false },
        };

        if (search) {
            filter.entryNo = { $regex: escapeRegex(search), $options: "i" };
        }

        const entries = await Entry.find(filter)
            .select("_id entryNo")
            .sort({ createdAt: -1 })
            .limit(limit)
            .lean();

        return res.status(200).json({
            status: true,
            data: entries,
        });
    } catch (error) {
        logger.error("Error getting entries", {
            service: "entry",
            error,
        });
        return res.status(500).json({
            status: false,
            message: "Internal server error",
        });
    }
};
