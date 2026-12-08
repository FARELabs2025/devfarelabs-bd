import { Request, Response } from "express";
import { routeParam } from "../../utils/routeParam";
import logger from "../../utils/logger";
import { CustomerDetails } from "../../models/customer.model";
import mongoose from "mongoose";
import {
    mapAddressToBackend,
    mapContactToBackend,
} from "../../utils/customerHelpers";

interface BatchUpdatePayload {
    addresses?: {
        added?: Array<{
            fullAddress: string;
            district: string;
            state: string;
            pincode: string;
            country: string;
            isPrimary?: boolean;
        }>;
        modified?: Array<{
            id: string;
            fullAddress: string;
            district: string;
            state: string;
            pincode: string;
            country: string;
            isPrimary?: boolean;
        }>;
        deleted?: string[];
    };
    contacts?: {
        added?: Array<{
            name: string;
            email: string;
            mobile: string;
            designation?: string;
            isPrimary?: boolean;
        }>;
        modified?: Array<{
            id: string;
            name: string;
            email: string;
            mobile: string;
            designation?: string;
            isPrimary?: boolean;
        }>;
        deleted?: string[];
    };
}

export const batchUpdateCustomer = async (req: Request, res: Response) => {
    try {
        const customerId = routeParam(req.params.customerId);
        const payload: BatchUpdatePayload = req.body;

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
        const customer = await CustomerDetails.findOne({
            _id: customerId,
            safeDelete: { $ne: true },
        });

        if (!customer) {
            return res.status(404).json({
                status: false,
                message: "Customer not found",
            });
        }

        // Process address changes
        if (payload.addresses) {
            let addresses = [...customer.addresses];

            // Add new addresses
            if (payload.addresses.added && payload.addresses.added.length > 0) {
                const newAddresses = payload.addresses.added.map(addr => ({
                    fullAddress: addr.fullAddress,
                    district: addr.district,
                    state: addr.state,
                    pincode: addr.pincode,
                    country: addr.country,
                }));
                addresses.push(...newAddresses);
            }

            // Modify existing addresses
            if (payload.addresses.modified && payload.addresses.modified.length > 0) {
                payload.addresses.modified.forEach(modAddr => {
                    // Extract index from id (format: "addr-0", "addr-1", etc.)
                    const match = modAddr.id.match(/addr-(\d+)/);
                    if (match) {
                        const index = parseInt(match[1]);
                        if (index >= 0 && index < addresses.length) {
                            addresses[index] = {
                                fullAddress: modAddr.fullAddress,
                                district: modAddr.district,
                                state: modAddr.state,
                                pincode: modAddr.pincode,
                                country: modAddr.country,
                            };
                        }
                    }
                });
            }

            // Delete addresses
            if (payload.addresses.deleted && payload.addresses.deleted.length > 0) {
                const indicesToDelete = payload.addresses.deleted
                    .map(id => {
                        const match = id.match(/addr-(\d+)/);
                        return match ? parseInt(match[1]) : -1;
                    })
                    .filter(index => index >= 0)
                    .sort((a, b) => b - a); // Sort in descending order to avoid index shifting

                indicesToDelete.forEach(index => {
                    if (index < addresses.length) {
                        addresses.splice(index, 1);
                    }
                });
            }

            customer.addresses = addresses;
        }

        // Process contact changes
        if (payload.contacts) {
            let contacts = [...customer.contact_details];

            // Add new contacts
            if (payload.contacts.added && payload.contacts.added.length > 0) {
                const newContacts = payload.contacts.added.map(contact => ({
                    name: contact.name,
                    email: contact.email,
                    mobile: contact.mobile,
                    designation: contact.designation || "",
                }));
                contacts.push(...newContacts);
            }

            // Modify existing contacts
            if (payload.contacts.modified && payload.contacts.modified.length > 0) {
                payload.contacts.modified.forEach(modContact => {
                    // Extract index from id (format: "contact-0", "contact-1", etc.)
                    const match = modContact.id.match(/contact-(\d+)/);
                    if (match) {
                        const index = parseInt(match[1]);
                        if (index >= 0 && index < contacts.length) {
                            contacts[index] = {
                                name: modContact.name,
                                email: modContact.email,
                                mobile: modContact.mobile,
                                designation: modContact.designation || "",
                            };
                        }
                    }
                });
            }

            // Delete contacts
            if (payload.contacts.deleted && payload.contacts.deleted.length > 0) {
                const indicesToDelete = payload.contacts.deleted
                    .map(id => {
                        const match = id.match(/contact-(\d+)/);
                        return match ? parseInt(match[1]) : -1;
                    })
                    .filter(index => index >= 0)
                    .sort((a, b) => b - a); // Sort in descending order

                indicesToDelete.forEach(index => {
                    if (index < contacts.length) {
                        contacts.splice(index, 1);
                    }
                });
            }

            customer.contact_details = contacts;
        }

        // Validate that at least one address and one contact remain
        if (customer.addresses.length === 0) {
            return res.status(400).json({
                status: false,
                message: "Customer must have at least one address",
            });
        }

        if (customer.contact_details.length === 0) {
            return res.status(400).json({
                status: false,
                message: "Customer must have at least one contact",
            });
        }

        // Save the updated customer
        await customer.save();

        logger.info("Customer batch updated successfully", {
            service: "Customer",
            customerId: customerId,
            addressChanges: payload.addresses ? {
                added: payload.addresses.added?.length || 0,
                modified: payload.addresses.modified?.length || 0,
                deleted: payload.addresses.deleted?.length || 0,
            } : null,
            contactChanges: payload.contacts ? {
                added: payload.contacts.added?.length || 0,
                modified: payload.contacts.modified?.length || 0,
                deleted: payload.contacts.deleted?.length || 0,
            } : null,
        });

        return res.status(200).json({
            status: true,
            message: "Customer updated successfully",
            data: customer,
        });
    } catch (error) {
        logger.error('Error in batch update customer', {
            service: 'Customer',
            error: error instanceof Error ? error.message : "Unknown error"
        });

        return res.status(500).json({
            status: false,
            message: "Internal server error."
        });
    }
};

