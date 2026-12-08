import { z } from 'zod';
import mongoose from 'mongoose';

const objectIdSchema = z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), {
  message: "Invalid ObjectId",
});

// Address schema for customer addresses
export const customerAddressSchema = z.object({
  fullAddress: z.string().min(1, "Full address is required"),
  state: z.string().min(1, "State is required"),
  district: z.string().min(1, "District is required"),
  pincode: z.string().regex(/^\d{6}$/, "Pincode must be 6 digits"),
  country: z.string().min(1, "Country is required"),
});

// Contact details schema for customer contacts
export const customerContactSchema = z.object({
  name: z.string().min(1, "Name is required"),
  email: z.string().email("Invalid email format").optional().or(z.literal("")),
  mobile: z.string().min(10, "Mobile number must be at least 10 digits"),
  designation: z.string().optional(),
});

// Schema for creating/updating customer
export const createCustomerSchema = z.object({
  company_name: z.string().min(1, "Company name is required").trim(),
  addresses: z.array(customerAddressSchema).min(1, "At least one address is required"),
  contact_details: z.array(customerContactSchema).min(1, "At least one contact detail is required"),
  gst_number: z.string().trim().nullable().optional(),
  managerId: objectIdSchema,
  createdBy: objectIdSchema,
});

// Schema for updating customer (all fields optional except customerId)
export const updateCustomerSchema = z.object({
  company_name: z.string().min(1, "Company name is required").trim().optional(),
  addresses: z.array(customerAddressSchema).min(1, "At least one address is required").optional(),
  contact_details: z.array(customerContactSchema).min(1, "At least one contact detail is required").optional(),
  gst_number: z.string().trim().nullable().optional(),
});

export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;

