import { Request, Response } from "express";
import Executive from "../../models/executive.model";
import logger from "../../utils/logger";

function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const getAllExecutives = async (req: Request, res: Response) => {
    try {
        const search = String(req.query.search || "").trim();
        const limit = Math.max(1, Math.min(100, parseInt(String(req.query.limit || "100"), 10) || 100));
        const filter: Record<string, unknown> = {
            safeDelete: { $ne: true },
            isActive: { $ne: false },
        };

        if (search) {
            filter.fullName = { $regex: escapeRegex(search), $options: "i" };
        }

        const executives = await Executive.find(filter)
            .select("_id fullName")
            .sort({ fullName: 1 })
            .limit(limit)
            .lean();

        return res.status(200).json({
            status: true,
            data: executives,
        });
    } catch (error) {
        logger.error("Error getting executives", {
            service: "executive",
            error,
        });
        return res.status(500).json({
            status: false,
            message: "Internal server error",
        });
    }
};
