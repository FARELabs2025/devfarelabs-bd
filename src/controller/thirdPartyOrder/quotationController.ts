import { Request, Response } from "express";
import { routeParam } from "../../utils/routeParam";
import mongoose from "mongoose";
import logger from "../../utils/logger";
import Quotation, {
    Address,
    CustomerDetails,
    IProducts,
} from "../../models/quotation.model";
import userDetails from "../../models/userDetails.model";

async function calculateQuotationNo(accountManagerId: string): Promise<string> {
    const user = await userDetails
        .findOne({
            _id: accountManagerId,
            isActive: true,
            safeDelete: false,
        })
        .select("userName");

    if (!user?.userName) {
        throw new Error("Account manager not found");
    }

    const digits = user.userName.match(/\d+/g);
    const teamNumber = digits?.[digits.length - 1];

    if (!teamNumber) {
        throw new Error("Account manager userName is invalid for quotation number");
    }

    const prefix = `FL/QT/${teamNumber}/`;
    const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    let count = await Quotation.countDocuments({
        quotation_no: new RegExp(`^${escapedPrefix}`),
        safeDelete: { $ne: true },
    });

    let attempts = 0;
    const maxAttempts = 10;

    while (attempts < maxAttempts) {
        const sequence = String(count + 1).padStart(6, "0");
        const quotationNo = `${prefix}${sequence}`;

        const existing = await Quotation.findOne({ quotation_no: quotationNo });
        if (!existing) {
            return quotationNo;
        }

        count++;
        attempts++;
    }

    throw new Error("Failed to generate unique quotation number after multiple attempts");
}

function isNonEmptyString(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0;
}

function toFiniteNumber(value: unknown): number | undefined {
    if (typeof value === "number" && Number.isFinite(value)) {
        return value;
    }
    if (typeof value === "string" && value.trim() !== "") {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) {
            return parsed;
        }
    }
    return undefined;
}

function validateAddress(
    address: unknown,
    fieldName: string
): { ok: true; data: Address } | { ok: false; message: string } {
    if (!address || typeof address !== "object") {
        return { ok: false, message: `${fieldName} must be an object` };
    }

    const data = address as Record<string, unknown>;

    if (!isNonEmptyString(data.full_address)) {
        return {
            ok: false,
            message: `${fieldName}.full_address is required and must be a string`,
        };
    }

    const pinCode = toFiniteNumber(data.pin_code);
    if (pinCode === undefined || pinCode < 100000 || pinCode > 999999) {
        return {
            ok: false,
            message: `${fieldName}.pin_code is required and must be a 6-digit number`,
        };
    }

    return {
        ok: true,
        data: {
            full_address: String(data.full_address).trim(),
            pin_code: pinCode,
        },
    };
}

function validateCustomerDetails(
    customer: unknown,
    fieldName: string
): { ok: true; data: CustomerDetails } | { ok: false; message: string } {
    if (!customer || typeof customer !== "object") {
        return { ok: false, message: `${fieldName} is required and must be an object` };
    }

    const data = customer as Record<string, unknown>;

    if (!isNonEmptyString(data.company_name)) {
        return {
            ok: false,
            message: `${fieldName}.company_name is required and must be a string`,
        };
    }

    if (!isNonEmptyString(data.gst_no)) {
        return {
            ok: false,
            message: `${fieldName}.gst_no is required and must be a string`,
        };
    }

    if (!isNonEmptyString(data.mobile_no)) {
        return {
            ok: false,
            message: `${fieldName}.mobile_no is required and must be a string`,
        };
    }

    if (!isNonEmptyString(data.email)) {
        return {
            ok: false,
            message: `${fieldName}.email is required and must be a string`,
        };
    }

    if (data.others !== undefined && data.others !== null && typeof data.others !== "string") {
        return { ok: false, message: `${fieldName}.others must be a string` };
    }

    if (!Array.isArray(data.address) || data.address.length === 0) {
        return {
            ok: false,
            message: `${fieldName}.address is required and must be a non-empty array`,
        };
    }

    const addresses: Address[] = [];
    for (let i = 0; i < data.address.length; i++) {
        const address = validateAddress(data.address[i], `${fieldName}.address[${i}]`);
        if (!address.ok) {
            return address;
        }
        addresses.push(address.data);
    }

    return {
        ok: true,
        data: {
            company_name: String(data.company_name).trim(),
            gst_no: String(data.gst_no).trim().toUpperCase(),
            mobile_no: String(data.mobile_no).trim(),
            email: String(data.email).trim().toLowerCase(),
            others: typeof data.others === "string" ? data.others.trim() : undefined,
            address: addresses,
        },
    };
}

function validateProducts(
    products: unknown
): { ok: true; data: IProducts[] } | { ok: false; message: string } {
    if (!Array.isArray(products) || products.length === 0) {
        return { ok: false, message: "products is required and must be a non-empty array" };
    }

    const validated: IProducts[] = [];

    for (let i = 0; i < products.length; i++) {
        const product = products[i];
        if (!product || typeof product !== "object") {
            return { ok: false, message: `products[${i}] must be an object` };
        }

        const p = product as Record<string, unknown>;

        if (!isNonEmptyString(p.item_description)) {
            return {
                ok: false,
                message: `products[${i}].item_description is required and must be a string`,
            };
        }

        const qty = toFiniteNumber(p.qty);
        if (qty === undefined || qty < 0) {
            return {
                ok: false,
                message: `products[${i}].qty is required and must be a non-negative number`,
            };
        }

        const rate = toFiniteNumber(p.rate);
        if (rate === undefined || rate < 0) {
            return {
                ok: false,
                message: `products[${i}].rate is required and must be a non-negative number`,
            };
        }

        const discount = p.discount === undefined || p.discount === null ? 0 : toFiniteNumber(p.discount);
        if (discount === undefined || discount < 0) {
            return {
                ok: false,
                message: `products[${i}].discount must be a non-negative number`,
            };
        }

        const igstRaw =
            p.igst && typeof p.igst === "object" ? (p.igst as Record<string, unknown>) : {};

        const igstPercentage =
            igstRaw.percentage === undefined || igstRaw.percentage === null
                ? 0
                : toFiniteNumber(igstRaw.percentage);

        if (igstPercentage === undefined || igstPercentage < 0) {
            return {
                ok: false,
                message: `products[${i}].igst.percentage must be a non-negative number`,
            };
        }

        const taxableAmount = qty * rate - discount;
        const computedIgstAmt = (taxableAmount * igstPercentage) / 100;

        const igstAmt =
            igstRaw.amt === undefined || igstRaw.amt === null
                ? computedIgstAmt
                : toFiniteNumber(igstRaw.amt);

        if (igstAmt === undefined || igstAmt < 0) {
            return {
                ok: false,
                message: `products[${i}].igst.amt must be a non-negative number`,
            };
        }

        const totalAmount =
            p.total_amount === undefined || p.total_amount === null
                ? taxableAmount + igstAmt
                : toFiniteNumber(p.total_amount);

        if (totalAmount === undefined || totalAmount < 0) {
            return {
                ok: false,
                message: `products[${i}].total_amount must be a non-negative number`,
            };
        }

        validated.push({
            item_description: String(p.item_description).trim(),
            qty,
            rate,
            discount,
            igst: {
                percentage: igstPercentage,
                amt: igstAmt,
            },
            total_amount: totalAmount,
        });
    }

    return { ok: true, data: validated };
}

function handleQuotationError(res: Response, error: unknown, logMessage: string) {
    console.error(error);
    logger.error(logMessage, {
        service: "Quotation",
        error,
    });

    const isAccountManagerMissing =
        error instanceof Error && error.message === "Account manager not found";
    const isInvalidUserName =
        error instanceof Error &&
        error.message === "Account manager userName is invalid for quotation number";

    const message = isAccountManagerMissing || isInvalidUserName
        ? (error as Error).message
        : "internal server error";

    const statusCode = isAccountManagerMissing ? 404 : isInvalidUserName ? 400 : 500;

    return res.status(statusCode).json({
        status: false,
        message,
    });
}

export const createQuotation = async (req: Request, res: Response) => {
    try {
        const {
            quotation_date,
            place_of_supply,
            sales_person,
            contact_number,
            bill_to,
            ship_to,
            subject,
            products,
            note,
            userId,
            accountManagerName,
        } = req.body;

        if (!isNonEmptyString(place_of_supply)) {
            return res.status(400).json({
                status: false,
                message: "place_of_supply is required and must be a string",
            });
        }

        if (!isNonEmptyString(sales_person)) {
            return res.status(400).json({
                status: false,
                message: "sales_person is required and must be a string",
            });
        }

        if (!isNonEmptyString(contact_number)) {
            return res.status(400).json({
                status: false,
                message: "contact_number is required and must be a string",
            });
        }

        if (!isNonEmptyString(subject)) {
            return res.status(400).json({
                status: false,
                message: "subject is required and must be a string",
            });
        }

        if (
            quotation_date !== undefined &&
            quotation_date !== null &&
            isNaN(Date.parse(String(quotation_date)))
        ) {
            return res.status(400).json({
                status: false,
                message: "quotation_date must be a valid date",
            });
        }

        if (note !== undefined && note !== null && typeof note !== "string") {
            return res.status(400).json({
                status: false,
                message: "note must be a string",
            });
        }

        const billTo = validateCustomerDetails(bill_to, "bill_to");
        if (!billTo.ok) {
            return res.status(400).json({ status: false, message: billTo.message });
        }

        const shipTo = validateCustomerDetails(ship_to, "ship_to");
        if (!shipTo.ok) {
            return res.status(400).json({ status: false, message: shipTo.message });
        }

        const validatedProducts = validateProducts(products);
        if (!validatedProducts.ok) {
            return res.status(400).json({ status: false, message: validatedProducts.message });
        }

        const managerId = accountManagerName;
        if (!managerId || !mongoose.Types.ObjectId.isValid(managerId)) {
            return res.status(400).json({
                status: false,
                message: "accountManagerName must be a valid ObjectId",
            });
        }

        if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({
                status: false,
                message: "userId must be a valid ObjectId",
            });
        }

        const creator = await userDetails
            .findOne({
                _id: userId,
                isActive: true,
                safeDelete: false,
            })
            .select("_id");

        if (!creator) {
            return res.status(404).json({
                status: false,
                message: "User not found",
            });
        }

        const quotation_no = await calculateQuotationNo(String(managerId));

        const quotation = await Quotation.create({
            quotation_no,
            quotation_date: quotation_date ? new Date(quotation_date) : new Date(),
            place_of_supply: place_of_supply.trim(),
            sales_person: sales_person.trim(),
            contact_number: contact_number.trim(),
            bill_to: billTo.data,
            ship_to: shipTo.data,
            subject: subject.trim(),
            products: validatedProducts.data,
            note: typeof note === "string" ? note.trim() : undefined,
            createdBy: userId,
        });

        return res.status(201).json({
            status: true,
            message: "Quotation created successfully",
            data: quotation,
        });
    } catch (error) {
        return handleQuotationError(res, error, "Error creating quotation");
    }
};

export const updateQuotation = async (req: Request, res: Response) => {
    try {
        const id = routeParam(req.params.id);
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                status: false,
                message: "Invalid quotation Id",
            });
        }

        const {
            quotation_date,
            place_of_supply,
            sales_person,
            contact_number,
            bill_to,
            ship_to,
            subject,
            products,
            note,
        } = req.body;

        const update: Record<string, unknown> = {};

        if (place_of_supply !== undefined) {
            if (!isNonEmptyString(place_of_supply)) {
                return res.status(400).json({
                    status: false,
                    message: "place_of_supply must be a string",
                });
            }
            update.place_of_supply = place_of_supply.trim();
        }

        if (sales_person !== undefined) {
            if (!isNonEmptyString(sales_person)) {
                return res.status(400).json({
                    status: false,
                    message: "sales_person must be a string",
                });
            }
            update.sales_person = sales_person.trim();
        }

        if (contact_number !== undefined) {
            if (!isNonEmptyString(contact_number)) {
                return res.status(400).json({
                    status: false,
                    message: "contact_number must be a string",
                });
            }
            update.contact_number = contact_number.trim();
        }

        if (subject !== undefined) {
            if (!isNonEmptyString(subject)) {
                return res.status(400).json({
                    status: false,
                    message: "subject must be a string",
                });
            }
            update.subject = subject.trim();
        }

        if (quotation_date !== undefined && quotation_date !== null) {
            if (isNaN(Date.parse(String(quotation_date)))) {
                return res.status(400).json({
                    status: false,
                    message: "quotation_date must be a valid date",
                });
            }
            update.quotation_date = new Date(quotation_date);
        }

        if (note !== undefined) {
            if (note !== null && typeof note !== "string") {
                return res.status(400).json({
                    status: false,
                    message: "note must be a string",
                });
            }
            update.note = typeof note === "string" ? note.trim() : undefined;
        }

        if (bill_to !== undefined) {
            const billTo = validateCustomerDetails(bill_to, "bill_to");
            if (!billTo.ok) {
                return res.status(400).json({ status: false, message: billTo.message });
            }
            update.bill_to = billTo.data;
        }

        if (ship_to !== undefined) {
            const shipTo = validateCustomerDetails(ship_to, "ship_to");
            if (!shipTo.ok) {
                return res.status(400).json({ status: false, message: shipTo.message });
            }
            update.ship_to = shipTo.data;
        }

        if (products !== undefined) {
            const validatedProducts = validateProducts(products);
            if (!validatedProducts.ok) {
                return res.status(400).json({ status: false, message: validatedProducts.message });
            }
            update.products = validatedProducts.data;
        }

        const existingQuotation = await Quotation.findOneAndUpdate(
            {
                _id: id,
                safeDelete: false,
                isActive: true,
            },
            { $set: update },
            {
                new: true,
                runValidators: true,
            }
        );

        if (!existingQuotation) {
            return res.status(404).json({
                status: false,
                message: "Quotation not found",
            });
        }

        return res.status(200).json({
            status: true,
            message: "Quotation updated successfully",
            data: existingQuotation,
        });
    } catch (error) {
        return handleQuotationError(res, error, "Error updating quotation");
    }
};

export const getAllQuotation = async (req: Request, res: Response) => {
    try {
        const page = Math.max(Number(req.query.page) || 1, 1);
        const limit = 10;
        const skip = (page - 1) * limit;
        const filter = {
            safeDelete: false,
            isActive: true,
        };

        const [quotations, totalQuotation] = await Promise.all([
            Quotation.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
            Quotation.countDocuments(filter),
        ]);

        return res.status(200).json({
            status: true,
            message: "Quotations fetched successfully",
            data: quotations,
            pagination: {
                currentPage: page,
                limit,
                totalRecords: totalQuotation,
                totalPages: Math.ceil(totalQuotation / limit),
            },
        });
    } catch (error) {
        return handleQuotationError(res, error, "Error fetching quotations");
    }
};

export const getQuotById = async (req: Request, res: Response) => {
    try {
        const id = routeParam(req.params.id);
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                status: false,
                message: "Invalid quotation Id",
            });
        }

        const quotation = await Quotation.findOne({
            _id: id,
            safeDelete: false,
            isActive: true,
        });

        if (!quotation) {
            return res.status(404).json({
                status: false,
                message: "Quotation not found",
            });
        }

        return res.status(200).json({
            status: true,
            message: "Fetched successfully",
            data: quotation,
        });
    } catch (error) {
        return handleQuotationError(res, error, "Error fetching quotation by id");
    }
};

export const getQuotByUserId = async (req: Request, res: Response) => {
    try {
        const id = routeParam(req.params.id);
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                status: false,
                message: "Invalid user Id",
            });
        }

        const quotations = await Quotation.find({
            createdBy: id,
            safeDelete: false,
            isActive: true,
        }).sort({ createdAt: -1 });

        if (quotations.length === 0) {
            return res.status(404).json({
                status: false,
                message: "Quotation not found",
            });
        }

        return res.status(200).json({
            status: true,
            message: "Fetched successfully",
            data: quotations,
        });
    } catch (error) {
        return handleQuotationError(res, error, "Error fetching quotation by user id");
    }
};
