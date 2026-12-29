import { Request, Response } from "express";
import logger from "../../utils/logger";
import SampleForm, { SAMPLING_RECEIVING_METHOD } from "../../models/sampleForm.model";
import SsfOutOfScopeOrder from "../../models/ssfOutOfScopeOrder.model";
import { ObjectId } from "mongodb";
import userDetailsModel from "../../models/userDetails.model";
import addressModel from "../../models/address.model";
import contactDetailsModel from "../../models/contactDetails.model";
import path from "path";
import fs from "fs";
import moment from "moment-timezone";
import { sampleFormSchema, SampleFormInput } from "../../validators/sampleFormValidator";
import { resolveEntryAndExecutive } from "../../utils/entryExecutive";
import { uploadQuotationToS3 } from "../../services/quotationStorageService";
import { uploadAdditionalDocToS3, getAdditionalDocBuffer } from "../../services/additionalDocStorageService";
import { PDFDocument } from "pdf-lib";

const IST_TIMEZONE = "Asia/Kolkata";

function nowIST() {
    return moment().tz(IST_TIMEZONE).toDate();
}

function resolveGeneratedStatus(status: string, sampleReceivingMethod?: string) {
    if (status === "draft") {
        return status;
    }

    const method = String(sampleReceivingMethod || "").toLowerCase();
    if (
        method === SAMPLING_RECEIVING_METHOD.SAMPLING ||
        method === SAMPLING_RECEIVING_METHOD.PICKUP
    ) {
        return "schedule";
    }

    return "ssf_generated";
}

/**
 * Appends additional SSF documents (PDF pages verbatim, images on a new A4
 * page) to the end of the generated SSF PDF. Each document is fetched from
 * S3 individually and wrapped in its own try/catch so a missing or corrupt
 * attachment is skipped with a log entry instead of failing the download.
 */
async function appendAdditionalDocumentsToPdf(
    baseBuffer: Buffer,
    additionalDocuments: Array<{ key?: string; fileName?: string; contentType?: string; title?: string }> | undefined
): Promise<Buffer> {
    if (!additionalDocuments || additionalDocuments.length === 0) {
        return baseBuffer;
    }

    try {
        const mainDoc = await PDFDocument.load(baseBuffer);

        for (const doc of additionalDocuments) {
            if (!doc?.key) continue;

            try {
                const fileBytes = await getAdditionalDocBuffer(doc.key);
                const contentType = (doc.contentType || '').toLowerCase();
                const fileNameLower = (doc.fileName || '').toLowerCase();

                const isPdf = contentType.includes('pdf') || fileNameLower.endsWith('.pdf');
                const isPng = contentType.includes('png') || fileNameLower.endsWith('.png');
                const isJpg =
                    contentType.includes('jpeg') ||
                    contentType.includes('jpg') ||
                    /\.(jpe?g)$/i.test(fileNameLower);

                if (isPdf) {
                    const attachedDoc = await PDFDocument.load(fileBytes);
                    const copiedPages = await mainDoc.copyPages(attachedDoc, attachedDoc.getPageIndices());
                    copiedPages.forEach((copiedPage) => mainDoc.addPage(copiedPage));
                } else if (isPng || isJpg) {
                    const image = isPng
                        ? await mainDoc.embedPng(fileBytes)
                        : await mainDoc.embedJpg(fileBytes);

                    // A4 page size in points, matching the margins used for the base SSF PDF
                    const pageWidth = 595.28;
                    const pageHeight = 841.89;
                    const margin = 30;
                    const maxWidth = pageWidth - margin * 2;
                    const maxHeight = pageHeight - margin * 2;

                    const scale = Math.min(maxWidth / image.width, maxHeight / image.height, 1);
                    const drawWidth = image.width * scale;
                    const drawHeight = image.height * scale;

                    const imagePage = mainDoc.addPage([pageWidth, pageHeight]);
                    imagePage.drawImage(image, {
                        x: (pageWidth - drawWidth) / 2,
                        y: (pageHeight - drawHeight) / 2,
                        width: drawWidth,
                        height: drawHeight,
                    });
                } else {
                    logger.warn("Skipping additional document with unsupported type", {
                        service: "sample",
                        fileName: doc.fileName,
                        contentType: doc.contentType,
                    });
                }
            } catch (docError) {
                logger.warn("Failed to append additional document to SSF PDF, skipping", {
                    service: "sample",
                    fileName: doc?.fileName,
                    key: doc?.key,
                    error: docError instanceof Error ? docError.message : String(docError),
                });
            }
        }

        const mergedBytes = await mainDoc.save();
        return Buffer.from(mergedBytes);
    } catch (mergeError) {
        logger.error("Failed to merge additional documents into SSF PDF", {
            service: "sample",
            error: mergeError instanceof Error ? mergeError.message : String(mergeError),
        });
        return baseBuffer;
    }
}

function buildQuotationData(quotation: {
    number?: string;
    date?: string | Date;
    url?: string;
    key?: string;
    fileName?: string;
} | undefined) {
    if (!quotation?.number || !quotation?.date) {
        return undefined;
    }
    return {
        number: quotation.number.trim(),
        date: quotation.date,
        url: quotation.url?.trim() || "",
        key: quotation.key?.trim() || "",
        fileName: quotation.fileName?.trim() || "",
        updatedAt: nowIST(),
    };
}

type AddressInput = {
    fullAddress: string;
    state: string;
    district: string;
    pincode: string;
    country: string;
    latitude?: number;
    longitude?: number;
    addressType: string;
};

type ContactInput = {
    name?: string;
    email?: string;
    mobile?: string;
    designation?: string;
};

const findOrCreateAddress = async (addressDetails: AddressInput) => {
    const existingAddress = await addressModel.findOne({
        fullAddress: addressDetails.fullAddress,
        state: addressDetails.state,
        district: addressDetails.district,
        pincode: addressDetails.pincode,
        country: addressDetails.country,
        addressType: addressDetails.addressType,
    });

    if (existingAddress) {
        if (
            typeof addressDetails.latitude === "number" &&
            typeof addressDetails.longitude === "number"
        ) {
            existingAddress.latitude = addressDetails.latitude;
            existingAddress.longitude = addressDetails.longitude;
            await existingAddress.save();
        }
        return existingAddress._id;
    }

    const newAddress = new addressModel(addressDetails);
    const savedAddress = await newAddress.save();
    return savedAddress._id;
};

const findOrCreateContact = async (contactDetails: ContactInput | null | undefined) => {
    if (!contactDetails) return null;

    const name = (contactDetails.name || "").trim();
    const mobile = (contactDetails.mobile || "").trim();
    let email = (contactDetails.email || "").trim();

    // Treat common placeholders as no email
    const emailPlaceholderValues = new Set(["N/A", "n/a", "NA", "na", ""]);
    if (emailPlaceholderValues.has(email)) {
        email = "";
    }

    // Require at least name and mobile to create or look up a contact
    if (!name || !mobile) {
        return null;
    }

    const query: any = { name, mobile };
    if (email) {
        query.email = email;
    }

    const existingContact = await contactDetailsModel.findOne(query);
    if (existingContact) {
        // Update designation if it's provided and different
        if (contactDetails.designation && existingContact.designation !== contactDetails.designation) {
            existingContact.designation = contactDetails.designation;
            await existingContact.save();
        }
        return existingContact._id;
    }

    const newContactPayload: any = { name, mobile };
    if (email) newContactPayload.email = email;
    if (contactDetails.designation) newContactPayload.designation = contactDetails.designation;

    const newContact = new contactDetailsModel(newContactPayload);
    const savedContact = await newContact.save();
    return savedContact._id;
};

// Helper function to map purpose of testing enum values to display labels
function getPurposeOfTestingDisplayLabel(purpose: string, purposeOther?: string): string {
    const purposeMap: { [key: string]: string } = {
        "customer_compliance": "Customer Compliance",
        "tea_board": "Tea Board",
        "eic": "EIC",
        "fssai": "FSSAI",
        "fso_surveillance": "FSO Surveillance",
        "import_surveillance": "Import Surveillance",
        "eu": "EU",
        "pre_export": "Pre Export",
        "apeda": "APEDA",
        "iopepc": "IOPEPC",
        "return_consignment": "Return Consignment",
        "others": purposeOther ? `Others - ${purposeOther}` : "Others",
        // Legacy values for backward compatibility
        "export": "Export",
        "tea": "Tea Board",
        "iopec": "IOPEC"
    };

    return purposeMap[purpose] || purpose;
}

// PDF update start

function getExportTypeDisplayLabel(exportType?: string): string {
    const exportTypeMap: { [key: string]: string } = {
        "pre_export": "Pre Export Testing",
        "return_consignment": "Return Consignment",
        "customer_compliance": "Customer Compliance",
        "Customer_compliance": "Customer Compliance",
    };
    if (!exportType) return "";
    return exportTypeMap[exportType] || exportType;
 }
// pdf update end

function getFssaiSubtypeDisplayLabel(fssaiSubtype?: string): string {
    const fssaiSubtypeMap: { [key: string]: string } = {
        surveillance: "Surveillance",
        enforcement: "Enforcement",
        import: "Import",
        fbo_sample: "FBO-Sample",
    };
    if (!fssaiSubtype) return "";
    return fssaiSubtypeMap[fssaiSubtype] || fssaiSubtype;
}

function getSampleTypeDisplayLabel(sampleType?: string): string {
    const sampleTypeMap: { [key: string]: string } = {
        regular: "Regular",
        firstTime: "First Time",
        annual: "Annual",
        repeated: "Repeated",
        household: "Household",
        compliance: "Compliance",
        disputed: "Disputed",
        project: "Project",
        rd: "RD",
        pt: "PT",
        ilc: "ILC",
        inference: "Inference",
    };
    if (!sampleType) return "";
    return sampleTypeMap[sampleType] || sampleType;
}


async function createSSF(sampleReceivingMethod: string, fullName: string, bookingDate?: Date | string, bookingLocation: string = "L-17") {
    const locationCode = bookingLocation === "D-28" ? "D28" : "L17";
    const prefix = `FL/SSF/${locationCode}/`;

    // Use booking date for SSF number generation (not current date)
    // If bookingDate is provided, use it; otherwise fall back to current date
    let dateToUse: moment.Moment;
    
    if (bookingDate) {
        // Parse booking date and use Asia/Kolkata timezone
        dateToUse = moment(bookingDate).tz("Asia/Kolkata");
    } else {
        // Fallback to current date
        dateToUse = moment().tz("Asia/Kolkata");
    }
    
    const year = dateToUse.format("YY");
    const month = dateToUse.format("MM");
    const day = dateToUse.format("DD");
    const datePart = `${year}${month}${day}`;

    // Validate and normalize sample receiving method
    const methodCode =
        sampleReceivingMethod?.toLowerCase() === "courier" ? "C" : "S";

    // Extract initials with proper validation
    const trimmedName = (fullName || "").trim();
    if (!trimmedName) {
        throw new Error("Full name is required for SSF number generation");
    }

    const nameParts = trimmedName.split(" ").filter(Boolean);
    let initials = "";

    if (nameParts.length === 1) {
        initials = nameParts[0][0].toUpperCase();
    } else if (nameParts.length >= 2) {
        initials = nameParts[0][0].toUpperCase() + nameParts[1][0].toUpperCase();
    }

    // Validate initials were extracted
    if (!initials || initials.length === 0) {
        throw new Error("Unable to extract initials from full name");
    }

    // Escape special regex characters in initials to prevent regex injection
    const escapedInitials = initials.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    // Build regex pattern for counting existing SSF numbers
    const pattern = `^${prefix}${datePart}/${methodCode}/${escapedInitials}/`;

    // Count existing SSF numbers (excluding drafts and deleted)
    let bookingCount = await SampleForm.countDocuments({
        ssfNumber: new RegExp(pattern),
        safeDelete: { $ne: true },
        isDeleted: { $ne: true }
    });

    // Generate SSF number with retry logic to handle race conditions
    let attempts = 0;
    const maxAttempts = 10;
    
    while (attempts < maxAttempts) {
        try {
            // Generate potential SSF number
            const bookingSerial = String(bookingCount + 1).padStart(2, "0");
            const potentialSSFNumber = `${prefix}${datePart}/${methodCode}/${initials}/${bookingSerial}`;

            // Check if this exact SSF number already exists (handles race conditions)
            const existingSSF = await SampleForm.findOne({
                ssfNumber: potentialSSFNumber,
                safeDelete: { $ne: true },
                isDeleted: { $ne: true }
            });

            // If it doesn't exist, we can use it
            if (!existingSSF) {
                return potentialSSFNumber;
            }

            // If it exists, increment count and try next serial number
            bookingCount++;
            attempts++;
        } catch (error) {
            logger.error("Error generating SSF number", {
                service: "sample",
                error: error instanceof Error ? error.message : "Unknown error",
                attempt: attempts + 1
            });
            attempts++;
            
            if (attempts >= maxAttempts) {
                throw new Error("Failed to generate unique SSF number after multiple attempts");
            }
        }
    }

    // Fallback: generate with timestamp to ensure uniqueness (should rarely reach here)
    const bookingSerial = String(bookingCount + 1).padStart(2, "0");
    const timestamp = Date.now().toString().slice(-4);
    logger.warn("Using fallback SSF number generation with timestamp", {
        service: "sample",
        initials,
        datePart,
        methodCode
    });
    return `${prefix}${datePart}/${methodCode}/${initials}/${bookingSerial}-${timestamp}`;
}


export const createSampleForm = async (req: Request, res: Response) => {
    try {
        // Check if saving as draft or final
        const isDraft = req.body.status === 'draft';
        let validatedData: SampleFormInput;
        
        // Skip validation for drafts
        if (!isDraft) {
            const validationResult = sampleFormSchema.safeParse(req.body);

            if (!validationResult.success) {
                const errors = validationResult.error.issues.map(err => ({
                    field: err.path.join('.'),
                    message: err.message
                }));

                logger.warn("Sample form validation failed", {
                    service: "sample",
                    errors: errors
                });

                return res.status(400).json({
                    status: false,
                    message: "Validation failed",
                    errors: errors
                });
            }
            validatedData = validationResult.data;
        } else {
            // For drafts, use the data as-is with minimal validation
            validatedData = req.body as SampleFormInput;
        }

        const user = await userDetailsModel.findById(validatedData.userId);
        if (!user) {
            return res.status(400).json({
                status: false,
                message: "User not found"
            });
        }

        const manager = await userDetailsModel.findById(validatedData.managerId);
        if (!manager) {
            return res.status(400).json({
                status: false,
                message: "Manager not found"
            });
        }

        const samplingAddressData = {
            ...validatedData.samplingAddress,
            addressType: 'sample'
        };
        const samplingAddressId = await findOrCreateAddress(samplingAddressData);

        let reportingAddressId = null;
        if (validatedData.reportingAddress) {
            const reportingAddressData = {
                ...validatedData.reportingAddress,
                addressType: 'reporting'
            };
            reportingAddressId = await findOrCreateAddress(reportingAddressData);
        }

        let invoiceAddressId = null;
        if (validatedData.invoiceAddress) {
            const invoiceAddressData = {
                ...validatedData.invoiceAddress,
                addressType: 'invoice'
            };
            invoiceAddressId = await findOrCreateAddress(invoiceAddressData);
        }

        let courierAddressId = null;
        if (validatedData.courierAddress) {
            const courierAddressData = {
                ...validatedData.courierAddress,
                addressType: 'courier'
            };
            courierAddressId = await findOrCreateAddress(courierAddressData);
        }

        let contactPersonOneId = null;
        if (validatedData.contactPersonOne) {
            contactPersonOneId = await findOrCreateContact(validatedData.contactPersonOne);
        }

        let contactPersonTwoId = null;
        if (validatedData.contactPersonTwo) {
            contactPersonTwoId = await findOrCreateContact(validatedData.contactPersonTwo);
        }

        let contactPersonThreeId = null;
        if (validatedData.contactPersonThree) {
            contactPersonThreeId = await findOrCreateContact(validatedData.contactPersonThree);
        }

        // Generate SSF number based on status
        let ssfNumber: string;
        if (isDraft) {
            // For drafts, generate a temporary draft identifier (max 10 digits)
            // Format: YYMMDD (6 digits) + random 4 digits = 10 digits total
            const datePart = moment().tz("Asia/Kolkata").format("YYMMDD");
            const randomPart = Math.floor(1000 + Math.random() * 9000).toString(); // 4-digit random number (1000-9999)
            ssfNumber = `DRAFT-${datePart}${randomPart}`;
        } else {
            // For finals, generate the proper SSF number
            // Use booking date for SSF number generation
            ssfNumber = await createSSF(validatedData.sampleReceivingMethod, manager.fullName, validatedData.bookingDate, validatedData.bookingLocation);
        }

        /**
         * Normalizes date-only values so they persist as the same calendar day,
         * regardless of server timezone. We store them as UTC midnight.
         */
        const parseAsUTCDate = (dateInput: string | Date) => {
            if (dateInput instanceof Date) {
                return new Date(Date.UTC(
                    dateInput.getFullYear(),
                    dateInput.getMonth(),
                    dateInput.getDate()
                ));
            }

            if (typeof dateInput === "string") {
                const trimmed = dateInput.trim();
                if (!trimmed) {
                    throw new Error("Invalid date input");
                }

                const momentDate = moment.utc(trimmed, [
                    moment.ISO_8601,
                    "YYYY-MM-DD",
                    "DD-MM-YYYY"
                ], true);

                if (momentDate.isValid()) {
                    return momentDate.startOf("day").toDate();
                }

                const fallback = new Date(trimmed);
                if (!isNaN(fallback.getTime())) {
                    return new Date(Date.UTC(
                        fallback.getFullYear(),
                        fallback.getMonth(),
                        fallback.getDate()
                    ));
                }
            }

            throw new Error("Invalid date input");
        };

        const bookingDate = parseAsUTCDate(validatedData.bookingDate);
        const samplingDate = parseAsUTCDate(validatedData.samplingDate);
        const quotationPayload = buildQuotationData(validatedData.quotation);
        const entryExecutive = await resolveEntryAndExecutive(
            validatedData.sampleReceivingMethod,
            {
                entryId: validatedData.entryId,
                executiveId: validatedData.executiveId,
                samplingExecutiveName: validatedData.samplingExecutiveName,
                samplingExecutiveMobile: validatedData.samplingExecutiveMobile,
            },
            !isDraft
        );

        const sampleFormData: Record<string, unknown> = {
            ssfNumber,
            userId: validatedData.userId,
            managerId: validatedData.managerId,
            companyName: validatedData.companyName,
            bookingDate,
            samplingDate,
            samplingAddress: samplingAddressId,
            reportingAddress: reportingAddressId,
            invoiceAddress: invoiceAddressId,
            courierAddress: courierAddressId,
            consultant: validatedData.consultant,
            gstNumber: validatedData.gstNumber,
            sourceOfLead: validatedData.sourceOfLead,
            purposeOfTesting: validatedData.purposeOfTesting,
            purposeOfTestingOther: validatedData.purposeOfTestingOther,
            export: validatedData.export,
            exportSubtype: validatedData.exportSubtype,
            fssaiSubtype: validatedData.fssaiSubtype,
            exportCountry: validatedData.exportCountry,
            annexture: validatedData.annexture || {},
            eic: validatedData.eic,
            batchNo: validatedData.batchNo,
            mfgDate: validatedData.mfgDate,
            expDate: validatedData.expDate,
            invoiceNo: validatedData.invoiceNo,
            contactPersonOne: contactPersonOneId,
            contactPersonTwo: contactPersonTwoId,
            contactPersonThree: contactPersonThreeId,
            sampleReceivingMethod: validatedData.sampleReceivingMethod,
            awbNumber: validatedData.awbNumber,
            entryId: entryExecutive.entryId,
            executiveId: entryExecutive.executiveId,
            samplingExecutiveName: entryExecutive.samplingExecutiveName,
            samplingExecutiveMobile: entryExecutive.samplingExecutiveMobile,
            sampleCollectionMethod: validatedData.sampleCollectionMethod,
            typeOfSample: validatedData.typeOfSample,
            conformity: validatedData.conformity,
            otherInstructions: validatedData.otherInstructions,
            documents: validatedData.documents,
            additionalDocuments: validatedData.additionalDocuments || [],
            samples: validatedData.samples,
            status: resolveGeneratedStatus(validatedData.status, validatedData.sampleReceivingMethod),
            safeDelete: validatedData.safeDelete,
            bookingLocation: validatedData.bookingLocation || "L-17",
            ...(quotationPayload
                ? {
                    quotation: {
                        ...quotationPayload,
                        date: parseAsUTCDate(quotationPayload.date),
                    },
                }
                : {}),
        };

        const sampleForm = new SampleForm(sampleFormData);
        const savedSampleForm = await sampleForm.save();

        logger.info("Sample form created successfully", {
            service: "sample",
            sampleFormId: savedSampleForm._id,
            ssfNumber: savedSampleForm.ssfNumber,
            companyName: savedSampleForm.companyName,
            createdBy: validatedData.userId
        });

        return res.status(201).json({
            status: true,
            message: "Sample form created successfully",
            data: {
                _id: savedSampleForm._id,
                id: savedSampleForm._id,
                ssfNumber: savedSampleForm.ssfNumber,
                companyName: savedSampleForm.companyName,
                bookingDate: savedSampleForm.bookingDate,
                samplingDate: savedSampleForm.samplingDate,
                purposeOfTesting: savedSampleForm.purposeOfTesting,
                status: savedSampleForm.status,
                quotation: savedSampleForm.quotation,
                additionalDocuments: savedSampleForm.additionalDocuments,
                createdAt: savedSampleForm.createdAt
            }
        });

    } catch (error) {
        console.error(error);
        if (error instanceof Error && /entry|executive/i.test(error.message)) {
            return res.status(400).json({
                status: false,
                message: error.message,
            });
        }

        logger.error("Error creating sample form", {
            service: "sample",
            error: error instanceof Error ? error.message : "Unknown error",
        });

        return res.status(500).json({
            status: false,
            message: "Internal server error."
        });
    }
}

export const getSampleForms = async (req: Request, res: Response) => {
    try {
        const {
            page = 1,
            limit = 10,
            search,
            sortBy = "createdAt",
            sortOrder = "desc",
        } = req.query;

        const pageNum = parseInt(page as string);
        const limitNum = parseInt(limit as string);
        const skip = (pageNum - 1) * limitNum;

        // Build query
        const query: any = { isDeleted: { $ne: true } };

        if (search) {
            query.$or = [
                { companyName: { $regex: search, $options: "i" } },
                { purposeOfTesting: { $regex: search, $options: "i" } },
                { exportCountry: { $regex: search, $options: "i" } },
            ];
        }

        // Build sort object
        const sort: any = {};
        sort[sortBy as string] = sortOrder === "desc" ? -1 : 1;

        const sampleForms = await SampleForm.find(query)
            .populate("samplingAddress", "fullAddress state district")
            .populate("reportingAddress", "fullAddress state district")
            .populate("contactPersons", "name email mobile designation")
            .sort(sort)
            .skip(skip)
            .limit(limitNum)
            .lean();

        const total = await SampleForm.countDocuments(query);

        logger.info("Sample forms retrieved successfully", {
            service: "sample",
            count: sampleForms.length,
            total,
            page: pageNum,
        });

        return res.status(200).json({
            status: true,
            message: "Sample forms retrieved successfully",
            data: {
                sampleForms,
                pagination: {
                    currentPage: pageNum,
                    totalPages: Math.ceil(total / limitNum),
                    totalItems: total,
                    itemsPerPage: limitNum,
                },
            },
        });
    } catch (error) {
        console.error(error);
        logger.error("Error retrieving sample forms", {
            service: "sample",
            error: error instanceof Error ? error.message : "Unknown error",
        });

        return res.status(500).json({
            status: false,
            message: "Internal server error",
        });
    }
};

export const uploadQuotation = async (req: Request, res: Response) => {
    try {
        const file = req.file;
        if (!file) {
            return res.status(400).json({
                status: false,
                message: "Quotation document is required",
            });
        }

        const quotationNumber = (req.body?.quotationNumber || "").toString().trim();
        if (!quotationNumber) {
            return res.status(400).json({
                status: false,
                message: "Quotation number is required to store the document",
            });
        }

        const uploadResult = await uploadQuotationToS3(file, quotationNumber);

        logger.info("Quotation document uploaded successfully", {
            service: "sample",
            key: uploadResult.key,
            originalName: file.originalname,
            size: file.size,
        });

        return res.status(201).json({
            status: true,
            message: "Quotation document uploaded successfully",
            data: {
                url: uploadResult.url,
                key: uploadResult.key,
                fileName: uploadResult.fileName,
                size: uploadResult.fileSize,
                mimeType: uploadResult.contentType,
            },
        });
    } catch (error) {
        console.error(error);
        logger.error("Error uploading quotation document", {
            service: "sample",
            error: error instanceof Error ? error.message : "Unknown error",
        });

        const message =
            error instanceof Error && /Invalid file type|File too large|Quotation number/.test(error.message)
                ? error.message
                : "Internal server error";
        const statusCode = message === "Internal server error" ? 500 : 400;

        return res.status(statusCode).json({
            status: false,
            message,
        });
    }
};

export const uploadAdditionalDoc = async (req: Request, res: Response) => {
    try {
        const file = req.file;
        if (!file) {
            return res.status(400).json({
                status: false,
                message: "Document is required",
            });
        }

        const uploadResult = await uploadAdditionalDocToS3(file);

        logger.info("Additional document uploaded successfully", {
            service: "sample",
            key: uploadResult.key,
            originalName: file.originalname,
            size: file.size,
        });

        return res.status(201).json({
            status: true,
            message: "Additional document uploaded successfully",
            data: {
                url: uploadResult.url,
                key: uploadResult.key,
                fileName: uploadResult.fileName,
                size: uploadResult.fileSize,
                mimeType: uploadResult.contentType,
            },
        });
    } catch (error) {
        console.error(error);
        logger.error("Error uploading additional document", {
            service: "sample",
            error: error instanceof Error ? error.message : "Unknown error",
        });

        const message =
            error instanceof Error && /Invalid file type|File too large/.test(error.message)
                ? error.message
                : "Internal server error";
        const statusCode = message === "Internal server error" ? 500 : 400;

        return res.status(statusCode).json({
            status: false,
            message,
        });
    }
};

export const getSampleFormById = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;

        if (!id) {
            return res.status(400).json({
                status: false,
                message: "Sample form ID is required",
            });
        }

        const sampleForm = await SampleForm.findOne({
            _id: id,
            isDeleted: { $ne: true },
        })
            .populate("samplingAddress")
            .populate("reportingAddress")
            .populate("invoiceAddress")
            .populate("courierAddress")
            .populate("contactPersonOne")
            .populate("contactPersonTwo")
            .populate("contactPersonThree")
            .lean();

        if (!sampleForm) {
            return res.status(404).json({
                status: false,
                message: "Sample form not found",
            });
        }

        logger.info("Sample form retrieved successfully", {
            service: "sample",
            sampleFormId: id,
        });

        return res.status(200).json({
            status: true,
            message: "Sample form retrieved successfully",
            data: sampleForm,
        });
    } catch (error) {
        console.error(error);
        logger.error("Error retrieving sample form by ID", {
            service: "sample",
            error: error instanceof Error ? error.message : "Unknown error",
        });

        return res.status(500).json({
            status: false,
            message: "Internal server error",
        });
    }
};

function parameterIsOutOfScope(parameters: { isOutOfScope?: boolean } | { isOutOfScope?: boolean }[] | undefined): boolean {
    if (!parameters) return false;
    if (Array.isArray(parameters)) return parameters.some((parameter) => Boolean(parameter.isOutOfScope));
    return Boolean(parameters.isOutOfScope);
}

function withOutOfScopeFlag<T extends { _id?: unknown; samples?: { isOutOfScope?: boolean; parameters?: { isOutOfScope?: boolean } | { isOutOfScope?: boolean }[] }[] }>(rows: T[]) {
    return rows.map((row) => {
        const { samples = [], ...rest } = row;
        const hasOutOfScope = samples.some((sample) =>
            Boolean(sample.isOutOfScope) || parameterIsOutOfScope(sample.parameters)
        );
        return { ...rest, hasOutOfScope };
    });
}

async function withIndentAction<T extends { _id?: unknown; hasOutOfScope?: boolean }>(rows: T[]) {
    const ids = rows.map((row) => row._id).filter((id) => id !== undefined && id !== null);
    const orders = ids.length === 0
        ? []
        : await SsfOutOfScopeOrder.find({
            ssfId: { $in: ids },
            safeDelete: { $ne: true },
        }).select("ssfId indentNo complianceStatus").lean();
    const bySsfId = new Map(orders.map((order) => [String(order.ssfId), order]));
    return rows.map((row) => {
        const order = bySsfId.get(String(row._id));
        const hasIndent = Boolean(order?.indentNo);
        const locked = order?.complianceStatus === "approved" || order?.complianceStatus === "closed";
        const indentAction = hasIndent && locked ? "view" : row.hasOutOfScope ? "create" : null;
        return { ...row, indentAction };
    });
}

export const samplesByUserId = async (req: Request, res: Response) => {
    try {
        const { userId } = req.body;
        if (!userId) {
            return res.status(401).json({
                status: false,
                message: "Missing required fields: userId",
            });
        }

        const validUser = await userDetailsModel.findOne({ _id: userId });
        if (!validUser) {
            return res.status(404).json({
                status: false,
                message: "User not found.",
            });
        }

        const samples = await SampleForm.find({ 
            userId: userId,
            safeDelete: { $ne: true },
            isDeleted: { $ne: true }
        })
            .select(
                "_id ssfNumber userId managerId companyName bookingDate samplingDate sourceOfLead typeOfSample sampleCollectionMethod sampleReceivingMethod status samples.isOutOfScope samples.parameters.isOutOfScope"
            ).populate({
                path: "samplingAddress",
                select: "country state",
            })
            .sort({ createdAt: -1 }).lean();

        return res.status(200).json({
            status: true,
            data: await withIndentAction(withOutOfScopeFlag(samples)),
        });
    } catch (error) {
        console.error(error);
        logger.error("Error retrieving sample form by ID", {
            service: "sample",
            error: error instanceof Error ? error.message : "Unknown error",
        });

        return res.status(500).json({
            status: false,
            message: "Internal server error",
        });
    }
};

export const samplesByManagerId = async (req: Request, res: Response) => {
    try {
        const { managerId } = req.body;
        if (!managerId) {
            return res.status(401).json({
                status: false,
                message: "Missing required fields: managerId",
            });
        }

        const validManager = await userDetailsModel.findOne({ _id: managerId });
        if (!validManager) {
            return res.status(404).json({
                status: false,
                message: "Manager not found.",
            });
        }

        const samples = await SampleForm.find({ 
            managerId: managerId,
            safeDelete: { $ne: true },
            isDeleted: { $ne: true }
        })
            .select(
                "_id ssfNumber userId managerId companyName bookingDate samplingDate sourceOfLead typeOfSample sampleCollectionMethod sampleReceivingMethod status samples.isOutOfScope samples.parameters.isOutOfScope"
            ).populate({
                path: "samplingAddress",
                select: "country state",
            })
            .populate({
                path: "userId",
                select: "userName fullName",
            })
            .sort({ createdAt: -1 }).lean();

        return res.status(200).json({
            status: true,
            data: await withIndentAction(withOutOfScopeFlag(samples)),
        });
    } catch (error) {
        console.error(error);
        logger.error("Error retrieving samples by manager ID", {
            service: "sample",
            error: error instanceof Error ? error.message : "Unknown error",
        });

        return res.status(500).json({
            status: false,
            message: "Internal server error",
        });
    }
};

export const deleteSampleForm = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { hardDelete = false } = req.query;

        if (!id) {
            return res.status(400).json({
                status: false,
                message: "Sample form ID is required",
            });
        }

        // Check if sample form exists
        const existingSampleForm = await SampleForm.findById(id);

        if (!existingSampleForm) {
            return res.status(404).json({
                status: false,
                message: "Sample form not found",
            });
        }

        if (hardDelete === "true") {
            // Hard delete - completely remove from database
            await SampleForm.findByIdAndDelete(id);

            logger.info("Sample form hard deleted", {
                service: "sample",
                sampleFormId: id,
                deletedBy: (req as any).user?.id,
            });

            return res.status(200).json({
                status: true,
                message: "Sample form permanently deleted",
            });
        } else {
            // Soft delete - mark as deleted with safeDelete: true
            const deletedSampleForm = await SampleForm.findByIdAndUpdate(
                id,
                {
                    safeDelete: true,
                    isDeleted: true,
                    deletedAt: new Date(),
                    deletedBy: (req as any).user?.id || req.body?.deletedBy,
                },
                { new: true }
            );

            logger.info("Sample form soft deleted", {
                service: "sample",
                sampleFormId: id,
                deletedBy: (req as any).user?.id,
            });

            return res.status(200).json({
                status: true,
                message: "Sample form deleted successfully (soft delete)",
                data: {
                    id: deletedSampleForm?._id,
                    safeDelete: (deletedSampleForm as any)?.safeDelete,
                    isDeleted: (deletedSampleForm as any)?.isDeleted,
                    deletedAt: (deletedSampleForm as any)?.deletedAt,
                },
            });
        }
    } catch (error) {
        console.error(error);
        logger.error("Error deleting sample form", {
            service: "sample",
            error: error instanceof Error ? error.message : "Unknown error",
        });

        return res.status(500).json({
            status: false,
            message: "Internal server error",
        });
    }
};

export const downloadSSF = async (req: Request, res: Response) => {
    const { id } = req.body;
    try {
        if (!id) {
            return res.status(400).json({
                status: false,
                message: "id is missing.",
            });
        }

        const query = {
            _id: new ObjectId(id),
            safeDelete: false,
        };

        const booking = await SampleForm.findOne(query)
            .populate("samplingAddress")
            .populate("reportingAddress")
            .populate("invoiceAddress")
            .populate("courierAddress")
            .populate("contactPersonOne")
            .populate("contactPersonTwo")
            .populate("contactPersonThree");

        if (!booking) {
            return res.status(400).json({
                status: false,
                message: "bookingId is not valid.",
            });
        }

        // console.log("booking", JSON.stringify(booking, null, 2));

        const logoPath = path.resolve(
            __dirname,
            "..",
            "..",
            "images",
            "fare_labs_logo.png"
        );
        const logoBase64 = fs.readFileSync(logoPath, { encoding: "base64" });

        const manager = await userDetailsModel.findOne({ _id: booking.managerId });

        const htmlTemplate = fs.readFileSync(
            path.join(__dirname, "..", "..", "view", "ssf", "sample_report.html"),
            "utf-8"
        );

        const watermarkStyle = `
      /* Watermark styles */
      .watermark-container {
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
        z-index: -1;
      }
      
      .watermark {
        position: absolute;
        opacity: 0.30;
        transform: rotate(-30deg);
      }
      
      .watermark-1 {
        top: 25%;
        left: 10%;
        width: 250px;
      }
      
      .watermark-2 {
        bottom: 25%;
        right: 10%;
        width: 250px;
      }
      
      @media print {
        .watermark-container {
          -webkit-print-color-adjust: exact;
          color-adjust: exact;
          display: block !important;
          
        }
      }
    `;

        const watermarkHTML = `
      <div class="watermark-container">
        <img class="watermark watermark-1" src="data:image/png;base64,${logoBase64}" alt="farelabs watermark" />
        <img class="watermark watermark-2" src="data:image/png;base64,${logoBase64}" alt="farelabs watermark" />
      </div>
    `;

        let modifiedHtml = htmlTemplate;
        modifiedHtml = modifiedHtml.replace(
            "</style>",
            `${watermarkStyle}\n    </style>`
        );

        modifiedHtml = modifiedHtml.replace(
            '<body class="bg-white text-black text-xs font-semibold p-2">',
            `<body class="bg-white text-black text-xs font-semibold p-2">\n      ${watermarkHTML}`
        );

        const bookingDate = booking.bookingDate
            ? moment(booking.bookingDate).format("DD-MM-YYYY")
            : "";

        const samplingDate = booking.samplingDate
            ? moment(booking.samplingDate).format("DD-MM-YYYY")
            : "";

        const quotationNumber = String((booking as any).quotation?.number || "").trim();
        const quotationDateRaw = (booking as any).quotation?.date;
        const quotationDate = quotationDateRaw
            ? moment(quotationDateRaw).format("DD-MM-YYYY")
            : "";

        const capitalizeWords = (str: string) => {
            if (!str) return "";
            return str
                .split(" ")
                .map(
                    (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
                )
                .join(" ");
        };

        const toCamelCase = (str: string) => {
            if (!str) return "";
            return str
                .split(" ")
                .map((word, index) => {
                    if (index === 0) {
                        return word.charAt(0).toLowerCase() + word.slice(1).toLowerCase();
                    }
                    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
                })
                .join("");
        };

        const wrapWithSpan = (value: any) => {
            return `<span class="font-normal">${value || ""}</span>`;
        };

        const formatAddress = (address: any) => {
            if (!address) return wrapWithSpan("Not provided");

            const formattedFullAddress = capitalizeWords(address.fullAddress || "");
            const formattedDistrict = capitalizeWords(address.district || "");
            const formattedState = capitalizeWords(address.state || "");
            const formattedCountry = capitalizeWords(address.country || "");

            // Build address components array, filtering out empty values
            const addressComponents = [
                formattedFullAddress,
                formattedDistrict,
                formattedState,
                address.pincode || "",
                formattedCountry
            ].filter(component => component && component.trim() !== "");

            return wrapWithSpan(addressComponents.join(", "));
        };

        const formatContact = (contact: any) => {
            const formattedName = capitalizeWords(contact?.name || "");
            const formattedDesignation = capitalizeWords(contact?.designation || "");

            return `
            <div>
            <p class="font-semibold my-2">Name: <span class="font-normal">${formattedName}</span></p>
            <p class="font-semibold my-2">Designation: <span class="font-normal">${formattedDesignation}</span></p> 
            <p class="font-semibold my-2">Mobile Number: <span class="font-normal">${contact?.mobile || ""}</span></p> 
            <p class="font-semibold my-2">E-mail: <span class="font-normal">${contact?.email || ""}</span></p> 
            </div>
      `;
        };

        const createContactPersonTable = (contactOne: any, contactTwo: any, contactThree: any) => {
            const contactConfigs = [
                { contact: contactOne, label: "Contact Person-1*", subtitle: "(Should be main person)" },
                { contact: contactTwo, label: "Contact Person-2", subtitle: "(Procurement head)" },
                { contact: contactThree, label: "Contact Person-3", subtitle: "(Should be accounts person)" }
            ];

            const contactsWithData = contactConfigs.filter(item => item.contact);

            if (contactsWithData.length === 0) {
                return '<p class="text-center my-2">No contact persons provided</p>';
            }

            const contacts = contactsWithData.length === 1
                ? [contactConfigs[0], { ...contactConfigs[1], contact: null }]
                : contactsWithData;

            const headerRow = contacts.map(item => 
                `<th class="border border-black p-1 text-center">
                    ${item.label}<br />
                    <span class="text-xs font-normal">${item.subtitle}</span>
                </th>`
            ).join('');

            const dataRow = contacts.map(item => 
                `<td class="border border-black p-1">
                    ${formatContact(item.contact)}
                </td>`
            ).join('');

            return `
        <table class="w-full border-dotted border-black text-left my-2">
          <thead>
            <tr class="bg-gray-200">
              ${headerRow}
            </tr>
          </thead>
          <tbody>
            <tr>
              ${dataRow}
            </tr>
          </tbody>
        </table>
      `;
        };

        const createSampleTableColumns = (samples: any[]) => {
            const safeSamples = Array.isArray(samples) ? samples : [];

            const hasBatchNo = safeSamples.some((sample) => sample?.batchNo);
            const hasMfgDate = safeSamples.some((sample) => sample?.mfgDate);
            const hasExpDate = safeSamples.some((sample) => sample?.expDate);

            return [
                { key: "srNo", label: "S. No.", headerClass: "border border-black px-2 py-2 text-left whitespace-nowrap w-[52px]", cellClass: "border border-black text-left p-1 whitespace-nowrap w-[52px]" },
                { key: "sampleDetails", label: "Sample Details", headerClass: "border border-black px-2 py-2 text-left", cellClass: "border border-black text-left p-1 wrap-text" },
                { key: "sampleQuantity", label: "Sample Quantity", headerClass: "border border-black px-2 py-2 text-left", cellClass: "border border-black text-left p-1 wrap-text" },
                { key: "transportationCondition", label: "Transportation Condition", headerClass: "border border-black px-2 py-2 text-left", cellClass: "border border-black text-left p-1 wrap-text" },
                ...(hasBatchNo ? [{ key: "batchNo", label: "Batch No", headerClass: "border border-black px-2 py-2 text-left", cellClass: "border border-black text-left p-1 wrap-text" }] : []),
                ...(hasMfgDate ? [{ key: "mfgDate", label: "Mfg Date", headerClass: "border border-black px-2 py-2 text-left", cellClass: "border border-black text-left p-1 wrap-text" }] : []),
                ...(hasExpDate ? [{ key: "expDate", label: "Exp Date", headerClass: "border border-black px-2 py-2 text-left", cellClass: "border border-black text-left p-1 wrap-text" }] : []),
                { key: "jobOrderNumber", label: "Job Order Number", headerClass: "border border-black px-2 py-2 text-left", cellClass: "border border-black text-left p-1 wrap-text" },
            ];
        };

        const createSampleTableHeader = (samples: any[]) => {
            const columns = createSampleTableColumns(samples);

            return columns.map((column) => `
            <th class="${column.headerClass}">${column.label}</th>`).join('');
        };

        const createSampleDetailsRows = (samples: any[]) => {
            const columns = createSampleTableColumns(samples);

            if (!samples || samples.length === 0) {
                return `<tr><td colspan="${columns.length}" class="text-center">No samples provided</td></tr>`;
            }

            return samples.map((sample, index) => {
                const sampleName = sample.sampleName || '';
                const customFields = sample.customFields && Array.isArray(sample.customFields) ? sample.customFields : [];
                const customFieldsHtml = customFields.length > 0
                    ? '<br/><span class="text-xs">' + customFields.map((f: { key?: string; value?: string }) => `${(f.key || '').trim()}: ${(f.value || '').trim()}`).filter(Boolean).join(', ') + '</span>'
                    : '';
                const sampleDetailsCell = sampleName + customFieldsHtml;
                const sampleCells: Record<string, string> = {
                    srNo: `${index + 1}.`,
                    sampleDetails: sampleDetailsCell,
                    sampleQuantity: sample.noOfSamples || '',
                    transportationCondition: capitalizeWords(sample.transportationCondition || ''),
                    batchNo: sample.batchNo || '',
                    mfgDate: sample.mfgDate || '',
                    expDate: sample.expDate || '',
                    jobOrderNumber: sample.jobOrderNumber || '',
                };

                const rowCells = columns
                    .map((column) => `<td class="${column.cellClass}">${sampleCells[column.key] || ''}</td>`)
                    .join('');

                return `
          <tr>
            ${rowCells}
          </tr>
        `;
            }).join('');
        };

        const createParameterRows = (samples: any[]) => {
            if (!samples || samples.length === 0) {
                return '<tr><td colspan="4" class="text-center border border-black px-2 py-2">No parameters specified</td></tr>';
            }

            let allRows = '';

            // Helper function to convert line breaks to comma + space
            const convertLineBreaksToCommas = (text: string): string => {
                if (!text) return '';
                return text
                    .split(/\r?\n/)  // Split by line breaks (handles both \n and \r\n)
                    .map(line => line.trim())
                    .filter(line => line)  // Remove empty lines
                    .join(', ');
            };

            samples.forEach((sample, sampleIndex) => {
                const sampleName = sample.sampleName || '';
                const sampleLocation = sampleName;
                const isLastSample = sampleIndex === samples.length - 1;

                // Get parameters from the sample - handle both array and legacy object format
                const parameters = sample.parameters;
                let parameterList: Array<{ name: string; method?: string }> = [];
                
                if (Array.isArray(parameters)) {
                    // Out-of-scope parameters stay on the record for the indent, but not on the customer SSF.
                    parameterList = parameters.filter((parameter: { isOutOfScope?: boolean }) => !parameter?.isOutOfScope);
                } else if (parameters && parameters.name) {
                    // Legacy format: parameters is an object with joined strings
                    const parameterNames = parameters.name.split('\n').filter((p: string) => p.trim());
                    const parameterMethods = parameters.method ? parameters.method.split('\n').filter((p: string) => p.trim()) : [];
                    parameterList = parameterNames.map((name: string, idx: number) => ({
                        name: name.trim(),
                        method: parameterMethods[idx]?.trim() || undefined,
                    }));
                }

                // Join all parameter names and methods with comma + space
                // Also convert any line breaks within individual parameter names/methods to commas
                const allParamNames = parameterList
                    .map(p => convertLineBreaksToCommas(p.name || ''))
                    .filter(n => n)
                    .join(', ');
                const allMethods = parameterList
                    .map(p => convertLineBreaksToCommas(p.method || ''))
                    .filter(m => m)
                    .join(', ');

                // Build border classes for the row
                let borderClasses = 'border-l border-r border-t border-black';
                if (isLastSample) {
                    borderClasses += ' border-b';
                }

                // Create ONE row per sample with all parameters joined by comma
                allRows += `
              <tr>
                <td class="${borderClasses} text-left px-2 py-1 wrap-text">${sampleIndex + 1}.</td>
                <td class="${borderClasses} text-left px-2 py-1 wrap-text">${sampleLocation}</td>
                <td class="${borderClasses} text-left px-2 py-1 wrap-text">${allParamNames}</td>
                <td class="${borderClasses} text-left px-2 py-1 wrap-text">${allMethods}</td>
              </tr>
            `;
            });

            return allRows;
        };

        // Check if purpose of testing requires export-related fields (Annexure, EIC, Export Country)
        const isExportRelatedPurpose = (purpose: string | undefined): boolean => {
            if (!purpose) return false;
            const exportPurposes = ['eic', 'eu', 'pre_export', 'export', 'apeda'];
            return exportPurposes.includes(purpose.toLowerCase());
        };

        const showExportRelatedFields = isExportRelatedPurpose(booking.purposeOfTesting);
        const exportTypeLabel = getExportTypeDisplayLabel((booking as any).purposeOfExport || (booking as any).exportSubtype || (booking as any).export || "");
        const hasExportType = showExportRelatedFields && exportTypeLabel.trim() !== "";
        const fssaiPurposeLabel = getFssaiSubtypeDisplayLabel((booking as any).fssaiSubtype || "");
        const hasFssaiPurpose = booking.purposeOfTesting?.toLowerCase() === "fssai" && fssaiPurposeLabel.trim() !== "";

        // Show exporter section only if purpose is export-related AND annexture object exists and has meaningful data
        const hasMeaningfulAnnextureData = booking.annexture &&
            Object.values(booking.annexture).some(value =>
                value !== null &&
                value !== undefined &&
                value.toString().trim() !== '' &&
                value.toString().trim() !== 'undefined'
            );
        const showExportInfo = showExportRelatedFields && hasMeaningfulAnnextureData;


        const hasExportCountry = showExportRelatedFields &&
            (booking.exportCountry || booking.annexture?.exportCountry);

        const exportCountryPattern =
            /<p id="exportCountryField" class="break-words">Name of Exporting Country: \$\$\{\{exportCountry\}\}\<\/p>/;
        if (!hasExportCountry) {
            modifiedHtml = modifiedHtml.replace(
                exportCountryPattern,
                '<p id="exportCountryField" class="hidden-element">Name of Exporting Country: $${{exportCountry}}</p>'
            );
        }

        const exportTypePattern =
            /<p id="exportTypeField" class="break-words">Purpose of Export: \$\$\{\{exportType\}\}\<\/p>/;
        if (!hasExportType) {
            modifiedHtml = modifiedHtml.replace(
                exportTypePattern,
                '<p id="exportTypeField" class="hidden-element">Purpose of Export: $${{exportType}}</p>'
            );
        }

        const fssaiPurposePattern =
            /<p id="fssaiPurposeField" class="break-words">FSSAI Purpose: \$\$\{\{fssaiPurpose\}\}\<\/p>/;
        if (!hasFssaiPurpose) {
            modifiedHtml = modifiedHtml.replace(
                fssaiPurposePattern,
                '<p id="fssaiPurposeField" class="hidden-element">FSSAI Purpose: $${{fssaiPurpose}}</p>'
            );
        }

        const hasEIC = showExportRelatedFields && booking.eic === true;
        const eicPattern =
            /<p id="eicField" class="break-words">\s*For submission of reports to EIC Issuance of Health Certificate:\s*\$\$\{\{eic\}\}\s*<\/p>/;
        if (!hasEIC) {
            modifiedHtml = modifiedHtml.replace(
                eicPattern,
                ''
            );
        }

        // Show fields only if they have values
        const hasTrackingId = booking.awbNumber && booking.awbNumber.trim() !== "";
        const hasSamplingExecutive = booking.samplingExecutiveName && booking.samplingExecutiveName.trim() !== "";
        const hasSamplingExecutiveMobile = booking.samplingExecutiveMobile && booking.samplingExecutiveMobile.trim() !== "";

        // Show Sample Collection Method only if Sample Receiving Method is "pickup" or "sampling"
        const shouldShowSampleCollectionMethod = booking.sampleReceivingMethod &&
            (booking.sampleReceivingMethod.toLowerCase() === 'pickup' ||
                booking.sampleReceivingMethod.toLowerCase() === 'sampling' ||
                booking.sampleReceivingMethod.toLowerCase().includes('pickup and sampling'));

        // Calculate dynamic section numbers
        let currentSectionNumber = 3; // Start from 3 (after "List of submitted samples")

        const sampleCollectionMethodNumber = shouldShowSampleCollectionMethod ? currentSectionNumber++ : 0;
        const sampleReceivingMethodNumber = currentSectionNumber++;
        const conformityNumber = currentSectionNumber++;
        const approvedRateNumber = currentSectionNumber++;
        const instructionsNumber = currentSectionNumber++;
        const sampleParameterDetailsNumber = currentSectionNumber++;
        const additionalInfoNumber = currentSectionNumber++;
        const potableWaterInfoNumber = currentSectionNumber++;

        if (shouldShowSampleCollectionMethod) {
            modifiedHtml = modifiedHtml.replace(
                /<p class="font-semibold hidden-element" id="sampleCollectionMethodSection">/g,
                '<p class="font-semibold" id="sampleCollectionMethodSection">'
            );
        }

        // Hide Tracking ID if no value
        const trackingIdPattern =
            /<p class="font-semibold text-left">\s*Tracking ID: \$\$\{\{trackingId\}\}\s*<\/p>/;
        if (!hasTrackingId) {
            modifiedHtml = modifiedHtml.replace(trackingIdPattern, '');
        }

        // Hide Sampling Executive Name if no value
        const samplingExecutivePattern =
            /<p class="font-semibold text-left">\s*Executive Name: \$\$\{\{samplingExecutive\}\}\s*<\/p>/;
        if (!hasSamplingExecutive) {
            modifiedHtml = modifiedHtml.replace(samplingExecutivePattern, '');
        }

        // Hide Sampling Executive Mobile if no value
        const samplingExecutiveMobilePattern =
            /<p class="font-semibold text-left">\s*Executive Mobile: \$\$\{\{samplingExecutiveMobile\}\}\s*<\/p>/;
        if (!hasSamplingExecutiveMobile) {
            modifiedHtml = modifiedHtml.replace(samplingExecutiveMobilePattern, '');
        }

        // Hide entire exporter section if no meaningful annexture data
        if (!showExportInfo) {
            const exporterSectionPattern = /<div class="page new-page mb-4" id="exporter-section" style="page-break-before: always;">[\s\S]*?<\/div>\s*<\/body>/;
            modifiedHtml = modifiedHtml.replace(exporterSectionPattern, '</body>');
        }

        const formatBDTeamLabel = (userName?: string) => {
            if (!userName) return "";
            const trimmed = userName.trim();
            if (!trimmed) return "";

            const lower = trimmed.toLowerCase();

            if (lower.startsWith("bd team")) {
                const suffix = trimmed.slice(7).trim();
                return `BD Team ${suffix}`;
            }

            const digitsMatch = trimmed.match(/(\d+)/);
            if (digitsMatch) {
                const numberPart = digitsMatch[0].padStart(2, "0");
                return `BD Team ${numberPart}`;
            }

            return `BD Team ${trimmed}`;
        };

        const managerFullName = manager ? capitalizeWords(manager.fullName) : "";
        const managerTeamLabel = formatBDTeamLabel(manager?.userName);
        const managerDisplayName = managerFullName
            ? managerTeamLabel
                ? `${managerFullName} (${managerTeamLabel})`
                : managerFullName
            : managerTeamLabel;

        const replacements = {
            "$${{ssfNumber}}": wrapWithSpan(booking.ssfNumber || ""),
            "$${{managerName}}": wrapWithSpan(managerDisplayName || ""),
            "$${{bookingDate}}": wrapWithSpan(bookingDate),
            "$${{samplingDate}}": wrapWithSpan(samplingDate),
            "$${{companyName}}": wrapWithSpan(booking.companyName || ""),
            "$${{quotationNumber}}": wrapWithSpan(quotationNumber || "Not provided"),
            "$${{quotationDate}}": wrapWithSpan(quotationDate || "Not provided"),
            "$${{sampleCollectionMethodNumber}}": sampleCollectionMethodNumber.toString(),
            "$${{sampleReceivingMethodNumber}}": sampleReceivingMethodNumber.toString(),
            "$${{conformityNumber}}": conformityNumber.toString(),
            "$${{approvedRateNumber}}": approvedRateNumber.toString(),
            "$${{instructionsNumber}}": instructionsNumber.toString(),
            "$${{sampleParameterDetailsNumber}}": sampleParameterDetailsNumber.toString(),
            "$${{additionalInfoNumber}}": additionalInfoNumber.toString(),
            "$${{potableWaterInfoNumber}}": potableWaterInfoNumber.toString(),
            "$${{samplingAddress}}": formatAddress(booking.samplingAddress),
            "$${{invoiceAddress}}": formatAddress(booking.invoiceAddress),
            "$${{reportingAddress}}": formatAddress(booking.reportingAddress),
            "$${{courierAddress}}": formatAddress(booking.courierAddress),
            "$${{purposeOfTesting}}": wrapWithSpan(getPurposeOfTestingDisplayLabel(booking.purposeOfTesting || "", (booking as any).purposeOfTestingOther)),
            "$${{exportType}}": hasExportType ? wrapWithSpan(exportTypeLabel) : "",            //pdf update
            "$${{fssaiPurpose}}": hasFssaiPurpose ? wrapWithSpan(fssaiPurposeLabel) : "",          //change
            "$${{eic}}": hasEIC ? wrapWithSpan("Yes") : "",
            "$${{exportCountry}}": hasExportCountry ? wrapWithSpan((booking.exportCountry || booking.annexture?.exportCountry || "")) : "",
            "$${{samplingExecutive}}": hasSamplingExecutive ? wrapWithSpan(toCamelCase(booking.samplingExecutiveName || "")) : "",
            "$${{contactPersonTable}}": createContactPersonTable(booking.contactPersonOne, booking.contactPersonTwo, booking.contactPersonThree),
            "$${{sampleTableHeader}}": createSampleTableHeader(booking.samples || []),
            "$${{sampleRows}}": createSampleDetailsRows(booking.samples || []),
            "$${{sampleType}}": wrapWithSpan(getSampleTypeDisplayLabel(booking.typeOfSample || "")),
            "$${{sampleCollectionMethod}}": wrapWithSpan(booking.sampleCollectionMethod || ""),
            "$${{sampleReceivingMethod}}": wrapWithSpan(capitalizeWords(booking.sampleReceivingMethod || "")),
            "$${{trackingId}}": hasTrackingId ? wrapWithSpan(booking.awbNumber || "") : "",
            "$${{conformity}}": wrapWithSpan(booking.conformity ? "Yes" : "No"),
            "$${{gst}}": wrapWithSpan(booking.gstNumber?.trim() ? booking.gstNumber.trim() : "NON-GST"),
            "$${{instructions}}": wrapWithSpan(booking.otherInstructions || ""),
            "$${{parameterRows}}": createParameterRows(booking.samples || []),
            "$${{batchNo}}": wrapWithSpan(booking.batchNo || ""),
            "$${{mfgDate}}": wrapWithSpan(booking.mfgDate || ""),
            "$${{expDate}}": wrapWithSpan(booking.expDate || ""),
            "$${{invoiceNo}}": wrapWithSpan(booking.invoiceNo || ""),
            "$${{sourceOfLead}}": wrapWithSpan(booking.sourceOfLead || ""),
            "$${{consultant}}": wrapWithSpan(booking.consultant || ""),
            "$${{documents}}": wrapWithSpan(booking.documents || ""),
            "$${{samplingExecutiveMobile}}": hasSamplingExecutiveMobile ? wrapWithSpan(booking.samplingExecutiveMobile || "") : "",
            "$${{otherInstructions}}": wrapWithSpan(booking.otherInstructions || ""),

            "$${{exporter_nameAddress}}": wrapWithSpan(
                capitalizeWords(booking.annexture?.exporterName || "")
            ),
            "$${{exporter_eicApproval}}": wrapWithSpan(
                booking.annexture?.eicApprovalNo || ""
            ),
            "$${{exporter_invoiceNumber}}": wrapWithSpan(
                booking.annexture?.invoiceNumberExport || ""
            ),
            "$${{exporter_purchaseOrder}}": wrapWithSpan(
                booking.annexture?.purchaseOrderNo || ""
            ),
            "$${{exporter_samplingDate}}": wrapWithSpan(
                booking.annexture?.dateOfSampling || ""
            ),
            "$${{exporter_sampleReceipt}}": wrapWithSpan(
                booking.annexture?.dateOfSamplingReceipt || ""
            ),
            "$${{exporter_sampleCondition}}": wrapWithSpan(
                booking.annexture?.typeOfProduct || ""
            ),
            "$${{exporter_productDescription}}": wrapWithSpan(
                booking.annexture?.nameOfProduct || ""
            ),
            "$${{exporter_productType}}": wrapWithSpan(
                booking.annexture?.typeOfProduct || ""
            ),
            "$${{exporter_packingType}}": wrapWithSpan(
                booking.annexture?.typeOfPacking || ""
            ),
            "$${{exporter_weight}}": wrapWithSpan(
                booking.annexture?.netWeightConsignment || ""
            ),
            "$${{exporter_code}}": wrapWithSpan(
                booking.annexture?.processorCode || ""
            ),
            "$${{exporter_codeCovered}}": wrapWithSpan(
                booking.annexture?.codeCoveredConsignment || ""
            ),
            "$${{exporter_batchNumber}}": wrapWithSpan(
                booking.annexture?.batchNoConsignment || ""
            ),
            "$${{exporter_grade}}": wrapWithSpan(
                booking.annexture?.gradeConsignment || ""
            ),
            "$${{exporter_registrationNumber}}": wrapWithSpan(
                booking.annexture?.aquacultureRegNo || ""
            ),
            "$${{exporter_casesSampled}}": wrapWithSpan(
                booking.annexture?.casesSelectedForSampling || ""
            ),
            "$${{exporter_sealNumber}}": wrapWithSpan(
                booking.annexture?.sampledCasesSealNo || ""
            ),
            "$${{exporter_sampledBy}}": wrapWithSpan(
                booking.annexture?.sampledBy || ""
            ),
            "$${{exporter_exportCountry}}": wrapWithSpan(
                booking.annexture?.exportCountry || ""
            ),
            "$${{exporter_address}}": wrapWithSpan(
                capitalizeWords(booking.annexture?.exprtAddress || "")
            ),
            "$${{importer_name}}": wrapWithSpan(
                toCamelCase(booking.annexture?.importerName || "")
            ),
            "$${{importer_address}}": wrapWithSpan(
                capitalizeWords(booking.annexture?.importerAddress || "")
            ),
            "$${{conditionOfSample}}": wrapWithSpan(
                toCamelCase(booking.annexture?.conditionOfSample || "")
            ),
        };

        for (const [placeholder, value] of Object.entries(replacements)) {
            modifiedHtml = modifiedHtml.split(placeholder).join(value);
        }


        const outputFileName = `${(booking.ssfNumber || "UNKNOWN").replace(/[\/\\:]/g, "-")}.pdf`;
        
        // Retry logic for PDF generation
        const maxRetries = 2;
        let lastError: Error | null = null;
        
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
                // Use browser pool for better performance
                const { browserPool } = await import("../../services/pdf/browserPool");
                let browser = await browserPool.getBrowser();
                let page = null;

                try {
                    page = await browser.newPage();

                    // Set performance optimizations
                    await page.setDefaultNavigationTimeout(30000);
                    await page.setDefaultTimeout(30000);

                    // Disable unnecessary features for better performance (allow base64 images)
                    await page.setRequestInterception(true);
                    page.on("request", (req) => {
                        // Allow data URLs (base64 images) but block external resources
                        if (req.url().startsWith('data:')) {
                            req.continue();
                        } else if (["stylesheet", "font"].includes(req.resourceType())) {
                            req.abort();
                        } else {
                            req.continue();
                        }
                    });

                    const locationConfig: Record<string, { address: string; effectiveFrom: string; issueNo: string; revisionDate: string; revisionNo: string }> = {
                        "L-17": {
                            address: "L-17/3, DLF Phase-II, M.G. Road, Gurgaon-122002, Haryana, India",
                            effectiveFrom: "18th Aug 2022",
                            issueNo: "02",
                            revisionDate: "06th May 2026",
                            revisionNo: "09",
                        },
                        "D-28": {
                            address: "D-28, Infocity Phase-II, Sector-33, Gurugram-122001, Haryana, India",
                            effectiveFrom: "5th June 2023",
                            issueNo: "01",
                            revisionDate: "2nd Jan 2026",
                            revisionNo: "01",
                        },
                    };
                    const loc = locationConfig[(booking as any).bookingLocation] || locationConfig["L-17"];

                    const headerTemplate = `
                            <div style="width: calc(100% - 72px); font-family: Verdana, Geneva, Tahoma, sans-serif; margin: auto; padding-bottom: 30px;">
                            <div style="display: grid; grid-template-columns: 22% 32% 1fr; border: 1px solid black; align-items: stretch;">
                                
                                <!-- Logo -->
                                <div style="border-right: 1px solid black; padding: 8px; display: flex; justify-content: center; align-items: center;">
                                <img src="data:image/png;base64,${logoBase64}" alt="farelabs" style="max-width: 100%; max-height: 100px;" />
                                </div>
                                
                                <!-- Address -->
                                <div style="border-right: 1px solid black; padding: 8px; display: flex; flex-direction: column; justify-content: center;">
                                <span style="font-weight: 600; font-size: 10px;margin-bottom: 4px;">Food Analysis & Research Laboratory</span>
                                <span style="font-weight: 400; font-size: 10px;">${loc.address}</span>
                                </div>
                                
                                <!-- Title + Meta -->
                                <div style="padding: 0; display: flex; flex-direction: column; justify-content: flex-start; align-items: flex-end; text-align: right;">
                                <span style="padding: 8px 8px 8px 0; font-weight: 600; font-size: 10px;">SAMPLE SUBMISSION AND RECEIPT FORM</span>
                                <span style="padding: 0 8px 0 0; font-weight: 400; font-size: 10px;">FL/GEN/F-08</span>
                                
                                <!-- Sub-grid for revision info -->
                                <div style="text-align: left; display: grid; grid-template-columns: 1fr 1fr; width: 100%; margin-top: 8px; border-top: 1px solid black;">
                                    <div style="padding: 4px; font-size: 10px;">Effective From: ${loc.effectiveFrom} Issue No: ${loc.issueNo}</div>
                                    <div style="padding: 4px; font-size: 10px; border-left: 1px solid black;">Revision Date: ${loc.revisionDate} Revision No: ${loc.revisionNo}</div>
                                </div>
                                </div>
                        
                    </div>
                    </div>`;

                    const footerTemplate = `
                            <div style="width: 100%; padding: 10px; display: flex; justify-content: center; font-size: 10px; font-family: Verdana, Geneva, Tahoma, sans-serif;">
                            <p style="margin: 0;">
                                Page <span class="pageNumber"></span> of <span class="totalPages"></span>
                            </p>
                            <p style="position: absolute; right: 30px; margin: 0; font-weight: 400; font-size: 8px;">
                                Information marked with * should not be left blank
                            </p>
                            </div>
                        `;

                    await page.setContent(modifiedHtml, {
                        waitUntil: "domcontentloaded",
                        timeout: 30000,
                    });

                    // Wait for any images to load (including base64 watermarks)
                    await page.evaluateHandle('document.fonts.ready');

                    // Seal injection removed – signature blocks now rendered directly in HTML template

                    const pdfBuffer = await page.pdf({
                        format: "A4",
                        printBackground: true,
                        margin: {
                            top: "108px",
                            right: "30px",
                            bottom: "60px",
                            left: "30px",
                        },
                        displayHeaderFooter: true,
                        headerTemplate: headerTemplate,
                        footerTemplate: footerTemplate,
                        preferCSSPageSize: true,
                        pageRanges: "1-",
                    });

                    // Close page before sending response
                    if (page && !page.isClosed()) {
                        await page.close();
                    }

                    // Append any additional supporting documents as trailing pages
                    const finalPdfBuffer = await appendAdditionalDocumentsToPdf(
                        pdfBuffer as Buffer,
                        (booking as any).additionalDocuments
                    );

                    // Set response headers for PDF download
                    res.setHeader("Content-Type", "application/pdf");
                    res.setHeader(
                        "Content-Disposition",
                        `attachment; filename=${outputFileName}`
                    );
                    res.setHeader("Content-Length", finalPdfBuffer.length);

                    // Send PDF buffer directly without storing
                    res.end(finalPdfBuffer);
                    
                    // Release browser back to pool only on success
                    browserPool.releaseBrowser(browser);
                    return; // Success, exit retry loop
                } catch (pageError) {
                    // Clean up page on error
                    if (page && !page.isClosed()) {
                        try {
                            await page.close();
                        } catch (closeError) {
                            // Ignore close errors
                        }
                    }
                    
                    // Check if it's a connection error
                    const errorMessage = pageError instanceof Error ? pageError.message : String(pageError);
                    const isConnectionError = errorMessage.includes("Protocol error") || 
                                             errorMessage.includes("Connection closed") ||
                                             errorMessage.includes("Target closed");
                    
                    if (isConnectionError && attempt < maxRetries) {
                        // Mark browser as disconnected and retry
                        logger.warn("Browser connection error, retrying", {
                            service: "Sample",
                            attempt: attempt + 1,
                            maxRetries: maxRetries + 1,
                            error: errorMessage,
                        });
                        lastError = pageError instanceof Error ? pageError : new Error(String(pageError));
                        // Don't release browser if it's disconnected - let pool handle it
                        continue; // Retry with new browser
                    }
                    
                    // Release browser on non-connection errors
                    browserPool.releaseBrowser(browser);
                    throw pageError;
                }
            } catch (pdfError) {
                lastError = pdfError instanceof Error ? pdfError : new Error(String(pdfError));
                
                // If this is the last attempt, return error
                if (attempt === maxRetries) {
                    console.error(
                        "PDF generation error after retries:",
                        lastError.message
                    );
                    return res.status(500).json({
                        status: false,
                        message: "Error generating PDF after multiple attempts.",
                        error: lastError.message,
                    });
                }
                
                // Wait a bit before retrying
                await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
            }
        }
    } catch (error) {
        console.error(error);
        logger.error("Error downloading SSF", {
            service: "Sample",
            error: error instanceof Error ? error.message : "Unknown error",
        });

        return res.status(500).json({
            status: false,
            message: "Internal server error.",
        });
    }
};

export const updateSampleForm = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;

        if (!id) {
            return res.status(400).json({
                status: false,
                message: "Sample form ID is required",
            });
        }

        // Check if sample form exists and is not deleted
        const existingSampleForm = await SampleForm.findOne({
            _id: id,
            safeDelete: { $ne: true },
            isDeleted: { $ne: true },
        });

        if (!existingSampleForm) {
            return res.status(404).json({
                status: false,
                message: "Sample form not found",
            });
        }

        // Check if saving as draft or final
        const isDraft = req.body.status === 'draft';
        const wasDraft = existingSampleForm.status === 'draft';
        const isFinalizing = wasDraft && !isDraft;
        
        let validatedData: SampleFormInput;
        
        // Skip validation for drafts
        if (!isDraft) {
            const validationResult = sampleFormSchema.safeParse(req.body);

            if (!validationResult.success) {
                const errors = validationResult.error.issues.map(err => ({
                    field: err.path.join('.'),
                    message: err.message
                }));

                logger.warn("Sample form validation failed", {
                    service: "sample",
                    errors: errors
                });

                return res.status(400).json({
                    status: false,
                    message: "Validation failed",
                    errors: errors
                });
            }
            validatedData = validationResult.data;
        } else {
            // For drafts, use the data as-is with minimal validation
            validatedData = req.body as SampleFormInput;
        }

        const user = await userDetailsModel.findById(validatedData.userId);
        if (!user) {
            return res.status(400).json({
                status: false,
                message: "User not found"
            });
        }

        const manager = await userDetailsModel.findById(validatedData.managerId);
        if (!manager) {
            return res.status(400).json({
                status: false,
                message: "Manager not found"
            });
        }

        const samplingAddressData = {
            ...validatedData.samplingAddress,
            addressType: 'sample'
        };
        const samplingAddressId = await findOrCreateAddress(samplingAddressData);

        let reportingAddressId = null;
        if (validatedData.reportingAddress) {
            const reportingAddressData = {
                ...validatedData.reportingAddress,
                addressType: 'reporting'
            };
            reportingAddressId = await findOrCreateAddress(reportingAddressData);
        }

        let invoiceAddressId = null;
        if (validatedData.invoiceAddress) {
            const invoiceAddressData = {
                ...validatedData.invoiceAddress,
                addressType: 'invoice'
            };
            invoiceAddressId = await findOrCreateAddress(invoiceAddressData);
        }

        let courierAddressId = null;
        if (validatedData.courierAddress) {
            const courierAddressData = {
                ...validatedData.courierAddress,
                addressType: 'courier'
            };
            courierAddressId = await findOrCreateAddress(courierAddressData);
        }

        let contactPersonOneId = null;
        if (validatedData.contactPersonOne) {
            contactPersonOneId = await findOrCreateContact(validatedData.contactPersonOne);
        }

        let contactPersonTwoId = null;
        if (validatedData.contactPersonTwo) {
            contactPersonTwoId = await findOrCreateContact(validatedData.contactPersonTwo);
        }

        let contactPersonThreeId = null;
        if (validatedData.contactPersonThree) {
            contactPersonThreeId = await findOrCreateContact(validatedData.contactPersonThree);
        }

        // Generate SSF number if finalizing draft, otherwise keep existing
        let ssfNumber: string = existingSampleForm.ssfNumber;
        if (isFinalizing) {
            // Generate proper SSF number when finalizing draft
            // Use booking date for SSF number generation
            ssfNumber = await createSSF(validatedData.sampleReceivingMethod, manager.fullName, validatedData.bookingDate, validatedData.bookingLocation);
        }

        /**
         * Normalizes date-only values so they persist as the same calendar day,
         * regardless of server timezone. We store them as UTC midnight.
         */
        const parseAsUTCDate = (dateInput: string | Date) => {
            if (dateInput instanceof Date) {
                return new Date(Date.UTC(
                    dateInput.getFullYear(),
                    dateInput.getMonth(),
                    dateInput.getDate()
                ));
            }

            if (typeof dateInput === "string") {
                const trimmed = dateInput.trim();
                if (!trimmed) {
                    throw new Error("Invalid date input");
                }

                const momentDate = moment.utc(trimmed, [
                    moment.ISO_8601,
                    "YYYY-MM-DD",
                    "DD-MM-YYYY"
                ], true);

                if (momentDate.isValid()) {
                    return momentDate.startOf("day").toDate();
                }

                const fallback = new Date(trimmed);
                if (!isNaN(fallback.getTime())) {
                    return new Date(Date.UTC(
                        fallback.getFullYear(),
                        fallback.getMonth(),
                        fallback.getDate()
                    ));
                }
            }

            throw new Error("Invalid date input");
        };

        const bookingDate = parseAsUTCDate(validatedData.bookingDate);
        const samplingDate = parseAsUTCDate(validatedData.samplingDate);
        const entryExecutive = await resolveEntryAndExecutive(
            validatedData.sampleReceivingMethod,
            {
                entryId: validatedData.entryId,
                executiveId: validatedData.executiveId,
                samplingExecutiveName: validatedData.samplingExecutiveName,
                samplingExecutiveMobile: validatedData.samplingExecutiveMobile,
            },
            !isDraft
        );

        // Build update data - only include ssfNumber if it's actually changing
        const updateData: any = {
            userId: validatedData.userId,
            managerId: validatedData.managerId,
            companyName: validatedData.companyName,
            bookingDate,
            samplingDate,
            samplingAddress: samplingAddressId,
            reportingAddress: reportingAddressId,
            invoiceAddress: invoiceAddressId,
            courierAddress: courierAddressId,
            consultant: validatedData.consultant,
            gstNumber: validatedData.gstNumber,
            sourceOfLead: validatedData.sourceOfLead,
            purposeOfTesting: validatedData.purposeOfTesting,
            purposeOfTestingOther: validatedData.purposeOfTestingOther,
            export: validatedData.export,
            exportSubtype: validatedData.exportSubtype,
            fssaiSubtype: validatedData.fssaiSubtype,
            exportCountry: validatedData.exportCountry,
            annexture: validatedData.annexture || {},
            eic: validatedData.eic,
            batchNo: validatedData.batchNo,
            mfgDate: validatedData.mfgDate,
            expDate: validatedData.expDate,
            invoiceNo: validatedData.invoiceNo,
            contactPersonOne: contactPersonOneId,
            contactPersonTwo: contactPersonTwoId,
            contactPersonThree: contactPersonThreeId,
            sampleReceivingMethod: validatedData.sampleReceivingMethod,
            awbNumber: validatedData.awbNumber,
            entryId: entryExecutive.entryId ?? null,
            executiveId: entryExecutive.executiveId ?? null,
            samplingExecutiveName: entryExecutive.samplingExecutiveName,
            samplingExecutiveMobile: entryExecutive.samplingExecutiveMobile,
            sampleCollectionMethod: validatedData.sampleCollectionMethod,
            typeOfSample: validatedData.typeOfSample,
            conformity: validatedData.conformity,
            otherInstructions: validatedData.otherInstructions,
            documents: validatedData.documents,
            additionalDocuments: validatedData.additionalDocuments || [],
            samples: validatedData.samples,
            status: resolveGeneratedStatus(validatedData.status, validatedData.sampleReceivingMethod),
            safeDelete: validatedData.safeDelete,
            bookingLocation: validatedData.bookingLocation || "L-17",
        };

        const quotationData = buildQuotationData(validatedData.quotation);
        if (quotationData) {
            updateData.quotation = {
                ...quotationData,
                date: parseAsUTCDate(quotationData.date),
            };
        }

        // Only include ssfNumber in update if it's actually changing (to avoid validation issues)
        if (ssfNumber !== existingSampleForm.ssfNumber) {
            updateData.ssfNumber = ssfNumber;
        }

        const updatedSampleForm = await SampleForm.findByIdAndUpdate(
            id,
            updateData,
            { new: true, runValidators: true }
        );

        if (!updatedSampleForm) {
            return res.status(404).json({
                status: false,
                message: "Sample form not found after update",
            });
        }

        logger.info("Sample form updated successfully", {
            service: "sample",
            sampleFormId: updatedSampleForm._id,
            ssfNumber: updatedSampleForm.ssfNumber,
            companyName: updatedSampleForm.companyName,
            updatedBy: validatedData.userId,
            wasDraft,
            isFinalizing
        });

        return res.status(200).json({
            status: true,
            message: "Sample form updated successfully",
            data: {
                id: updatedSampleForm._id,
                ssfNumber: updatedSampleForm.ssfNumber,
                companyName: updatedSampleForm.companyName,
                bookingDate: updatedSampleForm.bookingDate,
                samplingDate: updatedSampleForm.samplingDate,
                purposeOfTesting: updatedSampleForm.purposeOfTesting,
                status: updatedSampleForm.status,
                quotation: updatedSampleForm.quotation,
                additionalDocuments: updatedSampleForm.additionalDocuments,
                updatedAt: updatedSampleForm.updatedAt
            }
        });

    } catch (error) {
        console.error(error);
        if (error instanceof Error && /entry|executive/i.test(error.message)) {
            return res.status(400).json({
                status: false,
                message: error.message,
            });
        }
        logger.error("Error updating sample form", {
            service: "sample",
            error: error instanceof Error ? error.message : "Unknown error",
        });

        return res.status(500).json({
            status: false,
            message: "Internal server error."
        });
    }
};

// Get user's draft sample forms
export const getUserDrafts = async (req: Request, res: Response) => {
    try {
        const { userId } = req.body;

        if (!userId) {
            return res.status(400).json({
                status: false,
                message: "User ID is required"
            });
        }

        const drafts = await SampleForm.find({
            userId: userId,
            status: 'draft',
            safeDelete: false
        })
        .populate('samplingAddress')
        .populate('reportingAddress')
        .populate('contactPersonOne')
        .sort({ updatedAt: -1 });

        return res.status(200).json({
            status: true,
            message: "User drafts retrieved successfully",
            data: drafts
        });
    } catch (error) {
        logger.error("Error getting user drafts", {
            service: "sample",
            error: error instanceof Error ? error.message : "Unknown error",
        });

        return res.status(500).json({
            status: false,
            message: "Internal server error"
        });
    }
};
