import { Request, Response } from "express";
import mongoose from "mongoose";
import logger from "../../utils/logger";
import Indent, { IProduct, IRaised } from "../../models/indent.model";
import userDetails from "../../models/userDetails.model";
import { object, promise } from "zod";
import { routeParam } from "../../utils/routeParam";


function getCurrentFinancialYear(): string {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const startYear = month >= 3 ? year : year - 1;
    const endYear = startYear + 1;
    const yy = (y: number) => String(y).slice(-2);
    return `${yy(startYear)}-${yy(endYear)}`;
}


async function calculateIndentNo(accountManagerName: string): Promise<string> {
    const user = await userDetails.findOne({
        _id: accountManagerName,
        isActive: true,
        safeDelete: false,
    }).select("userName");

    if (!user?.userName) {
        throw new Error("Account manager not found");
    }

    const userName = user.userName
        .replace(/team/gi, "")
        .replace(/\s+/g, "")
        .trim()
        .toUpperCase();

    if (!userName) {
        throw new Error("Account manager userName is invalid for indent number");
    }

    const financialYear = getCurrentFinancialYear();
    const prefix = `FL/I/${userName}/${financialYear}/`;
    const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    let count = await Indent.countDocuments({
        indent_no: new RegExp(`^${escapedPrefix}`),
        safeDelete: { $ne: true },
    });

    let attempts = 0;
    const maxAttempts = 10;

    while (attempts < maxAttempts) {
        const sequence = String(count + 1).padStart(4, "0");
        const indentNo = `${prefix}${sequence}`;

        const existing = await Indent.findOne({ indent_no: indentNo });
        if (!existing) {
            return indentNo;
        }

        count++;
        attempts++;
    }

    throw new Error("Failed to generate unique indent number after multiple attempts");
}

function isNonEmptyString(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0;
}

function isValidNumber(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value);
}

function validateRaised(
    raised: unknown,
    fieldName: string
): { ok: true; data: IRaised } | { ok: false; message: string } {
    if (!raised || typeof raised !== "object") {
        return { ok: false, message: `${fieldName} is required and must be an object` };
    }

    const data = raised as Record<string, unknown>;

    if (data.name !== undefined && data.name !== null && typeof data.name !== "string") {
        return { ok: false, message: `${fieldName}.name must be a string` };
    }

    if (!isNonEmptyString(data.contact_no)) {
        return { ok: false, message: `${fieldName}.contact_no is required and must be a string` };
    }

    if (!isNonEmptyString(data.email)) {
        return { ok: false, message: `${fieldName}.email is required and must be a string` };
    }

    if (!isNonEmptyString(data.full_address)) {
        return { ok: false, message: `${fieldName}.full_address is required and must be a string` };
    }

    return {
        ok: true,
        data: {
            name: typeof data.name === "string" ? data.name.trim() : undefined,
            contact_no: String(data.contact_no).trim(),
            email: String(data.email).trim().toLowerCase(),
            full_address: String(data.full_address).trim(),
        },
    };
}

function validateProducts(
    products: unknown
): { ok: true; data: IProduct[] } | { ok: false; message: string } {
    if (!Array.isArray(products) || products.length === 0) {
        return { ok: false, message: "indent_product is required and must be a non-empty array" };
    }

    const validated: IProduct[] = [];

    for (let i = 0; i < products.length; i++) {
        const product = products[i];
        if (!product || typeof product !== "object") {
            return { ok: false, message: `indent_product[${i}] must be an object` };
        }

        const p = product as Record<string, unknown>;

        if (!isNonEmptyString(p.item_description)) {
            return {
                ok: false,
                message: `indent_product[${i}].item_description is required and must be a string`,
            };
        }

        if (!isNonEmptyString(p.hsn_sac)) {
            return {
                ok: false,
                message: `indent_product[${i}].hsn_sac is required and must be a string`,
            };
        }

        if (!isValidNumber(p.qty) || p.qty < 0) {
            return {
                ok: false,
                message: `indent_product[${i}].qty is required and must be a non-negative number`,
            };
        }

        if (!isValidNumber(p.rate) || p.rate < 0) {
            return {
                ok: false,
                message: `indent_product[${i}].rate is required and must be a non-negative number`,
            };
        }

        const cGst = p.c_gst === undefined ? 0 : p.c_gst;
        const sGst = p.s_gst === undefined ? 0 : p.s_gst;

        if (!isValidNumber(cGst) || cGst < 0) {
            return {
                ok: false,
                message: `indent_product[${i}].c_gst must be a non-negative number`,
            };
        }

        if (!isValidNumber(sGst) || sGst < 0) {
            return {
                ok: false,
                message: `indent_product[${i}].s_gst must be a non-negative number`,
            };
        }

        const amount =
            p.amount === undefined || p.amount === null
                ? Number(p.qty) * Number(p.rate) + Number(cGst) + Number(sGst)
                : p.amount;

        if (!isValidNumber(amount) || amount < 0) {
            return {
                ok: false,
                message: `indent_product[${i}].amount must be a non-negative number`,
            };
        }

        validated.push({
            item_description: String(p.item_description).trim(),
            // hsn_sac: String(p.hsn_sac).trim(),
            qty: Number(p.qty),
            rate: Number(p.rate),
            //  c_gst: Number(cGst),
            //  s_gst: Number(sGst),
            amount: Number(amount),
        });
    }

    return { ok: true, data: validated };
}

export const createIndent = async (req: Request, res: Response) => {
    try {

        const {
            indent_date,
            place_of_supply,
            department_name,
            contact_no,
            indent_raised_to,
            indent_raised_by,
            subject,
            indent_product,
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

        if (!isNonEmptyString(department_name)) {
            return res.status(400).json({
                status: false,
                message: "department_name is required and must be a string",
            });
        }

        if (!isNonEmptyString(contact_no)) {
            return res.status(400).json({
                status: false,
                message: "contact_no is required and must be a string",
            });
        }

        if (!isNonEmptyString(subject)) {
            return res.status(400).json({
                status: false,
                message: "subject is required and must be a string",
            });
        }

        if (indent_date !== undefined && indent_date !== null && isNaN(Date.parse(String(indent_date)))) {
            return res.status(400).json({
                status: false,
                message: "indent_date must be a valid date",
            });
        }

        if (note !== undefined && note !== null && typeof note !== "string") {
            return res.status(400).json({
                status: false,
                message: "note must be a string",
            });
        }

        const raisedTo = validateRaised(indent_raised_to, "indent_raised_to");
        if (!raisedTo.ok) {
            return res.status(400).json({ status: false, message: raisedTo.message });
        }

        const raisedBy = validateRaised(indent_raised_by, "indent_raised_by");
        if (!raisedBy.ok) {
            return res.status(400).json({ status: false, message: raisedBy.message });
        }

        const products = validateProducts(indent_product);
        if (!products.ok) {
            return res.status(400).json({ status: false, message: products.message });
        }

        // Prefer accountManagerName for indent number; fall back to userId (creator)
        const managerId = accountManagerName;
        if (!managerId || !mongoose.Types.ObjectId.isValid(managerId)) {
            return res.status(400).json({
                status: false,
                message: "accountManagerName or userId must be a valid ObjectId",
            });
        }

        if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({
                status: false,
                message: "userId must be a valid ObjectId",
            });
        }

        const creator = await userDetails.findOne({
            _id: userId,
            isActive: true,
            safeDelete: false,
        }).select("_id");

        if (!creator) {
            return res.status(404).json({
                status: false,
                message: "User not found",
            });
        }

        const indent_no = await calculateIndentNo(String(managerId));

        const indent = await Indent.create({
            indent_no,
            indent_date: indent_date ? new Date(indent_date) : new Date(),
            place_of_supply: place_of_supply.trim(),
            department_name: department_name.trim(),
            contact_no: contact_no.trim(),
            indent_raised_to: raisedTo.data,
            indent_raised_by: raisedBy.data,
            subject: subject.trim(),
            indent_product: products.data,
            note: typeof note === "string" ? note.trim() : undefined,
            createdBy: userId,
        });

        return res.status(201).json({
            status: true,
            message: "Indent created successfully",
            data: indent,
        });
    } catch (error) {
        console.error(error);
        logger.error("Error creating indent", {
            service: "Indent",
            error,
        });

        const message =
            error instanceof Error && error.message === "Account manager not found"
                ? "Account manager not found"
                : "internal server error";

        return res.status(error instanceof Error && error.message === "Account manager not found" ? 404 : 500).json({
            status: false,
            message,
        });
    }
};

export const updateIndent = async (req: Request, res: Response) => {
    try {
        const id = routeParam(req.params.id);
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                status: false,
                message: "Invalid indent Id"
            })
        }

        const {
            indent_no,
            place_of_supply,
            department_name,
            contact_no,
            subject,
            indent_product,
            note

        } = req.body;

        const existingIndent = await Indent.findOneAndUpdate({
            _id: id,
            safeDelete: false,
            isActive: true
        },
            {
                $set: {
                    indent_no,
                    place_of_supply,
                    department_name,
                    contact_no,
                    subject,
                    indent_product,
                    note
                }
            },
            {
                new: true,
                runValidators: true
            },
        );

        if (!existingIndent) {
            return res.status(404).json({
                status: false,
                message: "Indent not found"
            })
        }

        return res.status(200).json({
            status: true,
            message: "Indent updated Succesfully",
            data: existingIndent

        })

    } catch (error) {
        console.error(error)
        logger.error('Error creating indent', {
            service: 'Indent',
            error
        })

        return res.status(500).json({
            status: false,
            message: "internal server error"
        });
    }
}

export const getAllIndent = async (req: Request, res: Response) => {
    try {

        const page = Math.max(Number(req.query.page) || 1, 1);
        const limit = 10;
        const skip = (page - 1) * limit;
        const filter = {
            safeDelete: false,
            isActive: true,
        }

        const [indents, totalIndent] = await Promise.all([
            Indent.find(filter)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit),

            Indent.countDocuments(filter),

        ])

        return res.status(200).json({
            status: true,
            message: "Indents fetched successfully",
            data: indents,
            pagination: {
                currentPage: page,
                limit: limit,
                totalRecords: totalIndent,
                totalPages: Math.ceil(totalIndent / limit),
            }
        })
    } catch (error) {
        console.error(error)
        logger.error('Error creating indent', {
            service: 'Indent',
            error
        })

        return res.status(500).json({
            status: false,
            message: "internal server error"
        });
    }
}

export const getIndentByUserId = async (req: Request, res: Response) => {
    try {
        const id = routeParam(req.params.id);
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                status: false,
                message: "Invalid user Id"
            })
        }
        const indent = await Indent.find({
            createdBy: id,
            safeDelete: false,
            isActive: true,
        })
        if (indent.length === 0)
            return res.status(404).json({
                status: false,
                message: "Indent not found",
            })
        return res.status(200).json({
            status: true,
            message: "Fetched successfully",
            data: indent,
        })
    } catch (error) {
        console.error(error)
        logger.error('Error creating indent', {
            service: 'Indent',
            error
        })

        return res.status(500).json({
            status: false,
            message: "internal server error"
        });
    }
}

export const getIndentById = async (req: Request, res: Response) => {
    try {
        const id = routeParam(req.params.id);
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                status: false,
                message: "Invalid Indent Id"
            })
        }

        const indent = await Indent.findOne({
            _id: id,
            safeDelete: false,
            isActive: true

        })

        if (!indent)
            return res.status(400).json({
                status: false,
                message: "Indent not found",
            })
        return res.status(200).json({
            status: true,
            message: "Fetched successfully",
            data: indent,
        })

    } catch (error) {
        console.error(error)
        logger.error('Error creating indent', {
            service: 'Indent',
            error
        })

        return res.status(500).json({
            status: false,
            message: "internal server error"
        });
    }
}
