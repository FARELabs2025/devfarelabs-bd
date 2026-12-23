import mongoose, { Document, Schema } from "mongoose";
import moment from "moment-timezone";
import { string } from "zod";

const IST_TIMEZONE = "Asia/Kolkata";

export type Status = 'schedule' | 'draft' | 'ssf_generated';

export enum SAMPLING_RECEIVING_METHOD {
    COURIER = 'courier',
    SAMPLING = 'sampling',
    PICKUP = 'pickup',
    IN_HAND = 'inHand',
}

function nowIST() {
    return moment().tz(IST_TIMEZONE).toDate();
}

function formatIST(date: Date) {
    return moment(date).tz(IST_TIMEZONE).format("YYYY-MM-DD HH:mm:ss");
}

const EXPORT_RELATED_PURPOSES = new Set([
    "eic",
    "eu",
    "pre_export",
    "export",
    "apeda",
    "EIC",
    "EU",
    "Export",
    "APEDA",
]);

function isExportRelatedPurpose(purpose?: string | null) {
    if (!purpose) return false;
    return EXPORT_RELATED_PURPOSES.has(purpose);
}


export interface Annexture {
    // Exporter Details
    exporterName?: string;
    exprtAddress?: string;
    processorCode?: string;

    // Importer Details
    importerName?: string;
    importerAddress?: string;

    // General Information
    eicApprovalNo?: string;
    invoiceNumberExport?: string;
    purchaseOrderNo?: string;
    nameOfProduct?: string;
    dateOfSampling?: string;
    dateOfSamplingReceipt?: string;
    conditionOfSample?: string;
    typeOfProduct?: string;
    typeOfPacking?: string;
    netWeightConsignment?: string;
    batchNoConsignment?: string;
    codeCoveredConsignment?: string;
    gradeConsignment?: string;
    aquacultureRegNo?: string;
    casesSelectedForSampling?: string;
    sampledCasesSealNo?: string;
    sampledBy?: string;
    exportCountry?: string;
}

export interface Parameter {
    name: string;
    method?: string;
    isOutOfScope?: boolean;
}

export interface CustomField {
    key: string;
    value: string;
}

export interface SampleItem {
    sampleName: string;
    noOfSamples: string;
    transportationCondition: string;
    documentTitle: string;
    documentFileName: string;
    parameters: Parameter[];
    customFields?: CustomField[];
    batchNo?: string;
    mfgDate?: string;
    expDate?: string;
    invoiceNo?: string;
    isOutOfScope?: boolean;
}

export interface Quotation {
    number: string;
    date: Date | string;
    url: string;
    key?: string;
    fileName?: string;
    updatedAt?: Date | string;
}

export interface AdditionalDocument {
    title?: string;
    fileName: string;
    url: string;
    key: string;
    contentType?: string;
    uploadedAt?: Date | string;
}

export interface ISampleForm extends Document {
    ssfNumber: string;
    userId: mongoose.Types.ObjectId;
    managerId: mongoose.Types.ObjectId;
    // Optional FK to customer_details - lets edit/clone select the exact
    // customer instead of matching on the companyName string. Optional so
    // existing records and manually-typed company names keep working.
    customerId?: mongoose.Types.ObjectId;
    companyName: string;
    bookingDate: Date | string;
    samplingDate: Date | string;
    quotation?: Quotation;
    samplingAddress: mongoose.Types.ObjectId;
    reportingAddress: mongoose.Types.ObjectId;
    invoiceAddress: mongoose.Types.ObjectId;
    courierAddress: mongoose.Types.ObjectId;
    consultant: string;
    gstNumber: string;
    sourceOfLead: string;
    purposeOfTesting: "customer_compliance" | "tea_board" | "eic" | "fssai" | "fso_surveillance" | "import_surveillance" | "eu" | "pre_export" | "apeda" | "iopepc" | "return_consignment" | "others" | "export" | "tea" | "iopec";
    purposeOfTestingOther: string;
    export?: string;
    exportSubtype?: string;
    fssaiSubtype?: string;
    exportCountry: string;
    annexture: Annexture;
    eic: boolean;
    batchNo: string;
    mfgDate: string;
    expDate: string;
    invoiceNo: string;

    contactPersonOne: mongoose.Types.ObjectId,
    contactPersonTwo: mongoose.Types.ObjectId,
    contactPersonThree: mongoose.Types.ObjectId,

    sampleReceivingMethod: SAMPLING_RECEIVING_METHOD;
    awbNumber: string;
    entryId?: mongoose.Types.ObjectId;
    executiveId?: mongoose.Types.ObjectId;
    samplingExecutiveName: string;
    samplingExecutiveMobile: string;
    sampleCollectionMethod: string;
    typeOfSample: string;
    conformity: boolean;
    otherInstructions: string;
    documents: string;
    additionalDocuments?: AdditionalDocument[];
    samples: SampleItem[];

    bookingLocation: "L-17" | "D-28";

    status: Status;
    safeDelete: boolean;

    createdAt: Date | string;
    updatedAt: Date | string;
}

const sampleForm: Schema = new Schema(
    {
        ssfNumber: {
            type: String,
            required: true,
            trim: true,
            // unique: true, // Removed unique constraint to allow draft numbers
            validate: {
                validator: async function(value: string) {
                    // Only enforce uniqueness for non-draft SSF numbers
                    if (value.startsWith('DRAFT-')) {
                        return true; // Draft numbers don't need to be unique
                    }
                    
                    // Get the document ID - handle both new and update scenarios
                    let docId = this._id;
                    
                    // During findByIdAndUpdate, this might be the query object
                    // Try to get the ID from various possible contexts
                    if (!docId && (this as any).getQuery) {
                        const query = (this as any).getQuery();
                        docId = query?._id;
                    }
                    
                    // Build query to check for existing SSF number
                    const query: any = { 
                        ssfNumber: value
                    };
                    
                    // Exclude current document if we have an ID
                    if (docId) {
                        query._id = { $ne: docId };
                    }
                    
                    // Check if a non-draft SSF number already exists
                    const existingSSF = await mongoose.models.sampleform.findOne(query);
                    return !existingSSF;
                },
                message: 'SSF Number already exists'
            }
        },
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "userDetails",
            required: true
        },
        managerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'userDetails',
            required: true,
        },
        customerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "customer_details",
            required: false,
        },
        companyName: {
            type: String,
            required: true,
            trim: true,
        },
        bookingDate: {
            type: Date,
            required: true,
        },
        samplingDate: {
            type: Date,
            required: true,
        },
        quotation: {
            number: {
                type: String,
                trim: true,
            },
            date: {
                type: Date,
            },
            url: {
                type: String,
                trim: true,
            },
            key: {
                type: String,
                trim: true,
            },
            fileName: {
                type: String,
                trim: true,
            },
            updatedAt: {
                type: Date,
                default: nowIST,
            },
        },
        samplingAddress: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "addresses",
            required: true,
        },
        reportingAddress: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "addresses",
            // required: true
        },
        invoiceAddress: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "addresses",
            // required: true
        },
        courierAddress: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "addresses",
            // required: true
        },
        consultant: {
            type: String,
            trim: true,
        },
        gstNumber: {
            type: String,
            trim: true,
        },
        sourceOfLead: {
            type: String,
            trim: true,
            validate: {
                validator: function (value) {
                    const predefinedValues = ["justdial", "google_ads", "others"];
                    return !value || predefinedValues.includes(value) || typeof value === 'string';
                },
                message: 'sourceOfLead must be a valid string'
            }

        },
        purposeOfTesting: {
            type: String,
            required: true,
            trim: true,
        },
        purposeOfTestingOther: {
            type: String,
            trim: true,
        },
        export: {                           // pdf changes
            type: String,
            trim: true,
        },
        exportSubtype: {
            type: String,
            trim: true,
        },
        fssaiSubtype: {
            type: String,
            trim: true,
        },
        exportCountry: {
            type: String,
            trim: true,
        },
        annexture: {

            exporterName: String,
            exprtAddress: String,
            processorCode: String,
            importerName: String,
            importerAddress: String,
            eicApprovalNo: String,
            invoiceNumberExport: String,
            purchaseOrderNo: String,
            nameOfProduct: String,
            dateOfSampling: String,
            dateOfSamplingReceipt: String,
            conditionOfSample: String,
            typeOfProduct: String,
            typeOfPacking: String,
            netWeightConsignment: String,
            batchNoConsignment: String,
            codeCoveredConsignment: String,
            gradeConsignment: String,
            aquacultureRegNo: String,
            casesSelectedForSampling: String,
            sampledCasesSealNo: String,
            sampledBy: String,
            exportCountry: String,
        },
        eic: {
            type: Boolean,
            default: false,
        },
        batchNo: {
            type: String,
            trim: true,
        },
        mfgDate: {
            type: String,
            trim: true,
        },
        expDate: {
            type: String,
            trim: true,
        },
        invoiceNo: {
            type: String,
            trim: true,
        },
        contactPersonOne: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "contactdetails",
        },
        contactPersonTwo: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "contactdetails",
            required: false,
        },
        contactPersonThree: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "contactdetails",
            required: false,
        },
        sampleReceivingMethod: {
            type: String,
            enum: Object.values(SAMPLING_RECEIVING_METHOD),
            required: true
        },
        awbNumber: {
            type: String,
            trim: true,
        },
        entryId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Entry",
            required: false,
        },
        executiveId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Executive",
            required: false,
        },
        samplingExecutiveName: {
            type: String,
            trim: true,
        },
        samplingExecutiveMobile: {
            type: String,
            trim: true,
        },
        sampleCollectionMethod: {
            type: String,
            trim: true,
        },
        typeOfSample: {
            type: String,
            enum: ["regular", "firstTime", "annual", "repeated", "household", "compliance", "disputed", "project", "rd", "pt", "ilc", "inference"],
        },
        conformity: {
            type: Boolean,
            trim: true,
        },
        otherInstructions: {
            type: String,
            trim: true,
        },
        documents: {
            type: String,
            trim: true,
        },
        additionalDocuments: [
            {
                title: {
                    type: String,
                    trim: true,
                },
                fileName: {
                    type: String,
                    trim: true,
                    required: true,
                },
                url: {
                    type: String,
                    trim: true,
                    required: true,
                },
                key: {
                    type: String,
                    trim: true,
                    required: true,
                },
                contentType: {
                    type: String,
                    trim: true,
                },
                uploadedAt: {
                    type: Date,
                    default: nowIST,
                },
            },
        ],
        samples: [
            {
                sampleName: {
                    type: String,
                    required: true,
                    trim: true,
                },
                noOfSamples: {
                    type: String,
                    required: true,
                    trim: true,
                },
                transportationCondition: {
                    type: String,
                    trim: true,
                },
                documentTitle: {
                    type: String,
                    trim: true,
                },
                documentFileName: {
                    type: String,
                    trim: true,
                },
                parameters: [{
                    name: {
                        type: String,
                        required: true,
                        trim: true,
                    },
                    method: {
                        type: String,
                        trim: true,
                    },
                    isOutOfScope: {
                        type: Boolean,
                        default: false,
                    },
                }],
                customFields: [{
                    key: {
                        type: String,
                        trim: true,
                    },
                    value: {
                        type: String,
                        trim: true,
                    },
                }],
                isOutOfScope: {
                    type: Boolean,
                    default: false,
                },
                batchNo: {
                    type: String,
                    trim: true,
                },
                mfgDate: {
                    type: String,
                    trim: true,
                },
                expDate: {
                    type: String,
                    trim: true,
                },
                invoiceNo: {
                    type: String,
                    trim: true,
                },
            },
        ],
        bookingLocation: {
            type: String,
            enum: ["L-17", "D-28"],
            default: "L-17",
        },
        safeDelete: {
            type: Boolean,
            default: false,
        },
        status: {
            type: String,
            enum: ['schedule', 'draft', 'ssf_generated'],
            default: 'draft'
        },
        createdAt: {
            type: Date,
            default: nowIST
        },
        updatedAt: {
            type: Date,
            default: nowIST
        }
    },
    {
        versionKey: false,
        timestamps: {
            createdAt: true,
            updatedAt: true,
            currentTime: nowIST
        },
        strict: false,
        toJSON: {
            transform: function (doc, ret: any) {
                try {
                    if (ret.createdAt) ret.createdAt = formatIST(ret.createdAt);
                    if (ret.updatedAt) ret.updatedAt = formatIST(ret.updatedAt);
                    if (ret.bookingDate) ret.bookingDate = formatIST(ret.bookingDate);
                    if (ret.samplingDate) ret.samplingDate = formatIST(ret.samplingDate);
                    if (ret.quotation?.date) ret.quotation.date = formatIST(ret.quotation.date);
                    if (ret.quotation?.updatedAt) ret.quotation.updatedAt = formatIST(ret.quotation.updatedAt);
                } catch (error) {
                    console.error("Error in toJSON transform:", error);
                }
                return ret;
            }
        },
        toObject: {
            transform: function (doc, ret: any) {
                try {
                    if (ret.createdAt) ret.createdAt = formatIST(ret.createdAt);
                    if (ret.updatedAt) ret.updatedAt = formatIST(ret.updatedAt);
                    if (ret.bookingDate) ret.bookingDate = formatIST(ret.bookingDate);
                    if (ret.samplingDate) ret.samplingDate = formatIST(ret.samplingDate);
                    if (ret.quotation?.date) ret.quotation.date = formatIST(ret.quotation.date);
                    if (ret.quotation?.updatedAt) ret.quotation.updatedAt = formatIST(ret.quotation.updatedAt);
                } catch (error) {
                    console.error("Error in toObject transform:", error);
                }
                return ret;
            }
        }
    }
);

sampleForm.pre('save', function (next) {
    const purposeOfTesting = this.purposeOfTesting as string;

    if (!isExportRelatedPurpose(purposeOfTesting)) {
        this.annexture = undefined;
        this.eic = false;
    }

    const method = this.sampleReceivingMethod as string;

    if (method === SAMPLING_RECEIVING_METHOD.COURIER && !this.awbNumber) {
        return next(new Error('AWB Number is required when sample receiving method is courier'));
    }

    const isDraft = this.status === "draft";

    if (
        !isDraft &&
        (method === SAMPLING_RECEIVING_METHOD.COURIER || method === SAMPLING_RECEIVING_METHOD.IN_HAND) &&
        !this.entryId
    ) {
        return next(new Error('Entry number is required when sample receiving method is courier or in hand'));
    }

    if (
        !isDraft &&
        (method === SAMPLING_RECEIVING_METHOD.PICKUP || method === SAMPLING_RECEIVING_METHOD.SAMPLING) &&
        !this.executiveId
    ) {
        return next(new Error('Sampling executive is required when sample receiving method is pickup or sampling'));
    }

    if (method !== SAMPLING_RECEIVING_METHOD.COURIER) {
        this.awbNumber = undefined;
    }

    if (method !== SAMPLING_RECEIVING_METHOD.COURIER && method !== SAMPLING_RECEIVING_METHOD.IN_HAND) {
        this.entryId = undefined;
    }

    if (method !== SAMPLING_RECEIVING_METHOD.PICKUP && method !== SAMPLING_RECEIVING_METHOD.SAMPLING) {
        this.executiveId = undefined;
        this.samplingExecutiveName = undefined;
        this.samplingExecutiveMobile = undefined;
    }

    next();
});

// Pre-update hook to handle annexure clearing for non-export purposes
sampleForm.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], async function (next) {
    const update = this.getUpdate() as any;
    const purposeOfTesting = update?.$set?.purposeOfTesting || update?.purposeOfTesting;
    
    if (purposeOfTesting !== undefined) {
        if (!isExportRelatedPurpose(purposeOfTesting)) {
            // Clear annexure and eic for non-export purposes
            if (update.$set) {
                update.$set.annexture = undefined;
                update.$set.eic = false;
            } else {
                update.annexture = undefined;
                update.eic = false;
            }
        }
    }
    
    next();
});

// Pre-update hook to validate SSF number uniqueness during updates
sampleForm.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], async function (next) {
    const update = this.getUpdate() as any;
    
    // Get the new SSF number from update (handle both $set and direct updates)
    let newSsfNumber: string | undefined;
    
    if (update && update.$set && update.$set.ssfNumber) {
        newSsfNumber = update.$set.ssfNumber;
    } else if (update && update.ssfNumber) {
        newSsfNumber = update.ssfNumber;
    }
    
    // Only validate if ssfNumber is being updated
    if (newSsfNumber) {
        // Skip validation for draft numbers
        if (newSsfNumber.startsWith('DRAFT-')) {
            return next();
        }
        
        // Get the document ID from the query
        const query = this.getQuery();
        const docId = query._id;
        
        // Check if SSF number already exists (excluding current document)
        const existingSSF = await mongoose.models.sampleform.findOne({
            ssfNumber: newSsfNumber,
            _id: { $ne: docId }
        });
        
        if (existingSSF) {
            return next(new Error('SSF Number already exists'));
        }
    }
    
    next();
});

export default mongoose.model<ISampleForm>("sampleform", sampleForm);
