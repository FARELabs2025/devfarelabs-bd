import { Response } from "express";
import mongoose from "mongoose";
import logger from "../../utils/logger";
import SsfOutOfScopeOrder, { IPurchaseOrderLine } from "../../models/ssfOutOfScopeOrder.model";
import { AuthenticatedRequest, getRoleName } from "../../middleware/authMiddleware";
import { generatePurchaseOrderPdf, lineFigures, PurchaseOrderPdfLine } from "../../services/purchaseOrderPdfService";

const ACCOUNTS_ROLES = ["accounts"];

export function allowAccountsFlow(req: AuthenticatedRequest, res: Response, next: () => void) {
    const role = getRoleName(req.user);
    if (!ACCOUNTS_ROLES.includes(role)) {
        res.status(403).json({ status: false, message: "You cannot open the purchase order flow" });
        return;
    }
    next();
}

function actorId(req: AuthenticatedRequest): string {
    return String(req.user?.id || "");
}

function currentFinancialYear(): string {
    const now = new Date();
    const year = now.getFullYear();
    const startYear = now.getMonth() >= 3 ? year : year - 1;
    const yy = (value: number) => String(value).slice(-2);
    return `${yy(startYear)}-${yy(startYear + 1)}`;
}

function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

function text(value: unknown): string {
    return typeof value === "string" ? value.trim() : "";
}

function amount(value: unknown): number | undefined {
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
}

async function findApprovedOrder(id: string) {
    if (!mongoose.Types.ObjectId.isValid(id)) return undefined;
    return SsfOutOfScopeOrder.findOne({
        _id: id,
        safeDelete: { $ne: true },
        indentNo: { $nin: [null, ""] },
    });
}

async function nextPoNumber(): Promise<string> {
    const prefix = `FL/PO/${currentFinancialYear()}/`;
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const count = await SsfOutOfScopeOrder.countDocuments({
        "purchaseOrder.poNumber": new RegExp(`^${escaped}`),
        safeDelete: { $ne: true },
    });
    for (let attempt = 0; attempt < 10; attempt += 1) {
        const poNumber = `${prefix}${String(count + 1 + attempt).padStart(4, "0")}`;
        const exists = await SsfOutOfScopeOrder.findOne({
            "purchaseOrder.poNumber": poNumber,
            safeDelete: { $ne: true },
        }).select("_id");
        if (!exists) return poNumber;
    }
    throw new Error("Failed to generate purchase order number");
}

function readLines(value: unknown): { lines?: IPurchaseOrderLine[]; message?: string } {
    if (!Array.isArray(value) || value.length === 0) {
        return { message: "At least one item is required" };
    }
    const lines: IPurchaseOrderLine[] = [];
    for (const item of value) {
        if (!item || typeof item !== "object") return { message: "Each item must include a description, quantity, and rate" };
        const source = item as Record<string, unknown>;
        const description = text(source.description);
        const qty = amount(source.qty);
        const rate = amount(source.rate);
        const discountPercent = amount(source.discountPercent ?? 0);
        const gstPercent = amount(source.gstPercent ?? 0);
        if (!description || qty === undefined || rate === undefined || discountPercent === undefined || gstPercent === undefined) {
            return { message: "Each item must include a description, quantity, and rate" };
        }
        if (qty < 0 || rate < 0 || gstPercent < 0 || discountPercent < 0 || discountPercent > 100) {
            return { message: "Item quantity, rate, discount, and GST must be valid numbers" };
        }
        const figures = lineFigures({
            description,
            make: text(source.make),
            productCode: text(source.productCode),
            qty,
            rate,
            discountPercent,
            gstPercent,
        });
        lines.push({
            description,
            make: text(source.make),
            productCode: text(source.productCode),
            qty,
            rate,
            discountPercent,
            gstPercent,
            amount: figures.amount,
        });
    }
    return { lines };
}

export const listPurchaseOrders = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const filter: Record<string, unknown> = {
            safeDelete: { $ne: true },
            indentNo: { $nin: [null, ""] },
            complianceStatus: "approved",
        };
        const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
        if (search) {
            const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
            filter.$or = [{ indentNo: pattern }, { companyName: pattern }, { ssfNumber: pattern }];
        }
        const indentDate: Record<string, Date> = {};
        if (typeof req.query.dateFrom === "string" && !Number.isNaN(Date.parse(req.query.dateFrom))) {
            indentDate.$gte = new Date(req.query.dateFrom);
        }
        if (typeof req.query.dateTo === "string" && !Number.isNaN(Date.parse(req.query.dateTo))) {
            const end = new Date(req.query.dateTo);
            end.setHours(23, 59, 59, 999);
            indentDate.$lte = end;
        }
        if (Object.keys(indentDate).length > 0) filter.indentDate = indentDate;

        const orders = await SsfOutOfScopeOrder.find(filter)
            .select("ssfId indentNo companyName ssfNumber quotationPrice indentPrice margin status complianceStatus indentDate purchaseOrder.poNumber")
            .sort({ indentDate: -1, createdAt: -1 });
        return res.status(200).json({ status: true, message: "Approved indents fetched", data: orders });
    } catch (error) {
        logger.error("Error listing purchase orders", { error });
        return res.status(500).json({ status: false, message: "Failed to fetch approved indents" });
    }
};

export const getPurchaseOrder = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const order = await findApprovedOrder(String(req.params.id || ""));
        if (!order) return res.status(404).json({ status: false, message: "Order not found" });
        if (order.complianceStatus !== "approved") {
            return res.status(409).json({ status: false, message: "Only an approved indent can have a purchase order" });
        }
        return res.status(200).json({ status: true, message: "Purchase order fetched", data: order });
    } catch (error) {
        logger.error("Error fetching purchase order", { error });
        return res.status(500).json({ status: false, message: "Failed to fetch purchase order" });
    }
};

export const createPurchaseOrder = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const order = await findApprovedOrder(String(req.params.id || ""));
        if (!order) return res.status(404).json({ status: false, message: "Order not found" });
        if (order.complianceStatus !== "approved") {
            return res.status(409).json({ status: false, message: "Only an approved indent can have a purchase order" });
        }
        if (order.purchaseOrder?.poNumber) {
            return res.status(409).json({ status: false, message: "A purchase order already exists for this indent" });
        }

        const scope = text(req.body?.scope);
        const departmentLocation = text(req.body?.departmentLocation);
        const shipToName = text(req.body?.shipToName);
        const shipToAddress = text(req.body?.shipToAddress);
        const shipToGst = text(req.body?.shipToGst);
        if (!scope || !departmentLocation || !shipToName || !shipToAddress || !shipToGst) {
            return res.status(400).json({ status: false, message: "Scope, department, and ship-to details are required" });
        }

        const poDateValue = text(req.body?.poDate);
        const poDate = poDateValue ? new Date(poDateValue) : new Date();
        if (Number.isNaN(poDate.getTime())) {
            return res.status(400).json({ status: false, message: "Purchase order date must be a valid date" });
        }

        const packingAmount = amount(req.body?.packingAmount ?? 0);
        const adjustment = amount(req.body?.adjustment ?? 0);
        if (packingAmount === undefined || packingAmount < 0 || adjustment === undefined) {
            return res.status(400).json({ status: false, message: "Packing and adjustment must be valid amounts" });
        }

        const parsed = readLines(req.body?.lines);
        if (!parsed.lines) return res.status(400).json({ status: false, message: parsed.message });

        const userId = actorId(req);
        order.purchaseOrder = {
            poNumber: await nextPoNumber(),
            poDate,
            scope,
            departmentLocation,
            shipToName,
            shipToAddress,
            shipToGst,
            lines: parsed.lines,
            packingAmount: round2(packingAmount),
            adjustment: round2(adjustment),
            createdBy: mongoose.Types.ObjectId.isValid(userId) ? new mongoose.Types.ObjectId(userId) : undefined,
        };
        order.markModified("purchaseOrder");
        order.activity.push({
            action: "purchase_order_created",
            user: userId,
            at: new Date(),
            remarks: order.purchaseOrder.poNumber,
            previousStatus: order.complianceStatus,
            nextStatus: order.complianceStatus,
        });
        await order.save();
        return res.status(201).json({ status: true, message: "Purchase order created", data: order });
    } catch (error) {
        logger.error("Error creating purchase order", { error });
        const code = (error as { code?: number }).code;
        if (code === 11000) {
            return res.status(409).json({ status: false, message: "A purchase order already exists for this indent" });
        }
        return res.status(500).json({ status: false, message: "Failed to create purchase order" });
    }
};

function pdfLines(lines: IPurchaseOrderLine[]): PurchaseOrderPdfLine[] {
    return lines.map((line) => ({
        description: line.description,
        make: line.make,
        productCode: line.productCode,
        qty: line.qty,
        rate: line.rate,
        discountPercent: line.discountPercent,
        gstPercent: line.gstPercent,
    }));
}

export const downloadPurchaseOrder = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const order = await findApprovedOrder(String(req.params.id || ""));
        if (!order) return res.status(404).json({ status: false, message: "Order not found" });
        const purchaseOrder = order.purchaseOrder;
        if (!purchaseOrder?.poNumber) {
            return res.status(404).json({ status: false, message: "This indent does not have a purchase order" });
        }

        const pdf = await generatePurchaseOrderPdf({
            poNumber: purchaseOrder.poNumber,
            poDate: purchaseOrder.poDate,
            scope: purchaseOrder.scope,
            departmentLocation: purchaseOrder.departmentLocation,
            quotationNumber: order.quotationNumber,
            quotationDate: order.quotationDate,
            indentNo: order.indentNo,
            indentDate: order.indentDate,
            vendorName: order.companyName,
            vendorAddress: order.address,
            vendorGst: order.gstNumber,
            shipToName: purchaseOrder.shipToName,
            shipToAddress: purchaseOrder.shipToAddress,
            shipToGst: purchaseOrder.shipToGst,
            packingAmount: purchaseOrder.packingAmount,
            adjustment: purchaseOrder.adjustment,
            lines: pdfLines(purchaseOrder.lines),
            createdBy: String(order.createdBy),
        });
        const filename = `${purchaseOrder.poNumber.replace(/[/\\:]/g, "-")}.pdf`;
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        return res.status(200).send(pdf);
    } catch (error) {
        logger.error("Error downloading purchase order", { error });
        return res.status(500).json({ status: false, message: "Failed to download purchase order" });
    }
};
