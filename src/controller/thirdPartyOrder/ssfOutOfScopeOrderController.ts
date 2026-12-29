import { Request, Response } from "express";
import mongoose from "mongoose";
import logger from "../../utils/logger";
import SsfOutOfScopeOrder, { IOrderFile, IOrderParameter, IOutOfScopeSample } from "../../models/ssfOutOfScopeOrder.model";
import SampleForm from "../../models/sampleForm.model";
import userDetails from "../../models/userDetails.model";
import Indent from "../../models/indent.model";
import { generateOutOfScopeIndentPdf } from "../../services/indentPdfService";
import { routeParam } from "../../utils/routeParam";

type ParsedOrder = {
    ssfId?: string;
    ssfNumber: string;
    quotationNumber: string;
    quotationDate?: Date;
    quotationFile?: IOrderFile;
    paymentProofFile?: IOrderFile;
    customerName: string;
    companyName: string;
    address: string;
    bankAccount: string;
    ifsc: string;
    branchName: string;
    gstNumber: string;
    indentDate: Date;
    placeOfSupply: string;
    contactNo: string;
    subject: string;
    samples: IOutOfScopeSample[];
    advanceReceived: number;
    createdBy: string;
};

function isNonEmptyString(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0;
}

function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

function orderPrices(samples: IOutOfScopeSample[]) {
    let quotationPrice = 0;
    let indentPrice = 0;
    for (const sample of samples) {
        for (const parameter of sample.parameters) {
            quotationPrice += (Number(parameter.rate) || 0) * sample.qty;
            indentPrice += Number(parameter.amount) || 0;
        }
    }
    quotationPrice = round2(quotationPrice);
    indentPrice = round2(indentPrice);
    return {
        quotationPrice,
        indentPrice,
        margin: round2(quotationPrice - indentPrice),
    };
}

function currentFinancialYear(): string {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const startYear = month >= 3 ? year : year - 1;
    const yy = (value: number) => String(value).slice(-2);
    return `${yy(startYear)}-${yy(startYear + 1)}`;
}

async function calculateOrderIndentNo(userId: string): Promise<string> {
    const user = await userDetails.findOne({
        _id: userId,
        isActive: true,
        safeDelete: false,
    }).select("userName");
    const userName = String(user?.userName || "")
        .replace(/team/gi, "")
        .replace(/\s+/g, "")
        .trim()
        .toUpperCase();
    if (!userName) {
        throw new Error("Account manager userName is invalid for indent number");
    }

    const prefix = `FL/I/${userName}/${currentFinancialYear()}/`;
    const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const prefixPattern = new RegExp(`^${escapedPrefix}`);
    const [orderCount, indentCount] = await Promise.all([
        SsfOutOfScopeOrder.countDocuments({
            indentNo: prefixPattern,
            safeDelete: { $ne: true },
        }),
        Indent.countDocuments({
            indent_no: prefixPattern,
            safeDelete: { $ne: true },
        }),
    ]);
    let count = Math.max(orderCount, indentCount);

    for (let attempt = 0; attempt < 10; attempt += 1) {
        const indentNo = `${prefix}${String(count + 1).padStart(4, "0")}`;
        const [orderExists, indentExists] = await Promise.all([
            SsfOutOfScopeOrder.findOne({ indentNo, safeDelete: { $ne: true } }).select("_id"),
            Indent.findOne({ indent_no: indentNo }).select("_id"),
        ]);
        if (!orderExists && !indentExists) return indentNo;
        count += 1;
    }

    throw new Error("Failed to generate unique indent number after multiple attempts");
}

async function submissionFields(samples: IOutOfScopeSample[], userId: string, currentIndentNo?: string) {
    return {
        ...(orderPrices(samples)),
        indentNo: currentIndentNo || await calculateOrderIndentNo(userId),
        status: "generated",
    };
}

function parseOptionalFile(
    value: unknown,
    fieldName: string
): { ok: true; data?: IOrderFile } | { ok: false; message: string } {
    if (value === undefined || value === null || value === "") {
        return { ok: true };
    }
    if (!value || typeof value !== "object") {
        return { ok: false, message: `${fieldName} must be an object` };
    }
    const file = value as Record<string, unknown>;
    if (!isNonEmptyString(file.fileName) || !isNonEmptyString(file.url) || !isNonEmptyString(file.key)) {
        return { ok: false, message: `${fieldName} requires fileName, url, and key` };
    }
    return {
        ok: true,
        data: {
            fileName: file.fileName.trim(),
            url: file.url.trim(),
            key: file.key.trim(),
        },
    };
}

function optionalNonNegative(
    value: unknown
): { ok: true; value: number } | { ok: false } {
    if (value === undefined || value === null || value === "") return { ok: true, value: 0 };
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) return { ok: false };
    return { ok: true, value: number };
}

function parseSamples(
    value: unknown
): { ok: true; data: IOutOfScopeSample[] } | { ok: false; message: string } {
    if (!Array.isArray(value) || value.length === 0) {
        return { ok: false, message: "samples is required and must be a non-empty array" };
    }

    const samples: IOutOfScopeSample[] = [];
    for (let i = 0; i < value.length; i += 1) {
        const item = value[i];
        if (!item || typeof item !== "object") {
            return { ok: false, message: `samples[${i}] must be an object` };
        }
        const sample = item as Record<string, unknown>;
        if (!isNonEmptyString(sample.sampleName)) {
            return { ok: false, message: `samples[${i}].sampleName is required` };
        }
        if (!Array.isArray(sample.parameters) || sample.parameters.length === 0) {
            return { ok: false, message: `samples[${i}].parameters is required` };
        }
        const qty = Number(sample.qty);
        if (!Number.isFinite(qty) || qty <= 0) {
            return { ok: false, message: `samples[${i}].qty must be greater than 0` };
        }
        const sampleRate = optionalNonNegative(sample.rate);
        const sampleGst = optionalNonNegative(sample.gstPercent);
        if (!sampleRate.ok) {
            return { ok: false, message: `samples[${i}].rate must be a non-negative number` };
        }
        if (!sampleGst.ok) {
            return { ok: false, message: `samples[${i}].gstPercent must be a non-negative number` };
        }

        const parameters: IOrderParameter[] = [];
        for (const parameter of sample.parameters) {
            if (typeof parameter === "string" && parameter.trim()) {
                parameters.push({ name: parameter.trim(), rate: 0, detailRate: 0, gstPercent: 0, amount: 0 });
                continue;
            }
            if (!parameter || typeof parameter !== "object") continue;
            const record = parameter as Record<string, unknown>;
            if (!isNonEmptyString(record.name)) continue;
            const parameterRate = optionalNonNegative(record.rate);
            const detailRate = optionalNonNegative(record.detailRate);
            const parameterGst = optionalNonNegative(record.gstPercent);
            if (!parameterRate.ok) {
                return { ok: false, message: `samples[${i}] parameter rate must be a non-negative number` };
            }
            if (!detailRate.ok) {
                return { ok: false, message: `samples[${i}] parameter detail rate must be a non-negative number` };
            }
            if (!parameterGst.ok) {
                return { ok: false, message: `samples[${i}] parameter GST must be a non-negative number` };
            }
            parameters.push({
                name: record.name.trim(),
                rate: parameterRate.value,
                detailRate: detailRate.value,
                gstPercent: parameterGst.value,
                amount: round2(qty * detailRate.value * (1 + parameterGst.value / 100)),
            });
        }
        if (parameters.length === 0) {
            return { ok: false, message: `samples[${i}].parameters is required` };
        }

        samples.push({
            sampleName: sample.sampleName.trim(),
            parameters,
            qty,
            rate: sampleRate.value,
            gstPercent: sampleGst.value,
            amount: round2(parameters.reduce((sum, parameter) => sum + parameter.amount, 0)),
        });
    }

    return { ok: true, data: samples };
}

async function parseOrderBody(
    body: Record<string, unknown>
): Promise<{ ok: true; data: ParsedOrder } | { ok: false; status: number; message: string }> {
    const userId = body.userId;
    if (!isNonEmptyString(userId) || !mongoose.Types.ObjectId.isValid(userId)) {
        return { ok: false, status: 400, message: "userId must be a valid ObjectId" };
    }

    const creator = await userDetails.findOne({
        _id: userId,
        isActive: true,
        safeDelete: false,
    }).select("_id");
    if (!creator) {
        return { ok: false, status: 404, message: "User not found" };
    }

    let ssfId: string | undefined;
    let ssfNumber = "";
    if (body.ssfId !== undefined && body.ssfId !== null && body.ssfId !== "") {
        if (!isNonEmptyString(body.ssfId) || !mongoose.Types.ObjectId.isValid(body.ssfId)) {
            return { ok: false, status: 400, message: "ssfId must be a valid ObjectId" };
        }
        const sampleForm = await SampleForm.findOne({
            _id: body.ssfId,
            safeDelete: { $ne: true },
        }).select("_id ssfNumber");
        if (!sampleForm) {
            return { ok: false, status: 404, message: "Sample form not found" };
        }
        ssfId = body.ssfId;
        ssfNumber = sampleForm.ssfNumber || "";
    }

    if (!isNonEmptyString(body.companyName)) {
        return { ok: false, status: 400, message: "companyName is required" };
    }
    if (!isNonEmptyString(body.address)) {
        return { ok: false, status: 400, message: "address is required" };
    }
    if (!isNonEmptyString(body.placeOfSupply)) {
        return { ok: false, status: 400, message: "placeOfSupply is required" };
    }
    if (!isNonEmptyString(body.contactNo)) {
        return { ok: false, status: 400, message: "contactNo is required" };
    }
    if (!isNonEmptyString(body.subject)) {
        return { ok: false, status: 400, message: "subject is required" };
    }
    if (!isNonEmptyString(body.indentDate) || Number.isNaN(Date.parse(body.indentDate))) {
        return { ok: false, status: 400, message: "indentDate must be a valid date" };
    }

    if (!isNonEmptyString(body.quotationNumber)) {
        return { ok: false, status: 400, message: "quotationNumber is required" };
    }
    if (!isNonEmptyString(body.customerName)) {
        return { ok: false, status: 400, message: "customerName is required" };
    }

    let quotationDate: Date | undefined;
    if (body.quotationDate !== undefined && body.quotationDate !== null && body.quotationDate !== "") {
        if (!isNonEmptyString(body.quotationDate) || Number.isNaN(Date.parse(body.quotationDate))) {
            return { ok: false, status: 400, message: "quotationDate must be a valid date" };
        }
        quotationDate = new Date(body.quotationDate);
    }

    const quotationFile = parseOptionalFile(body.quotationFile, "quotationFile");
    if (!quotationFile.ok) return { ok: false, status: 400, message: quotationFile.message };
    if (!quotationFile.data) return { ok: false, status: 400, message: "A quotation document is required" };
    const paymentProofFile = parseOptionalFile(body.paymentProofFile, "paymentProofFile");
    if (!paymentProofFile.ok) return { ok: false, status: 400, message: paymentProofFile.message };
    if (!paymentProofFile.data) return { ok: false, status: 400, message: "A payment proof document is required" };
    if (body.advanceReceived === undefined || body.advanceReceived === null || body.advanceReceived === "") {
        return { ok: false, status: 400, message: "advanceReceived is required" };
    }
    const advanceReceived = Number(body.advanceReceived);
    if (!Number.isFinite(advanceReceived) || advanceReceived < 0) {
        return { ok: false, status: 400, message: "advanceReceived must be a number greater than or equal to 0" };
    }

    const samples = parseSamples(body.samples);
    if (!samples.ok) return { ok: false, status: 400, message: samples.message };

    return {
        ok: true,
        data: {
            ssfId,
            ssfNumber,
            quotationNumber: body.quotationNumber.trim(),
            quotationDate,
            quotationFile: quotationFile.data,
            paymentProofFile: paymentProofFile.data,
            customerName: body.customerName.trim(),
            companyName: body.companyName.trim(),
            address: body.address.trim(),
            bankAccount: isNonEmptyString(body.bankAccount) ? body.bankAccount.trim() : "",
            ifsc: isNonEmptyString(body.ifsc) ? body.ifsc.trim() : "",
            branchName: isNonEmptyString(body.branchName) ? body.branchName.trim() : "",
            gstNumber: isNonEmptyString(body.gstNumber) ? body.gstNumber.trim() : "",
            indentDate: new Date(body.indentDate),
            placeOfSupply: body.placeOfSupply.trim(),
            contactNo: body.contactNo.trim(),
            subject: body.subject.trim(),
            samples: samples.data,
            advanceReceived: round2(advanceReceived),
            createdBy: userId,
        },
    };
}

function activityEntry(action: string, userId: string, previousStatus: string, nextStatus: string, remarks = "") {
    return {
        action,
        user: userId,
        at: new Date(),
        remarks,
        previousStatus,
        nextStatus,
    };
}

function documentFromFile(file: IOrderFile | undefined, category: string, userId: string) {
    if (!file?.key) return undefined;
    return {
        fileName: file.fileName,
        url: file.url,
        key: file.key,
        category,
        verificationStatus: "pending",
        uploadedBy: userId,
        size: 0,
        rejectionReason: "",
        uploadedAt: new Date(),
    };
}

function rememberFile(
    order: { documents?: Array<{ key?: string; category?: string }>; markModified?: (path: string) => void },
    file: IOrderFile | undefined,
    category: string,
    userId: string,
) {
    const next = documentFromFile(file, category, userId);
    const documents = order.documents || [];
    const currentIndex = documents.findIndex((item) => item.category === category && item.key === next?.key);
    const kept = documents.filter((item, index) => item.category !== category || index === currentIndex);
    if (next && currentIndex === -1) kept.push(next);
    order.documents = kept;
    order.markModified?.("documents");
}

function toDocument(data: ParsedOrder) {
    return {
        ...(data.ssfId ? { ssfId: data.ssfId } : {}),
        ssfNumber: data.ssfNumber,
        quotationNumber: data.quotationNumber,
        quotationDate: data.quotationDate,
        quotationFile: data.quotationFile,
        paymentProofFile: data.paymentProofFile,
        customerName: data.customerName,
        companyName: data.companyName,
        address: data.address,
        bankAccount: data.bankAccount,
        ifsc: data.ifsc,
        branchName: data.branchName,
        gstNumber: data.gstNumber,
        indentDate: data.indentDate,
        placeOfSupply: data.placeOfSupply,
        contactNo: data.contactNo,
        subject: data.subject,
        samples: data.samples,
        advanceReceived: data.advanceReceived,
    };
}

export const createSsfOutOfScopeOrder = async (req: Request, res: Response) => {
    try {
        const parsed = await parseOrderBody(req.body ?? {});
        if (!parsed.ok) {
            return res.status(parsed.status).json({ status: false, message: parsed.message });
        }

        if (parsed.data.ssfId) {
            const existing = await SsfOutOfScopeOrder.findOne({
                ssfId: parsed.data.ssfId,
                safeDelete: { $ne: true },
            }).select("_id");
            if (existing) { 
                return res.status(409).json({
                    status: false,
                    message: "An order already exists for this SSF",
                });
            }
        }

        const submitted = await submissionFields(parsed.data.samples, parsed.data.createdBy);
        const documents = [
            documentFromFile(parsed.data.quotationFile, "quotation", parsed.data.createdBy),
            documentFromFile(parsed.data.paymentProofFile, "payment_proof", parsed.data.createdBy),
        ].filter(Boolean);
        const order = await SsfOutOfScopeOrder.create({
            ...toDocument(parsed.data),
            ...submitted,
            complianceStatus: "pending_compliance",
            activity: [activityEntry("submitted", parsed.data.createdBy, "", "pending_compliance")],
            documents,
            createdBy: parsed.data.createdBy,
        });

        return res.status(201).json({
            status: true,
            message: "Third party order created successfully",
            data: order,
        });
    } catch (error) {
        logger.error("Error creating out-of-scope order", { error });
        return res.status(500).json({
            status: false,
            message: "Failed to create third party order",
        });
    }
};

export const updateSsfOutOfScopeOrder = async (req: Request, res: Response) => {
    try {
        const id = routeParam(req.params.id);
        if (!id || !mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ status: false, message: "Order id must be a valid ObjectId" });
        }

        const existing = await SsfOutOfScopeOrder.findOne({
            _id: id,
            safeDelete: { $ne: true },
        });
        if (!existing) {
            return res.status(404).json({ status: false, message: "Order not found" });
        }
        if (existing.complianceStatus === "approved" || existing.complianceStatus === "closed") {
            return res.status(409).json({ status: false, message: "This indent can no longer be edited" });
        }

        const body = { ...(req.body ?? {}) } as Record<string, unknown>;
        if (existing.ssfId) {
            body.ssfId = String(existing.ssfId);
        } else {
            delete body.ssfId;
        }
        const parsed = await parseOrderBody(body);
        if (!parsed.ok) {
            return res.status(parsed.status).json({ status: false, message: parsed.message });
        }
        if (!parsed.data.ssfId) parsed.data.ssfNumber = existing.ssfNumber || "";

        const previousStatus = existing.complianceStatus || "generated_before_compliance";
        const previousQuotation = existing.quotationPrice;
        const previousIndent = existing.indentPrice;
        const submitted = await submissionFields(parsed.data.samples, parsed.data.createdBy, existing.indentNo);
        existing.set({
            ...toDocument(parsed.data),
            ...submitted,
        });
        rememberFile(existing, parsed.data.quotationFile, "quotation", parsed.data.createdBy);
        rememberFile(existing, parsed.data.paymentProofFile, "payment_proof", parsed.data.createdBy);
        if (previousStatus === "approved" || previousStatus === "closed") {
            if (previousQuotation !== existing.quotationPrice || previousIndent !== existing.indentPrice) {
                existing.activity.push(activityEntry("price_changed", parsed.data.createdBy, previousStatus, previousStatus, "Prices were updated after approval"));
            }
        } else if (previousStatus === "rejected") {
            existing.complianceStatus = "pending_compliance";
            existing.rejectionReason = "";
            existing.activity.push(activityEntry("resubmitted", parsed.data.createdBy, previousStatus, "pending_compliance"));
        } else if (previousStatus === "generated_before_compliance") {
            existing.complianceStatus = "pending_compliance";
            existing.activity.push(activityEntry("submitted", parsed.data.createdBy, previousStatus, "pending_compliance"));
        }
        await existing.save();

        return res.status(200).json({
            status: true,
            message: "Third party order updated successfully",
            data: existing,
        });
    } catch (error) {
        logger.error("Error updating out-of-scope order", { error });
        return res.status(500).json({
            status: false,
            message: "Failed to update third party order",
        });
    }
};

export const getSsfOutOfScopeOrderBySsf = async (req: Request, res: Response) => {
    try {
        const ssfId = routeParam(req.params.ssfId);
        if (!ssfId || !mongoose.Types.ObjectId.isValid(ssfId)) {
            return res.status(400).json({ status: false, message: "ssfId must be a valid ObjectId" });
        }

        const order = await SsfOutOfScopeOrder.findOne({
            ssfId,
            safeDelete: { $ne: true },
        });

        return res.status(200).json({
            status: true,
            message: order ? "Third party order fetched successfully" : "No third party order found",
            data: order,
        });
    } catch (error) {
        logger.error("Error fetching out-of-scope order", { error });
        return res.status(500).json({
            status: false,
            message: "Failed to fetch third party order",
        });
    }
};

export const getSsfOutOfScopeOrderById = async (req: Request, res: Response) => {
    try {
        const id = routeParam(req.params.id);
        if (!id || !mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ status: false, message: "Order id must be a valid ObjectId" });
        }

        const order = await SsfOutOfScopeOrder.findOne({
            _id: id,
            safeDelete: { $ne: true },
        });
        if (!order) {
            return res.status(404).json({ status: false, message: "Order not found" });
        }

        return res.status(200).json({
            status: true,
            message: "Third party order fetched successfully",
            data: order,
        });
    } catch (error) {
        logger.error("Error fetching out-of-scope order", { error });
        return res.status(500).json({
            status: false,
            message: "Failed to fetch third party order",
        });
    }
};

export const listSsfOutOfScopeOrders = async (req: Request, res: Response) => {
    try {
        const userId = req.query.userId;
        if (!isNonEmptyString(userId) || !mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({ status: false, message: "userId must be a valid ObjectId" });
        }

        const filter: Record<string, unknown> = {
            createdBy: userId,
            safeDelete: { $ne: true },
            indentNo: { $nin: [null, ""] },
        };
        const statusQuery = req.query.status;
        const statuses = (Array.isArray(statusQuery) ? statusQuery : String(statusQuery || "").split(","))
            .map((value) => String(value).trim())
            .filter(Boolean);
        filter.status = statuses.length > 0 ? { $in: statuses } : "generated";

        const search = isNonEmptyString(req.query.search) ? req.query.search.trim() : "";
        if (search) {
            const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
            filter.$or = [
                { indentNo: pattern },
                { companyName: pattern },
                { ssfNumber: pattern },
            ];
        }

        const indentDate: Record<string, Date> = {};
        if (isNonEmptyString(req.query.dateFrom) && !Number.isNaN(Date.parse(req.query.dateFrom))) {
            indentDate.$gte = new Date(req.query.dateFrom);
        }
        if (isNonEmptyString(req.query.dateTo) && !Number.isNaN(Date.parse(req.query.dateTo))) {
            const end = new Date(req.query.dateTo);
            end.setHours(23, 59, 59, 999);
            indentDate.$lte = end;
        }
        if (Object.keys(indentDate).length > 0) filter.indentDate = indentDate;
        if (isNonEmptyString(req.query.complianceStatus)) {
            filter.complianceStatus = req.query.complianceStatus.trim();
        }

        const orders = await SsfOutOfScopeOrder.find(filter)
            .select("ssfId indentNo companyName ssfNumber quotationPrice indentPrice margin status complianceStatus rejectionReason indentDate purchaseOrder.poNumber")
            .sort({ indentDate: -1, createdAt: -1 });

        return res.status(200).json({
            status: true,
            message: "Third party orders fetched successfully",
            data: orders,
        });
    } catch (error) {
        logger.error("Error listing out-of-scope orders", { error });
        return res.status(500).json({
            status: false,
            message: "Failed to fetch third party orders",
        });
    }
};

export const downloadSsfOutOfScopeOrder = async (req: Request, res: Response) => {
    try {
        const id = routeParam(req.params.id);
        if (!id || !mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ status: false, message: "Order id must be a valid ObjectId" });
        }

        const order = await SsfOutOfScopeOrder.findOne({
            _id: id,
            safeDelete: { $ne: true },
            indentNo: { $nin: [null, ""] },
        });
        if (!order) {
            return res.status(404).json({ status: false, message: "Order not found" });
        }

        const pdf = await generateOutOfScopeIndentPdf({
            indentNo: order.indentNo,
            indentDate: order.indentDate,
            placeOfSupply: order.placeOfSupply,
            contactNo: order.contactNo,
            companyName: order.companyName,
            address: order.address,
            gstNumber: order.gstNumber,
            subject: order.subject,
            bankAccount: order.bankAccount,
            ifsc: order.ifsc,
            branchName: order.branchName,
            createdBy: String(order.createdBy),
            lines: order.samples.flatMap((sample) => sample.parameters.map((parameter) => ({
                sampleName: sample.sampleName,
                parameterName: parameter.name,
                qty: sample.qty,
                rate: parameter.detailRate,
                gstPercent: parameter.gstPercent,
            }))),
        });

        const filename = `${order.indentNo.replace(/[/\\:]/g, "-")}.pdf`;
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        return res.status(200).send(pdf);
    } catch (error) {
        logger.error("Error downloading out-of-scope order", { error });
        return res.status(500).json({
            status: false,
            message: "Failed to download indent",
        });
    }
};
