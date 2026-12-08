import { Request, Response } from "express";
import { routeParam } from "../../utils/routeParam";
import mongoose from "mongoose";
import logger from "../../utils/logger";
import TPOrder from "../../models/TPOrder.model";
import userDetails from "../../models/userDetails.model";
import { orderDetails } from "../sample/dashboardController";

export const createTPOrder = async (req: Request, res: Response) => {
    try {
        const {
            jobDetails,
            purchaseOrder,
            customerPayment,
            userId,
        } = req.body;

        // validate job details

        if (!jobDetails) {
            return res.status(400).json({
                status: false,
                message: "jobdetails must be an object"
            });
        }

        if (!jobDetails.lab || !jobDetails.lab.trim()) {
            return res.status(400).json({
                ststus: false,
                message: "Lab in jobDetails is required and must be a string"
            });
        }

        if (!jobDetails.customerName || !jobDetails.customerName.trim()) {
            return res.status(400).json({
                ststus: false,
                message: "CustomerName in jobDetails is required and must be a string"
            });

        }

        if (!jobDetails.accountManagerName || !mongoose.Types.ObjectId.isValid(
            jobDetails.accountManagerName
        )) {
            return res.status(400).json({
                ststus: false,
                message: "accountManager in jobDetails must be a valid ObjectId"
            });


        }

        if (!Array.isArray(jobDetails.sampleDetails) || jobDetails.sampleDetails.length === 0) {
            return res.status(400).json({
                ststus: false,
                message: "sampleDetails in jobDetails is required be a non-empty array"
            });
        }

        for (const sample of jobDetails.sampleDetails) {
            if (!sample.sample || !sample.parameter) {
                return res.status(400).json({
                    status: false,
                    message: "Each sampleDetails item must be an object"
                })
            }

            if (!sample.sample.trim() || !sample.parameter.trim()) {
                return res.status(400).json({
                    status: false,
                    message:
                        "sample and parameter in sampleDetails is required and must be a string"
                });
            }

            // if (typeof sample.parameter !== "string" || !sample.parameter.trim()) {
            //     return res.status(400).json({
            //         status: false,
            //         message:
            //             "Parameter in sampleDetails is required and must be a string"
            //     });
            // }
        }

        // validate documents of jobdetails

        if (!Array.isArray(jobDetails.documents) || jobDetails.documents.length === 0) {
            return res.status(400).json({
                status: false,
                message: "documents in jobDetails must be a non-empty array"
            });
        }

        for (const document of jobDetails.documents) {
            if (!document.fileName || !document.url || !document.type) {
                return res.status(400).json({
                    status: false,
                    message: "Missing required document fields in jobDetails. filename, url and type"
                });
            }

            if (
                typeof document.fileName !== "string" || !document.fileName.trim() ||
                typeof document.url !== "string" || !document.url.trim() ||
                typeof document.type !== "string" || !document.type.trim()
            ) {
                return res.status(400).json({
                    status: false,
                    message: "Document fileName, url and type is required and must be a string"
                });
            }

            // if (typeof document.url !== "string" || !document.url.trim()) {
            //     return res.status(400).json({
            //         status: false,
            //         message: "Document url is required and must be a string"
            //     });
            // }

            // if (typeof document.type !== "string" || !document.type.trim()) {
            //     return res.status(400).json({
            //         status: false,
            //         message: "Document type is required and must be a string"
            //     });
            // }

            if (document.uploadedAt !== undefined) {
                const date = new Date(document.uploadedAt);
                if (isNaN(date.getTime())) {
                    return res.status(400).json({
                        status: false,
                        messsage: "Document uploadedAt must be a valid date"
                    });
                }
            }
        }
        //validate purchaseOrder

        if (!purchaseOrder) {
            return res.status(400).json({
                status: false,
                message: "PurchaseOrder is required must be an object"
            });
        }

        if (!purchaseOrder.poNumber || !purchaseOrder.poNumber.trim()) {
            return res.status(400).json({
                status: false,
                message: "poNumber in purchaseOrder is required and must be a string"
            });
        }

        if (!purchaseOrder.poDate || isNaN(Date.parse(String(purchaseOrder.poDate)))) {
            return res.status(400).json({
                status: false,
                message: "poDate in purchaseOrder is required and must be a valid date"
            });
        }

        if (!purchaseOrder.poAmount || !purchaseOrder.poAmount.trim()) {
            return res.status(400).json({
                status: false,
                message: "poAmount in purchaseOrder is required and must be a String"
            });
        }

        if (!Array.isArray(purchaseOrder.documents) || purchaseOrder.documents.length === 0) {
            return res.status(400).json({
                status: false,
                message: "Documents in purchaseOrder is required must be non-empty array"
            });
        }

        for (const document of purchaseOrder.documents) {
            if (!document.fileName || !document.url || !document.type) {
                return res.status(400).json({
                    status: false,
                    message: "Missing required document fields. fileName, url and type"
                });
            }

            if (!document.fileName.trim() || !document.url.trim() || !document.type.trim()) {
                return res.status(400).json({
                    status: false,
                    message: "PurchaseOrder Document fileName, url and type cannot be empty"
                });
            }
            // if (typeof document.url !== "string" || !document.url.trim()) {
            //     return res.status(400).json({
            //         status: false,
            //         message: "purchaseOrder document url is required"
            //     });
            // }

            if (document.uploadedAt !== undefined && isNaN(Date.parse(String(document.uploadedAt)))) {
                return res.status(400).json({
                    status: false,
                    message: "purchaseOrder document uploadedAt must be a valid date"
                });
            }
        }

        // validate customerPayment

        if (!customerPayment) {
            return res.status(400).json({
                status: false,
                message: "customerPayment is required and must be an object"
            });
        }

        if (!customerPayment.quotation || !customerPayment.quotation.trim()) {
            return res.status(400).json({
                status: false,
                message: "Quotation in customerPayment is required and must be a string"
            });

        }

        if (typeof customerPayment.totalAmt !== "number" || !Number.isFinite(customerPayment.totalAmt)) {

            return res.status(400).json({
                status: false,
                message: "totalAmt in customerPayment must be a valid number"
            });
        }

        if (!Array.isArray(customerPayment.documents) || customerPayment.documents.length === 0) {

            return res.status(400).json({
                status: false,
                message: "Documents in customerPayment is required and must be a non-empty array"
            });
        }

        for (const document of customerPayment.documents) {
            if (!document.fileName || !document.url || !document.type) {
                return res.status(400).json({
                    status: false,
                    message: "MIssing required document fields. filename, url and type in customerPayment and must be an object"
                });
            }
            if (!document.fileName.trim() || !document.url.trim() || !document.type.trim()) {
                return res.status(400).json({
                    status: false,
                    message: "customerPayment document filename, url and type is required"
                });
            }

            // if (typeof document.url !== "string" || !document.url.trim()) {
            //     return res.status(400).json({
            //         status: false,
            //         message: "customerPayment document url is required"
            //     });
            // }
            // if (typeof document.type !== "string" || !document.type.trim()) {
            //     return res.status(400).json({
            //         status: false,
            //         message: "customerPayment document type is required"
            //     })
            // }

            if (document.uploadedAt !== undefined && isNaN(Date.parse(String(document.uploadedAt)))) {
                return res.status(400).json({
                    status: false,
                    message: "customerPayment document uploadAt must be a valid date"
                })
            }
        }
        // validate payment

        if (!Array.isArray(customerPayment.payment) || customerPayment.payment.length === 0) {
            return res.status(400).json({
                status: false,
                message: "payment in customerPayment must be a non-empty array"
            })
        }

        for (const payment of customerPayment.payment) {
            if (payment.amt === undefined || payment.amt === null || payment.creditedAt === undefined || payment.creditedAt === null) {
                return res.status(400).json({
                    status: false,
                    message: "Missing required payment fields and must be an object"
                })
            }

            if (typeof payment.amt !== "number" || !Number.isFinite(payment.amt)) {
                return res.status(400).json({
                    status: false,
                    message: "amt in payment must be a valid number"
                })
            }

            if (!payment.creditedAt || isNaN(Date.parse(String(payment.creditedAt)))) {
                return res.status(400).json({
                    status: false,
                    message: "payment creditedAt must be a valid date"
                });
            }
        }

        // Validate userId
        if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({
                status: false,
                message: "userId must be a valid ObjectId"
            });
        }
        // create TP order

        const order = await TPOrder.create({
            jobDetails,
            purchaseOrder,
            customerPayment,
            createdBy: userId
        });

        return res.status(201).json({
            status: true,
            message: "TP order created successfully",
            data: order,
        });

    } catch (error) {
        console.error(error);
        logger.error("failed to create order", {
            service: "TPOrder",
            error,
        });
        return res.status(500).json({
            status: false,
            message: "internal server error"
        });
    }
};

export const updateTPOrder = async (req: Request, res: Response) => {
    try {
        const id = routeParam(req.params.id);
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                status: false,
                message: 'Invalid TP order Id'
            });

        }
        const {
            jobDetails,
            purchaseOrder,
            customerPayment,
        } = req.body;

        const order = await TPOrder.findOneAndUpdate(
            {
                id: id,
                safeDelete: false,
            },
            {
                $set: {
                    jobDetails,
                    purchaseOrder,
                    customerPayment,
                }
            },
            {
                new: true,
                runValidator: true,
            },
        )

        if (!order) {
            return res.status(404).json({
                status: false,
                message: "TP order not found"
            });
        }

        return res.status(200).json({
            status: true,
            message: "TP order updated successfully",
            data: order
        });
    } catch (error) {
        console.error(error);

        logger.error("failed to update order", {
            service: "TPOrder",
            error
        });

        return res.status(500).json({
            status: false,
            message: "Internal server error"
        });
    }
}
export const getAllTPOrder = async (req: Request, res: Response) => {
    try {
        // pagination(limit 20) and search(by accountManagerName, customerName, lab)
        const page = Math.max(Number(req.query.page) || 1, 1);
        const limit = 20;

        const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
        const skip = (page - 1) * limit;
        const filter: any = {
            safeDelete: false,
            isActive: true,
        };

        if (search) {
            const searchRegex = new RegExp(search, "i");
            // find account managers by fullName

            const managers = await userDetails.find({
                fullName: searchRegex,
                isActive: true,
                safeDelete: false,
            }).select("_id");

            const managerIds = managers.map((manager) => manager._id);

            filter.$or = [
                { "jobDetails.lab": searchRegex },
                { "jobDetails.customerName": searchRegex },
                { "jobDetails.accountManagerName": { $in: managerIds } },
            ]
        }

        const [orders, totalOrders] = await Promise.all([
            TPOrder.find(filter)
                // .populate("jobDetails.accountManagerName", "fullName email")
                // .populate("createdBy", "fullName email")
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit),

            TPOrder.countDocuments(filter),
        ]);

        return res.status(200).json({
            status: true,
            message: "TP orders fetched successfully",
            data: orders,
            pagination: {
                currentPage: page,
                limit: limit,
                totalRecords: totalOrders,
                totalPages: Math.ceil(totalOrders / limit)
            },
        });
    } catch (error) {
        console.error(error);
        logger.error("failed to get all orders", {
            service: "TPOrder",
            error,
        });
        return res.status(500).json({
            status: false,
            message: "internal server error"
        })
    }
}

export const getTPOrderById = async (req: Request, res: Response) => {
    try {
        const id = routeParam(req.params.id);
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                status: false,
                message: "Invalid TP order Id"
            });
        }

        const order = await TPOrder.findOne({
            id: id,
            safeDelete: false,
        });

        if (!order) {
            return res.status(404).json({
                status: false,
                message: "TP order not found"
            });
        }

        return res.status(200).json({
            status: true,
            message: "TP Order fetched successfully",
            data: order,
        });
    } catch (error) {
        console.error(error);

        logger.error("failed to get order by id", {
            service: "TPOrder",
            error,
        });

        return res.status(500).json({
            status: false,
            message: "Internal server error",
        });
    }
}

export const getTPOrderByUserId = async (req: Request, res: Response) => {
    try {
        const id = routeParam(req.params.id);
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({  
                status: false,
                message: "Invalid user id"
            })
        }

        const order = await TPOrder.find({
            createdBy: id,
            safeDelete: false,
            isActive: true
        })
        // .populate("jobDetails.accountManagerName", "fullName email")
        // .populate("createdBy", "fullName email").sort({createdAt: -1});
        
        if (order.length === 0) {
            return res.status(404).json({
                status: false,
                messaage: "TPOrder not found for this user"
            });
        }
        return res.status(200).json({
            status: false,
            message: "TP Orders fetched successfully",
            data: order
        })


    } catch (error) {
        console.error(error);
        logger.error("failed to get order by id", {
            service: "TPOrder",
            error,
        });

        return res.status(500).json({
            status: false,
            message: "Internal server error",
        });

    }
}