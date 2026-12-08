import { Response } from "express";
import mongoose from "mongoose";
import logger from "../../utils/logger";
import SsfOutOfScopeOrder, { IComplianceActivity, ICompliancePayment, IOrderFile, ISsfOutOfScopeOrder } from "../../models/ssfOutOfScopeOrder.model";
import notificationModel from "../../models/notification.model";
import { AuthenticatedRequest, getRoleName } from "../../middleware/authMiddleware";

const ALLOWED_ROLES = ["compliance"];
const PAYMENT_TYPES = ["advance", "partial", "final", "reversal"];
const TESTING_STAGES = [
    "Indent Approved",
    "TP Order Created",
    "Sample Sent to Laboratory",
    "Sample Received by Laboratory",
    "Testing In Progress",
    "Testing Completed",
    "Report Received",
    "Report Verified",
    "Testing Closed",
];

function actorId(req: AuthenticatedRequest): string {
    return String(req.user?.id || "");
}

export function allowComplianceFlow(req: AuthenticatedRequest, res: Response, next: () => void) {
    const role = getRoleName(req.user);
    if (!ALLOWED_ROLES.includes(role)) {
        res.status(403).json({ status: false, message: "You cannot open the compliance flow" });
        return;
    }
    next();
}

function rupees(paise: number): number {
    return Math.round(paise) / 100;
}

function toPaise(value: unknown): number | undefined {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return undefined;
    return Math.round(amount * 100);
}

function paymentPaise(payments: ICompliancePayment[], statuses: string[]): number {
    return payments.reduce((sum, payment) => {
        if (!statuses.includes(payment.verificationStatus)) return sum;
        return sum + (payment.type === "reversal" ? -payment.amountPaise : payment.amountPaise);
    }, 0);
}

function receivedPaise(payments: ICompliancePayment[]): number {
    return paymentPaise(payments, ["verified"]);
}

function financials(order: {
    quotationPrice?: number;
    indentPrice?: number;
    labPoAmountPaise?: number;
    customerPayments?: ICompliancePayment[];
    labPayments?: ICompliancePayment[];
}) {
    const quotationPaise = Math.round(Number(order.quotationPrice || 0) * 100);
    const indentPaise = Math.round(Number(order.indentPrice || 0) * 100);
    const marginPaise = quotationPaise - indentPaise;
    const customerPaise = receivedPaise(order.customerPayments || []);
    const labPaise = receivedPaise(order.labPayments || []);
    const labPoPaise = Number(order.labPoAmountPaise || 0);
    return {
        quotationPrice: rupees(quotationPaise),
        indentPrice: rupees(indentPaise),
        margin: rupees(marginPaise),
        marginPercent: quotationPaise > 0 ? Math.round((marginPaise / quotationPaise) * 10000) / 100 : 0,
        customerReceived: rupees(customerPaise),
        customerBalance: rupees(quotationPaise - customerPaise),
        labPoAmount: rupees(labPoPaise),
        labPaid: rupees(labPaise),
        labBalance: rupees(labPoPaise - labPaise),
    };
}

async function findOrder(id: string) {
    if (!mongoose.Types.ObjectId.isValid(id)) return undefined;
    return SsfOutOfScopeOrder.findOne({ _id: id, safeDelete: { $ne: true }, indentNo: { $nin: [null, ""] } });
}

function pushActivity(order: { activity: IComplianceActivity[] }, action: string, userId: string, previousStatus: string, nextStatus: string, remarks = "", category = "") {
    order.activity.push({
        action,
        user: userId,
        at: new Date(),
        remarks,
        previousStatus,
        nextStatus,
        category,
    });
}

function ensureStoredDocuments(order: {
    documents: ISsfOutOfScopeOrder["documents"];
    quotationFile?: IOrderFile;
    paymentProofFile?: IOrderFile;
    createdBy?: ISsfOutOfScopeOrder["createdBy"];
    createdAt?: Date;
}) {
    const files = [
        [order.quotationFile, "quotation"],
        [order.paymentProofFile, "payment_proof"],
    ] as const;
    let added = false;
    for (const [file, category] of files) {
        if (!file?.key) continue;
        if (order.documents.some((item) => item.key === file.key)) continue;
        order.documents.push({
            fileName: file.fileName,
            url: file.url,
            key: file.key,
            category,
            verificationStatus: "pending",
            uploadedBy: order.createdBy,
            size: 0,
            rejectionReason: "",
            uploadedAt: order.createdAt || new Date(),
        });
        added = true;
    }
    return added;
}

async function notifyCreator(order: Pick<ISsfOutOfScopeOrder, "createdBy" | "indentNo"> & { _id: unknown }, type: "indent_approved" | "indent_rejected", title: string, message: string) {
    await notificationModel.create({
        recipientId: order.createdBy,
        type,
        title,
        message,
        metadata: { orderId: String(order._id), indentNo: order.indentNo },
    });
}

export const listComplianceOrders = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const filter: Record<string, unknown> = {
            safeDelete: { $ne: true },
            indentNo: { $nin: [null, ""] },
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
        const status = typeof req.query.status === "string" ? req.query.status.trim() : "";
        const complianceStatuses = ["pending_compliance", "approved", "rejected", "closed", "generated_before_compliance"];
        if (status === "generated") filter.complianceStatus = "approved";
        else if (status === "draft") filter.complianceStatus = "pending_compliance";
        else if (complianceStatuses.includes(status)) filter.complianceStatus = status;

        const orders = await SsfOutOfScopeOrder.find(filter)
            .select("indentNo companyName quotationPrice indentPrice margin complianceStatus indentDate status")
            .sort({ indentDate: -1, createdAt: -1 });
        const counts = {
            total: orders.length,
            pending: orders.filter((order) => (order.complianceStatus || "generated_before_compliance") === "pending_compliance").length,
            approved: orders.filter((order) => order.complianceStatus === "approved").length,
            rejected: orders.filter((order) => order.complianceStatus === "rejected").length,
            closed: orders.filter((order) => order.complianceStatus === "closed").length,
        };
        return res.status(200).json({ status: true, message: "Compliance orders fetched", data: orders, counts });
    } catch (error) {
        logger.error("Error listing compliance orders", { error });
        return res.status(500).json({ status: false, message: "Failed to fetch compliance orders" });
    }
};

export const getComplianceOrder = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const order = await findOrder(String(req.params.id || ""));
        if (!order) return res.status(404).json({ status: false, message: "Order not found" });
        if (ensureStoredDocuments(order)) await order.save();
        return res.status(200).json({
            status: true,
            message: "Compliance order fetched",
            data: order,
            financials: financials(order),
        });
    } catch (error) {
        logger.error("Error fetching compliance order", { error });
        return res.status(500).json({ status: false, message: "Failed to fetch compliance order" });
    }
};

export const getComplianceFinancials = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const order = await findOrder(String(req.params.id || ""));
        if (!order) return res.status(404).json({ status: false, message: "Order not found" });
        return res.status(200).json({ status: true, message: "Financial summary fetched", data: financials(order) });
    } catch (error) {
        logger.error("Error fetching compliance financials", { error });
        return res.status(500).json({ status: false, message: "Failed to fetch financial summary" });
    }
};

export const verifyComplianceDocument = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const order = await findOrder(String(req.params.id || ""));
        if (!order) return res.status(404).json({ status: false, message: "Order not found" });
        const document = order.documents.find((item) => String(item._id) === String(req.params.documentId || ""));
        if (!document) return res.status(404).json({ status: false, message: "Document not found" });
        const decision = String(req.body?.status || "");
        if (!["verified", "rejected", "missing"].includes(decision)) {
            return res.status(400).json({ status: false, message: "Status must be verified, rejected, or missing" });
        }
        const reason = String(req.body?.reason || "").trim();
        if (decision !== "verified" && !reason) {
            return res.status(400).json({ status: false, message: "A reason is required" });
        }
        if (document.verificationStatus === decision) {
            return res.status(200).json({ status: true, message: "Document already has this status", data: order });
        }
        const previous = order.complianceStatus;
        document.verificationStatus = decision;
        document.rejectionReason = decision === "verified" ? "" : reason;
        pushActivity(
            order,
            decision === "verified" ? "document_verified" : decision === "rejected" ? "document_rejected" : "document_requested",
            actorId(req),
            previous,
            previous,
            reason,
            document.category
        );
        await order.save();
        return res.status(200).json({ status: true, message: "Document updated", data: order });
    } catch (error) {
        logger.error("Error updating compliance document", { error });
        return res.status(500).json({ status: false, message: "Failed to update document" });
    }
};

export const approveComplianceOrder = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const order = await findOrder(String(req.params.id || ""));
        if (!order) return res.status(404).json({ status: false, message: "Order not found" });
        if (order.complianceStatus === "approved") {
            return res.status(409).json({ status: false, message: "This indent is already approved" });
        }
        for (const document of order.documents || []) {
            document.verificationStatus = "verified";
            document.rejectionReason = "";
        }
        order.markModified("documents");
        const previous = order.complianceStatus;
        const remarks = String(req.body?.remarks || "").trim();
        order.complianceStatus = "approved";
        order.approvedBy = new mongoose.Types.ObjectId(actorId(req));
        order.approvedAt = new Date();
        order.rejectionReason = "";
        pushActivity(order, "approved", actorId(req), previous, "approved", remarks);
        await order.save();
        await notifyCreator(order, "indent_approved", "Indent approved", `Indent ${order.indentNo} was approved.`);
        return res.status(200).json({ status: true, message: "Indent approved", data: order });
    } catch (error) {
        logger.error("Error approving compliance order", { error });
        return res.status(500).json({ status: false, message: "Failed to approve indent" });
    }
};

export const rejectComplianceOrder = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const order = await findOrder(String(req.params.id || ""));
        if (!order) return res.status(404).json({ status: false, message: "Order not found" });
        const reason = String(req.body?.reason || "").trim();
        if (!reason) return res.status(400).json({ status: false, message: "A rejection reason is required" });
        if (order.complianceStatus === "rejected") {
            return res.status(409).json({ status: false, message: "This indent is already rejected" });
        }
        const previous = order.complianceStatus;
        for (const document of order.documents || []) {
            document.verificationStatus = "rejected";
            document.rejectionReason = reason;
        }
        order.markModified("documents");
        order.complianceStatus = "rejected";
        order.rejectionReason = reason;
        pushActivity(order, "rejected", actorId(req), previous, "rejected", reason);
        await order.save();
        await notifyCreator(order, "indent_rejected", "Indent rejected", `Indent ${order.indentNo} was rejected. ${reason}`);
        return res.status(200).json({ status: true, message: "Indent rejected", data: order });
    } catch (error) {
        logger.error("Error rejecting compliance order", { error });
        return res.status(500).json({ status: false, message: "Failed to reject indent" });
    }
};

function readReceipt(value: unknown): IOrderFile | undefined {
    if (!value || typeof value !== "object") return undefined;
    const file = value as Record<string, unknown>;
    if (typeof file.fileName !== "string" || typeof file.url !== "string" || typeof file.key !== "string") return undefined;
    return { fileName: file.fileName.trim(), url: file.url.trim(), key: file.key.trim() };
}

async function addPayment(req: AuthenticatedRequest, res: Response, kind: "customerPayments" | "labPayments") {
    const order = await findOrder(String(req.params.id || ""));
    if (!order) return res.status(404).json({ status: false, message: "Order not found" });
    const type = String(req.body?.type || "").trim();
    const reference = String(req.body?.reference || "").trim();
    const amountPaise = toPaise(req.body?.amount);
    if (!PAYMENT_TYPES.includes(type)) return res.status(400).json({ status: false, message: "Payment type is not supported" });
    if (!reference) return res.status(400).json({ status: false, message: "A transaction reference is required" });
    if (amountPaise === undefined || amountPaise === 0) return res.status(400).json({ status: false, message: "Amount must be a non-zero number" });
    if (amountPaise < 0 && type !== "reversal") return res.status(400).json({ status: false, message: "Only a reversal can reduce the balance" });
    const payments = order[kind];
    if (payments.some((payment) => payment.reference === reference && payment.type !== "reversal")) {
        return res.status(409).json({ status: false, message: "This transaction reference is already recorded" });
    }
    if (kind === "labPayments" && order.complianceStatus !== "approved" && order.complianceStatus !== "closed") {
        return res.status(400).json({ status: false, message: "Laboratory payments can be recorded after approval" });
    }
    const nextReceived = paymentPaise(payments, ["verified", "pending"]) + (type === "reversal" ? -Math.abs(amountPaise) : amountPaise);
    if (kind === "customerPayments") {
        const quotationPaise = Math.round(Number(order.quotationPrice || 0) * 100);
        if (nextReceived > quotationPaise) return res.status(400).json({ status: false, message: "Customer receipts cannot exceed the quotation price" });
    } else {
        if (nextReceived > Number(order.labPoAmountPaise || 0)) {
            return res.status(400).json({ status: false, message: "Laboratory payments cannot exceed the PO amount" });
        }
    }
    if (type === "reversal" && !payments.some((payment) => payment.reference === String(req.body?.reversesReference || reference) && payment.type !== "reversal")) {
        return res.status(400).json({ status: false, message: "A reversal must name an existing payment reference" });
    }
    payments.push({
        amountPaise: type === "reversal" ? Math.abs(amountPaise) : amountPaise,
        paidAt: req.body?.paidAt && !Number.isNaN(Date.parse(String(req.body.paidAt))) ? new Date(String(req.body.paidAt)) : new Date(),
        type,
        reference: type === "reversal" ? `${reference}-reversal-${payments.length + 1}` : reference,
        mode: String(req.body?.mode || "").trim(),
        receipt: readReceipt(req.body?.receipt),
        recordedBy: new mongoose.Types.ObjectId(actorId(req)),
        verificationStatus: "pending",
    });
    pushActivity(order, kind === "customerPayments" ? "customer_payment" : "lab_payment", actorId(req), order.complianceStatus, order.complianceStatus, reference);
    await order.save();
    return res.status(201).json({ status: true, message: "Payment recorded", data: order, financials: financials(order) });
}

export const addCustomerPayment = async (req: AuthenticatedRequest, res: Response) => {
    try {
        return await addPayment(req, res, "customerPayments");
    } catch (error) {
        logger.error("Error recording customer payment", { error });
        return res.status(500).json({ status: false, message: "Failed to record customer payment" });
    }
};

export const addLabPayment = async (req: AuthenticatedRequest, res: Response) => {
    try {
        return await addPayment(req, res, "labPayments");
    } catch (error) {
        logger.error("Error recording laboratory payment", { error });
        return res.status(500).json({ status: false, message: "Failed to record laboratory payment" });
    }
};

export const verifyCompliancePayment = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const order = await findOrder(String(req.params.id || ""));
        if (!order) return res.status(404).json({ status: false, message: "Order not found" });
        const kind = req.params.kind === "lab" ? "labPayments" : "customerPayments";
        const payment = order[kind].find((item) => String(item._id) === String(req.params.paymentId || ""));
        if (!payment) return res.status(404).json({ status: false, message: "Payment not found" });
        const decision = String(req.body?.status || "");
        if (!["verified", "rejected"].includes(decision)) {
            return res.status(400).json({ status: false, message: "Status must be verified or rejected" });
        }
        if (payment.verificationStatus === "verified") {
            return res.status(409).json({ status: false, message: "This payment is already verified" });
        }
        payment.verificationStatus = decision;
        pushActivity(order, "payment_verified", actorId(req), order.complianceStatus, order.complianceStatus, payment.reference);
        await order.save();
        return res.status(200).json({ status: true, message: "Payment updated", data: order, financials: financials(order) });
    } catch (error) {
        logger.error("Error verifying payment", { error });
        return res.status(500).json({ status: false, message: "Failed to update payment" });
    }
};

export const setLabPoAmount = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const order = await findOrder(String(req.params.id || ""));
        if (!order) return res.status(404).json({ status: false, message: "Order not found" });
        const amountPaise = toPaise(req.body?.amount);
        if (amountPaise === undefined || amountPaise < 0) {
            return res.status(400).json({ status: false, message: "PO amount must be a non-negative number" });
        }
        order.labPoAmountPaise = amountPaise;
        pushActivity(order, "lab_po_set", actorId(req), order.complianceStatus, order.complianceStatus, String(req.body?.amount || ""));
        await order.save();
        return res.status(200).json({ status: true, message: "Laboratory PO amount saved", data: order, financials: financials(order) });
    } catch (error) {
        logger.error("Error setting lab PO", { error });
        return res.status(500).json({ status: false, message: "Failed to save laboratory PO amount" });
    }
};

export const addTestingEvent = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const order = await findOrder(String(req.params.id || ""));
        if (!order) return res.status(404).json({ status: false, message: "Order not found" });
        const stage = String(req.body?.stage || "").trim();
        if (!TESTING_STAGES.includes(stage)) return res.status(400).json({ status: false, message: "Testing stage is not supported" });
        order.testingEvents.push({
            stage,
            at: new Date(),
            user: new mongoose.Types.ObjectId(actorId(req)),
            remarks: String(req.body?.remarks || "").trim(),
            document: readReceipt(req.body?.document),
        });
        const nextStatus = stage === "Testing Closed" ? "closed" : order.complianceStatus;
        const previous = order.complianceStatus;
        if (nextStatus === "closed" && previous === "approved") order.complianceStatus = "closed";
        pushActivity(order, "testing_updated", actorId(req), previous, order.complianceStatus, stage);
        await order.save();
        return res.status(201).json({ status: true, message: "Testing event recorded", data: order });
    } catch (error) {
        logger.error("Error recording testing event", { error });
        return res.status(500).json({ status: false, message: "Failed to record testing event" });
    }
};
