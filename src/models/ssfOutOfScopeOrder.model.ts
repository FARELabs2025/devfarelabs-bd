import mongoose, { Document, Schema } from "mongoose";

export interface IOrderFile {
    fileName: string;
    url: string;
    key: string;
}

export interface IComplianceActivity {
    _id?: mongoose.Types.ObjectId;
    action: string;
    user?: mongoose.Types.ObjectId | string;
    at: Date;
    remarks: string;
    previousStatus: string;
    nextStatus: string;
    category?: string;
}

export interface IComplianceDocument extends IOrderFile {
    _id?: mongoose.Types.ObjectId;
    category: string;
    verificationStatus: string;
    uploadedBy?: mongoose.Types.ObjectId;
    size: number;
    rejectionReason: string;
    uploadedAt: Date;
}

export interface ICompliancePayment {
    _id?: mongoose.Types.ObjectId;
    amountPaise: number;
    paidAt: Date;
    type: string;
    reference: string;
    mode: string;
    receipt?: IOrderFile;
    recordedBy?: mongoose.Types.ObjectId;
    verificationStatus: string;
}

export interface ITestingEvent {
    _id?: mongoose.Types.ObjectId;
    stage: string;
    at: Date;
    user?: mongoose.Types.ObjectId;
    remarks: string;
    document?: IOrderFile;
}

export interface IOrderParameter {
    name: string;
    rate: number;
    detailRate: number;
    gstPercent: number;
    amount: number;
}

export interface IOutOfScopeSample {
    sampleName: string;
    parameters: IOrderParameter[];
    qty: number;
    rate: number;
    gstPercent: number;
    amount: number;
}

export interface IPurchaseOrderLine {
    description: string;
    make: string;
    productCode: string;
    qty: number;
    rate: number;
    discountPercent: number;
    gstPercent: number;
    amount: number;
}

export interface IPurchaseOrder {
    poNumber: string;
    poDate: Date;
    scope: string;
    departmentLocation: string;
    shipToName: string;
    shipToAddress: string;
    shipToGst: string;
    lines: IPurchaseOrderLine[];
    packingAmount: number;
    adjustment: number;
    createdBy?: mongoose.Types.ObjectId;
    createdAt?: Date;
}

export interface ISsfOutOfScopeOrder extends Document {
    ssfId?: mongoose.Types.ObjectId;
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
    indentNo: string;
    status: string;
    quotationPrice: number;
    indentPrice: number;
    margin: number;
    advanceReceived: number;
    complianceStatus: string;
    approvedBy?: mongoose.Types.ObjectId;
    approvedAt?: Date;
    rejectionReason: string;
    activity: IComplianceActivity[];
    documents: IComplianceDocument[];
    customerPayments: ICompliancePayment[];
    labPayments: ICompliancePayment[];
    testingEvents: ITestingEvent[];
    labPoAmountPaise: number;
    purchaseOrder?: IPurchaseOrder;
    createdBy: mongoose.Types.ObjectId;
    safeDelete: boolean;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
}

function paymentSchema() {
    return new Schema<ICompliancePayment>(
        {
            amountPaise: { type: Number, required: true },
            paidAt: { type: Date, required: true },
            type: { type: String, required: true, trim: true },
            reference: { type: String, required: true, trim: true },
            mode: { type: String, trim: true, default: "" },
            receipt: { type: fileSchema },
            recordedBy: { type: Schema.Types.ObjectId, ref: "userDetails" },
            verificationStatus: { type: String, trim: true, default: "pending" },
        },
        { _id: true }
    );
}

const fileSchema = new Schema<IOrderFile>(
    {
        fileName: { type: String, required: true, trim: true },
        url: { type: String, required: true, trim: true },
        key: { type: String, required: true, trim: true },
    },
    { _id: false }
);

const parameterSchema = new Schema<IOrderParameter>(
    {
        name: { type: String, required: true, trim: true },
        rate: { type: Number, required: true, min: 0, default: 0 },
        detailRate: { type: Number, min: 0 },
        gstPercent: { type: Number, min: 0 },
        amount: { type: Number, min: 0 },
    },
    { _id: false }
);

const purchaseOrderLineSchema = new Schema<IPurchaseOrderLine>(
    {
        description: { type: String, required: true, trim: true },
        make: { type: String, trim: true, default: "" },
        productCode: { type: String, trim: true, default: "" },
        qty: { type: Number, required: true, min: 0 },
        rate: { type: Number, required: true, min: 0 },
        discountPercent: { type: Number, min: 0, max: 100, default: 0 },
        gstPercent: { type: Number, min: 0, default: 0 },
        amount: { type: Number, required: true, min: 0 },
    },
    { _id: false }
);

const purchaseOrderSchema = new Schema<IPurchaseOrder>(
    {
        poNumber: { type: String, required: true, trim: true },
        poDate: { type: Date, required: true },
        scope: { type: String, required: true, trim: true },
        departmentLocation: { type: String, required: true, trim: true },
        shipToName: { type: String, required: true, trim: true },
        shipToAddress: { type: String, required: true, trim: true },
        shipToGst: { type: String, required: true, trim: true },
        lines: {
            type: [purchaseOrderLineSchema],
            required: true,
            validate: {
                validator: (lines: IPurchaseOrderLine[]) => Array.isArray(lines) && lines.length > 0,
                message: "At least one item is required",
            },
        },
        packingAmount: { type: Number, min: 0, default: 0 },
        adjustment: { type: Number, default: 0 },
        createdBy: { type: Schema.Types.ObjectId, ref: "userDetails" },
    },
    { _id: false, timestamps: { createdAt: true, updatedAt: false } }
);

const sampleSchema = new Schema<IOutOfScopeSample>(
    {
        sampleName: { type: String, required: true, trim: true },
        parameters: {
            type: [parameterSchema],
            required: true,
            validate: {
                validator: (values: IOrderParameter[]) =>
                    Array.isArray(values) && values.some((value) => value.name?.trim()),
                message: "At least one parameter is required",
            },
        },
        qty: { type: Number, required: true, min: 0 },
        rate: { type: Number, required: true, min: 0 },
        gstPercent: { type: Number, required: true, min: 0, default: 0 },
        amount: { type: Number, required: true, min: 0 },
    },
    { _id: false }
);

const ssfOutOfScopeOrderSchema = new Schema<ISsfOutOfScopeOrder>(
    {
        ssfId: {
            type: Schema.Types.ObjectId,
            ref: "sampleform",
        },
        ssfNumber: { type: String, trim: true, default: "" },
        quotationNumber: { type: String, trim: true, default: "" },
        quotationDate: { type: Date },
        quotationFile: { type: fileSchema },
        paymentProofFile: { type: fileSchema },
        customerName: { type: String, trim: true, default: "" },
        companyName: { type: String, required: true, trim: true },
        address: { type: String, required: true, trim: true },
        bankAccount: { type: String, trim: true, default: "" },
        ifsc: { type: String, trim: true, default: "" },
        branchName: { type: String, trim: true, default: "" },
        gstNumber: { type: String, trim: true, default: "" },
        indentDate: { type: Date, required: true },
        placeOfSupply: { type: String, required: true, trim: true },
        contactNo: { type: String, required: true, trim: true },
        subject: { type: String, required: true, trim: true },
        indentNo: { type: String, trim: true, default: "" },
        status: { type: String, trim: true, default: "" },
        quotationPrice: { type: Number, default: 0 },
        indentPrice: { type: Number, default: 0 },
        margin: { type: Number, default: 0 },
        advanceReceived: { type: Number, default: 0, min: 0 },
        complianceStatus: { type: String, trim: true, default: "generated_before_compliance" },
        approvedBy: { type: Schema.Types.ObjectId, ref: "userDetails" },
        approvedAt: { type: Date },
        rejectionReason: { type: String, trim: true, default: "" },
        activity: {
            type: [{
                action: { type: String, required: true, trim: true },
                user: { type: Schema.Types.ObjectId, ref: "userDetails" },
                at: { type: Date, default: Date.now },
                remarks: { type: String, trim: true, default: "" },
                previousStatus: { type: String, trim: true, default: "" },
                nextStatus: { type: String, trim: true, default: "" },
                category: { type: String, trim: true, default: "" },
            }],
            default: [],
        },
        documents: {
            type: [{
                fileName: { type: String, required: true, trim: true },
                url: { type: String, required: true, trim: true },
                key: { type: String, required: true, trim: true },
                category: { type: String, trim: true, default: "supporting" },
                verificationStatus: { type: String, trim: true, default: "pending" },
                uploadedBy: { type: Schema.Types.ObjectId, ref: "userDetails" },
                size: { type: Number, default: 0 },
                rejectionReason: { type: String, trim: true, default: "" },
                uploadedAt: { type: Date, default: Date.now },
            }],
            default: [],
        },
        customerPayments: { type: [paymentSchema()], default: [] },
        labPayments: { type: [paymentSchema()], default: [] },
        testingEvents: {
            type: [{
                stage: { type: String, required: true, trim: true },
                at: { type: Date, default: Date.now },
                user: { type: Schema.Types.ObjectId, ref: "userDetails" },
                remarks: { type: String, trim: true, default: "" },
                document: { type: fileSchema },
            }],
            default: [],
        },
        labPoAmountPaise: { type: Number, min: 0, default: 0 },
        purchaseOrder: { type: purchaseOrderSchema },
        samples: {
            type: [sampleSchema],
            required: true,
            validate: {
                validator: (samples: IOutOfScopeSample[]) =>
                    Array.isArray(samples) && samples.length > 0,
                message: "At least one sample is required",
            },
        },
        createdBy: {
            type: Schema.Types.ObjectId,
            ref: "userDetails",
            required: true,
        },
        safeDelete: { type: Boolean, default: false },
        isActive: { type: Boolean, default: true },
    },
    {
        timestamps: true,
        versionKey: false,
        collection: "ssfOutOfScopeOrder",
    }
);

ssfOutOfScopeOrderSchema.index(
    { ssfId: 1 },
    { unique: true, partialFilterExpression: { safeDelete: false, ssfId: { $type: "objectId" } } }
);
ssfOutOfScopeOrderSchema.index({ complianceStatus: 1, indentDate: -1 });
ssfOutOfScopeOrderSchema.index({ indentNo: 1 });
ssfOutOfScopeOrderSchema.index(
    { "purchaseOrder.poNumber": 1 },
    {
        unique: true,
        partialFilterExpression: { "purchaseOrder.poNumber": { $type: "string", $gt: "" } },
    }
);
ssfOutOfScopeOrderSchema.index({ createdBy: 1, createdAt: -1 });

export default mongoose.model<ISsfOutOfScopeOrder>("ssfOutOfScopeOrder", ssfOutOfScopeOrderSchema);
