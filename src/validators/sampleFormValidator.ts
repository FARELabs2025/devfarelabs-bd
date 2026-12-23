import { z } from 'zod';
import mongoose from 'mongoose';

const objectIdSchema = z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), {
  message: "Invalid ObjectId",
});

// Address schema for inline address details
export const addressSchema = z.object({
  fullAddress: z.string().min(1, "Full address is required"),
  state: z.string().min(1, "State is required"),
  district: z.string().min(1, "District is required"),
  pincode: z.string().min(1, "Pincode is required"),
  country: z.string().min(1, "Country is required"),
  addressType: z.enum(["sampling", "reporting", "invoice", "courier"]).optional(),
});

// Contact details schema for inline contact information
export const contactDetailsSchema = z.object({
  name: z.string().min(1, "Name is required"),
  email: z.string().email("Invalid email format"),
  mobile: z.string().min(10, "Mobile number must be at least 10 digits"),
  designation: z.string().optional(),
});

// Optional contact details schema used for secondary/tertiary contacts
// - All fields optional
// - If email is provided, allow valid email formats or common placeholders like 'N/A'
export const contactDetailsSchemaOptional = z.object({
  name: z.string().min(1, "Name is required").optional(),
  email: z
    .union([
      z.string().email("Invalid email format"),
      z.literal("N/A"),
      z.literal("n/a"),
      z.literal("NA"),
      z.literal("na"),
    ])
    .optional(),
  mobile: z.string().min(10, "Mobile number must be at least 10 digits").optional(),
  designation: z.string().optional(),
});

export const annextureSchema = z.object({
  exporterName: z.string().optional(),
  exprtAddress: z.string().optional(),
  processorCode: z.string().optional(),
  importerName: z.string().optional(),
  importerAddress: z.string().optional(),
  eicApprovalNo: z.string().optional(),
  invoiceNumberExport: z.string().optional(),
  purchaseOrderNo: z.string().optional(),
  nameOfProduct: z.string().optional(),
  dateOfSampling: z.string().optional(),
  dateOfSamplingReceipt: z.string().optional(),
  conditionOfSample: z.string().optional(),
  typeOfProduct: z.string().optional(),
  typeOfPacking: z.string().optional(),
  netWeightConsignment: z.string().optional(),
  batchNoConsignment: z.string().optional(),
  codeCoveredConsignment: z.string().optional(),
  gradeConsignment: z.string().optional(),
  aquacultureRegNo: z.string().optional(),
  casesSelectedForSampling: z.string().optional(),
  sampledCasesSealNo: z.string().optional(),
  sampledBy: z.string().optional(),
  exportCountry: z.string().optional(),
});

const parameterSchema = z.object({
  name: z.string(),
  method: z.string().optional(),
  isOutOfScope: z.boolean().optional(),
});

const customFieldSchema = z.object({
  key: z.string().min(1, "Key is required"),
  value: z.string().min(1, "Value is required"),
});

const sampleItemSchema = z.object({
  sampleName: z.string(),
  noOfSamples: z.string(),
  transportationCondition: z.string().optional(),
  documentTitle: z.string().optional(),
  documentFileName: z.string().optional(),
  parameters: z.array(parameterSchema).min(1, "At least one parameter is required"),
  customFields: z.array(customFieldSchema).optional(),
  isOutOfScope: z.boolean().optional(),
  batchNo: z.string().optional(),
  mfgDate: z.string().optional(),
  expDate: z.string().optional(),
  invoiceNo: z.string().optional(),
});

const quotationSchema = z.object({
  number: z.string().min(1, "Quotation number is required"),
  date: z.string().or(z.date()).refine((val) => {
    if (typeof val === 'string') {
      const date = new Date(val);
      return !isNaN(date.getTime());
    }
    return true;
  }, "Invalid quotation date format"),
  url: z.string().optional().or(z.literal("")),
  key: z.string().optional().or(z.literal("")),
  fileName: z.string().optional().or(z.literal("")),
});

const additionalDocumentSchema = z.object({
  title: z.string().optional().or(z.literal("")),
  fileName: z.string().min(1, "Document file name is required"),
  url: z.string().min(1, "Document URL is required"),
  key: z.string().min(1, "Document key is required"),
  contentType: z.string().optional(),
});

export const sampleFormSchema = z.object({
  userId: objectIdSchema,
  managerId: objectIdSchema,
  // Optional FK to customer_details - populated when the SSF was created
  // against a known customer record, so edit/clone can select the exact
  // customer instead of matching on companyName.
  customerId: objectIdSchema.optional(),
  companyName: z.string().min(1, "Company name is required"),
  bookingDate: z.string().or(z.date()).refine((val) => {
    if (typeof val === 'string') {
      const date = new Date(val);
      return !isNaN(date.getTime());
    }
    return true;
  }, "Invalid booking date format"),
  samplingDate: z.string().or(z.date()).refine((val) => {
    if (typeof val === 'string') {
      const date = new Date(val);
      return !isNaN(date.getTime());
    }
    return true;
  }, "Invalid sampling date format"),
  quotation: quotationSchema,
  samplingAddress: addressSchema,
  reportingAddress: addressSchema.optional(),
  invoiceAddress: addressSchema.optional(),
  courierAddress: addressSchema.optional(),
  consultant: z.string().optional(),
  gstNumber: z.string().optional(),
  sourceOfLead: z.enum(["justdial", "google_ads", "others"]).optional(),
  purposeOfTesting: z.string().min(1, "Purpose of testing is required"),
  purposeOfTestingOther: z.string().optional(),
  export: z.string().optional(),
  exportSubtype: z.string().optional(),
  fssaiSubtype: z.string().optional(),
  exportCountry: z.string().optional(),
  annexture: annextureSchema.optional(),
  eic: z.boolean().default(false),
  batchNo: z.string().optional(),
  mfgDate: z.string().optional(),
  expDate: z.string().optional(),
  invoiceNo: z.string().optional(),
  contactPersonOne: contactDetailsSchema.optional(),
  contactPersonTwo: contactDetailsSchemaOptional.optional(),
  contactPersonThree: contactDetailsSchemaOptional.optional(),
  sampleReceivingMethod: z.enum(["courier", "pickup", "sampling", "inHand"]),
  awbNumber: z.string().optional(),
  entryId: objectIdSchema.optional(),
  executiveId: objectIdSchema.optional(),
  samplingExecutiveName: z.string().optional(),
  samplingExecutiveMobile: z.string().optional(),
  sampleCollectionMethod: z.string().optional(),
  typeOfSample: z.enum(["regular", "firstTime", "annual", "repeated", "household", "compliance", "disputed", "project", "rd", "pt", "ilc", "inference"]).optional(),
  conformity: z.boolean().default(false),
  otherInstructions: z.string().optional(),
  documents: z.string().optional(),
  additionalDocuments: z.array(additionalDocumentSchema).optional(),
  samples: z.array(sampleItemSchema).min(1, "At least one sample is required"),
  status: z.enum(['draft', 'generated', 'ssf_generated']).default('draft'),
  safeDelete: z.boolean().default(false),
  bookingLocation: z.enum(["L-17", "D-28"]).default("L-17"),
}).refine((data) => {
  // Validate AWB number is required when sample receiving method is courier
  if (data.sampleReceivingMethod === 'courier' && !data.awbNumber) {
    return false;
  }
  return true;
}, {
  message: "AWB Number is required when sample receiving method is courier",
  path: ["awbNumber"],
}).refine((data) => {
  if ((data.sampleReceivingMethod === "courier" || data.sampleReceivingMethod === "inHand") && !data.entryId) {
    return false;
  }
  return true;
}, {
  message: "Entry number is required when sample receiving method is courier or in hand",
  path: ["entryId"],
}).refine((data) => {
  if ((data.sampleReceivingMethod === "pickup" || data.sampleReceivingMethod === "sampling") && !data.executiveId) {
    return false;
  }
  return true;
}, {
  message: "Sampling executive is required when sample receiving method is pickup or sampling",
  path: ["executiveId"],
});

export type SampleFormInput = z.infer<typeof sampleFormSchema>;



