import { Request, Response } from "express";
import { routeParam } from "../../utils/routeParam";
import logger from "../../utils/logger";
import { CustomerDetails } from "../../models/customer.model";
import userDetailsModel from "../../models/userDetails.model";
import { createCustomerSchema, updateCustomerSchema } from "../../validators/customerValidator";
import mongoose from "mongoose";
import {
    mapAddressToBackend,
    mapContactToBackend,
    transformContactPersonsToBackend,
    normalizeGstNumber,
    formatValidationErrors
} from "../../utils/customerHelpers";

export const createCustomer = async (req: Request, res: Response) => {
    try {
        const frontendData = req.body;
        
        // Transform addresses from frontend format
        const addresses = (frontendData.addresses || []).map(mapAddressToBackend);
        
        // Transform contact details from frontend format
        const contactDetails = transformContactPersonsToBackend(frontendData);

        // Prepare data for validation
        const normalizedGst = normalizeGstNumber(frontendData.gstNumber || frontendData.gst_number);
        const validationData = {
            company_name: frontendData.companyName || frontendData.company_name,
            addresses: addresses,
            contact_details: contactDetails,
            gst_number: normalizedGst || null,
            managerId: frontendData.managerId,
            createdBy: frontendData.createdBy || frontendData.userId
        };

        // Validate input
        const validationResult = createCustomerSchema.safeParse(validationData);

        if (!validationResult.success) {
            const errors = formatValidationErrors(validationResult.error);

            logger.warn("Customer creation validation failed", {
                service: "Customer",
                errors: errors
            });

            return res.status(400).json({
                status: false,
                message: "Validation failed",
                errors: errors
            });
        }

        const validatedData = validationResult.data;

        // Validate manager and createdBy user exist (parallel queries for better performance)
        const [manager, createdByUser] = await Promise.all([
            userDetailsModel.findById(validatedData.managerId).lean(),
            userDetailsModel.findById(validatedData.createdBy).lean()
        ]);

        if (!manager) {
            return res.status(400).json({
                status: false,
                message: "Manager not found"
            });
        }

        if (!createdByUser) {
            return res.status(400).json({
                status: false,
                message: "User not found"
            });
        }

        // Check GST number uniqueness if provided (only for non-null, non-empty values)
        if (validatedData.gst_number && 
            typeof validatedData.gst_number === 'string' && 
            validatedData.gst_number.trim() !== "") {
            const trimmedGst = validatedData.gst_number.trim();
            const existingCustomer = await CustomerDetails.findOne({
                gst_number: trimmedGst,
                safeDelete: { $ne: true }
            });

            if (existingCustomer) {
                return res.status(400).json({
                    status: false,
                    message: "Customer with this GST number already exists"
                });
            }
        }

        // Create customer - use undefined for empty GST numbers (don't include field)
        // This works better with MongoDB sparse unique indexes
        const customerData: Record<string, unknown> = {
            company_name: validatedData.company_name,
            addresses: validatedData.addresses,
            contact_details: validatedData.contact_details,
            managerId: new mongoose.Types.ObjectId(validatedData.managerId),
            createdBy: new mongoose.Types.ObjectId(validatedData.createdBy),
            safeDelete: false
        };
        
        // Only include gst_number if it's not null/empty
        if (validatedData.gst_number && 
            typeof validatedData.gst_number === 'string' && 
            validatedData.gst_number.trim() !== "") {
            customerData.gst_number = validatedData.gst_number.trim();
        }

        const customer = new CustomerDetails(customerData);
        const savedCustomer = await customer.save();

        logger.info("Customer created successfully", {
            service: "Customer",
            customerId: savedCustomer._id,
            companyName: savedCustomer.company_name,
            managerId: savedCustomer.managerId,
            createdBy: savedCustomer.createdBy
        });

        return res.status(201).json({
            status: true,
            message: "Customer created successfully",
            data: {
                _id: savedCustomer._id,
                company_name: savedCustomer.company_name,
                gst_number: savedCustomer.gst_number,
                addresses: savedCustomer.addresses,
                contact_details: savedCustomer.contact_details,
                managerId: savedCustomer.managerId,
                createdAt: savedCustomer.createdAt
            }
        });
        
    } catch (error) {
        logger.error('Error creating customer', {
            service: 'Customer',
            error: error instanceof Error ? error.message : "Unknown error"
        })

        // Handle duplicate key error (GST number) - only for actual GST duplicates
        if (error instanceof Error && error.message.includes('duplicate key')) {
            // Check if it's specifically a GST number duplicate
            // Only show error if we were actually trying to set a non-null GST
            const isGstDuplicate = error.message.includes('gst_number');
            
            if (isGstDuplicate) {
                return res.status(400).json({
                    status: false,
                    message: "Customer with this GST number already exists"
                });
            }
            // If it's a duplicate key error but not for GST, log and return generic error
            logger.warn('Duplicate key error that is not GST-related', {
                service: 'Customer',
                error: error.message
            });
        }

        return res.status(500).json({
            status: false,
            message: "Internal server error."
        })
    }
}

export const getAllCustomer = async (req: Request, res: Response) => {
    try {
        const {
            page = 1,
            limit = 10,
            search,
            managerId,
            sortBy = "createdAt",
            sortOrder = "desc",
        } = req.query;

        // Normalize search parameter
        const searchQuery = typeof search === 'string' ? search.trim() : '';

        const pageNum = parseInt(page as string);
        const limitNum = parseInt(limit as string);
        const skip = (pageNum - 1) * limitNum;

        // Build query - filter by managerId and exclude deleted customers
        const query: Record<string, unknown> = { safeDelete: { $ne: true } };

        if (managerId) {
            if (!mongoose.Types.ObjectId.isValid(managerId as string)) {
                return res.status(400).json({
                    status: false,
                    message: "Invalid managerId format"
                });
            }
            query.managerId = new mongoose.Types.ObjectId(managerId as string);
        }

        // Add search functionality
        if (searchQuery) {
            query.$or = [
                { company_name: { $regex: searchQuery, $options: "i" } },
                { gst_number: { $regex: searchQuery, $options: "i" } },
            ];
        }

        // Build sort object
        const sort: Record<string, 1 | -1> = {};
        sort[sortBy as string] = sortOrder === "desc" ? -1 : 1;

        const customers = await CustomerDetails.find(query)
            .select("_id company_name gst_number addresses contact_details managerId createdBy createdAt updatedAt")
            .populate("createdBy", "userName fullName")
            .sort(sort)
            .skip(skip)
            .limit(limitNum)
            .lean();

        const total = await CustomerDetails.countDocuments(query);

        logger.info("Customers retrieved successfully", {
            service: "Customer",
            count: customers.length,
            total,
            page: pageNum,
            managerId: managerId || "all"
        });

        return res.status(200).json({
            status: true,
            message: "Customers retrieved successfully",
            data: customers,
            pagination: {
                currentPage: pageNum,
                totalPages: Math.ceil(total / limitNum),
                totalItems: total,
                itemsPerPage: limitNum,
            },
        });
    } catch (error) {
        logger.error('Error getting customers', {
            service: 'Customer',
            error: error instanceof Error ? error.message : "Unknown error"
        })

        return res.status(500).json({
            status: false,
            message: "Internal server error."
        })
    }
}

export const getCustomerById = async (req: Request, res: Response) => {
    try {
        const customerId = routeParam(req.params.customerId);

        if (!customerId) {
            return res.status(400).json({
                status: false,
                message: "Customer ID is required",
            });
        }

        if (!mongoose.Types.ObjectId.isValid(customerId)) {
            return res.status(400).json({
                status: false,
                message: "Invalid customer ID format",
            });
        }

        const customer = await CustomerDetails.findOne({
            _id: customerId,
            safeDelete: { $ne: true },
        }).lean();

        if (!customer) {
            return res.status(404).json({
                status: false,
                message: "Customer not found",
            });
        }

        logger.info("Customer retrieved successfully", {
            service: "Customer",
            customerId: customerId,
        });

        return res.status(200).json({
            status: true,
            message: "Customer retrieved successfully",
            data: customer,
        });
    } catch (error) {
        logger.error('Error getting customer by ID', {
            service: 'Customer',
            error: error instanceof Error ? error.message : "Unknown error"
        })

        return res.status(500).json({
            status: false,
            message: "Internal server error."
        })
    }
}

export const updateCustomer = async (req: Request, res: Response) => {
    let updateData: Record<string, unknown> = {};
    let gstNumberToCheck: string | null | undefined = undefined;
    const customerId = routeParam(req.params.customerId);
    
    try {

        if (!customerId) {
            return res.status(400).json({
                status: false,
                message: "Customer ID is required",
            });
        }

        if (!mongoose.Types.ObjectId.isValid(customerId)) {
            return res.status(400).json({
                status: false,
                message: "Invalid customer ID format",
            });
        }

        // Check if customer exists and is not deleted
        const existingCustomer = await CustomerDetails.findOne({
            _id: customerId,
            safeDelete: { $ne: true },
        });

        if (!existingCustomer) {
            return res.status(404).json({
                status: false,
                message: "Customer not found",
            });
        }

        const frontendData = req.body;
        updateData = {};

        if (frontendData.companyName || frontendData.company_name) {
            updateData.company_name = frontendData.companyName || frontendData.company_name;
        }

        if (frontendData.addresses) {
            updateData.addresses = frontendData.addresses.map(mapAddressToBackend);
        }

        // Handle new contactPersons array format
        if (frontendData.contactPersons || frontendData.contactPersonOne || frontendData.contactPersonTwo || frontendData.contactPersonThree) {
            const contactDetails = transformContactPersonsToBackend(frontendData);
            if (contactDetails.length > 0) {
                updateData.contact_details = contactDetails;
            }
        }

        // Handle GST number update - explicitly check if field is present in request
        if (frontendData.gstNumber !== undefined || frontendData.gst_number !== undefined) {
            const normalizedGst = normalizeGstNumber(frontendData.gstNumber || frontendData.gst_number);
            gstNumberToCheck = normalizedGst;
            
            // Use $unset to remove the field if null (to avoid sparse index issues with multiple nulls)
            // Otherwise set the normalized value
            if (normalizedGst === null) {
                // Don't include gst_number in updateData - we'll use $unset separately
                // This avoids MongoDB sparse index conflicts with multiple null values
            } else {
                updateData.gst_number = normalizedGst;
            }
        }

        // Validate update data
        const validationResult = updateCustomerSchema.safeParse(updateData);

        if (!validationResult.success) {
            const errors = formatValidationErrors(validationResult.error);

            logger.warn("Customer update validation failed", {
                service: "Customer",
                customerId,
                errors: errors
            });

            return res.status(400).json({
                status: false,
                message: "Validation failed",
                errors: errors
            });
        }

        // Check GST number uniqueness ONLY for non-null, non-empty values
        // Skip duplicate check if GST is null or empty (multiple customers can have null GST)
        if (gstNumberToCheck !== undefined && 
            gstNumberToCheck !== null && 
            typeof gstNumberToCheck === 'string' && 
            gstNumberToCheck.trim() !== "") {
            const trimmedGst = gstNumberToCheck.trim();
            const gstCustomer = await CustomerDetails.findOne({
                gst_number: trimmedGst,
                _id: { $ne: customerId },
                safeDelete: { $ne: true }
            }).lean();

            if (gstCustomer) {
                return res.status(400).json({
                    status: false,
                    message: "Customer with this GST number already exists"
                });
            }
        }

        // Prepare update operation - use $unset for null GST to avoid sparse index conflicts
        // When GST is null, use $unset to remove the field entirely (works better with sparse unique indexes)
        const updateOperation: Record<string, unknown> = { ...updateData };
        
        if (gstNumberToCheck === null && (frontendData.gstNumber !== undefined || frontendData.gst_number !== undefined)) {
            // Remove gst_number from regular update if it exists (shouldn't, but safety check)
            delete updateOperation.gst_number;
            // Use $unset to remove the field entirely when setting to null
            // This avoids MongoDB sparse index conflicts with multiple null values
            updateOperation.$unset = { gst_number: "" };
        }

        // Update customer
        const updatedCustomer = await CustomerDetails.findByIdAndUpdate(
            customerId,
            updateOperation,
            { new: true, runValidators: true }
        ).lean();

        logger.info("Customer updated successfully", {
            service: "Customer",
            customerId: customerId,
        });

        return res.status(200).json({
            status: true,
            message: "Customer updated successfully",
            data: updatedCustomer,
        });
    } catch (error) {
        logger.error('Error updating customer', {
            service: 'Customer',
            error: error instanceof Error ? error.message : "Unknown error"
        })

        // Handle duplicate key error (GST number) - only for actual GST duplicates
        if (error instanceof Error && error.message.includes('duplicate key')) {
            // Check if it's specifically a GST number duplicate
            // Only show error if we were actually trying to set a non-null GST
            const isGstDuplicate = error.message.includes('gst_number') && 
                                   gstNumberToCheck !== null && 
                                   gstNumberToCheck !== undefined;
            
            if (isGstDuplicate) {
                return res.status(400).json({
                    status: false,
                    message: "Customer with this GST number already exists"
                });
            }
            // If it's a duplicate key error but not for GST (or GST is null), log and return generic error
            logger.warn('Duplicate key error that is not GST-related', {
                service: 'Customer',
                customerId,
                error: error.message,
                gstNumberToCheck: gstNumberToCheck ? '[REDACTED]' : gstNumberToCheck
            });
        }

        return res.status(500).json({
            status: false,
            message: "Internal server error."
        })
    }
}

export const getCustomerByUserId = async (req: Request, res: Response) => {
    try {
        const userId = routeParam(req.params.userId);

        if (!userId) {
            return res.status(400).json({
                status: false,
                message: "User ID is required",
            });
        }

        if (!mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({
                status: false,
                message: "Invalid user ID format",
            });
        }

        // Validate user exists
        const user = await userDetailsModel.findById(userId);
        if (!user) {
            return res.status(404).json({
                status: false,
                message: "User not found",
            });
        }

        // Get customers created by this user (BD user)
        const customers = await CustomerDetails.find({
            createdBy: new mongoose.Types.ObjectId(userId),
            safeDelete: { $ne: true },
        })
            .select("_id company_name gst_number addresses contact_details managerId createdAt updatedAt")
            .sort({ createdAt: -1 })
            .lean();

        logger.info("Customers retrieved by user ID successfully", {
            service: "Customer",
            userId: userId,
            count: customers.length
        });

        return res.status(200).json({
            status: true,
            message: "Customers retrieved successfully",
            data: customers,
        });
    } catch (error) {
        logger.error('Error getting customers by user ID', {
            service: 'Customer',
            error: error instanceof Error ? error.message : "Unknown error"
        })

        return res.status(500).json({
            status: false,
            message: "Internal server error."
        })
    }
}

export const deleteCustomer = async (req: Request, res: Response) => {
    try {
        const customerId = routeParam(req.params.customerId);

        if (!customerId) {
            return res.status(400).json({
                status: false,
                message: "Customer ID is required",
            });
        }

        if (!mongoose.Types.ObjectId.isValid(customerId)) {
            return res.status(400).json({
                status: false,
                message: "Invalid customer ID format",
            });
        }

        // Check if customer exists
        const customer = await CustomerDetails.findById(customerId);

        if (!customer) {
            return res.status(404).json({
                status: false,
                message: "Customer not found",
            });
        }

        // Check if customer is already deleted
        if (customer.safeDelete === true) {
            return res.status(400).json({
                status: false,
                message: "Customer is already deleted",
            });
        }

        // Soft delete - set safeDelete to true
        const deletedCustomer = await CustomerDetails.findByIdAndUpdate(
            customerId,
            {
                safeDelete: true,
                updatedAt: new Date()
            },
            { new: true }
        );

        logger.info("Customer deleted successfully", {
            service: "Customer",
            customerId: customerId,
        });

        return res.status(200).json({
            status: true,
            message: "Customer deleted successfully",
            data: {
                _id: deletedCustomer?._id,
                safeDelete: deletedCustomer?.safeDelete,
            },
        });
    } catch (error) {
        logger.error('Error deleting customer', {
            service: 'Customer',
            error: error instanceof Error ? error.message : "Unknown error"
        })

        return res.status(500).json({
            status: false,
            message: "Internal server error."
        })
    }
}