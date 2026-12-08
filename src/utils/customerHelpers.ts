/**
 * Customer helper utilities for data transformation and validation
 */

/**
 * Map frontend address format (city) to backend format (district)
 */
export const mapAddressToBackend = (address: {
  address?: string;
  fullAddress?: string;
  city?: string;
  district?: string;
  state: string;
  pincode: string;
  country?: string;
}) => {
  return {
    fullAddress: address.address || address.fullAddress || "",
    state: address.state,
    district: address.city || address.district || "",
    pincode: address.pincode,
    country: address.country || "India"
  };
};

/**
 * Map frontend contact format to backend format
 */
export const mapContactToBackend = (contact: {
  name: string;
  email?: string;
  mobile: string;
  designation?: string;
}) => {
  return {
    name: contact.name,
    email: contact.email || "",
    mobile: contact.mobile,
    designation: contact.designation || ""
  };
};

/**
 * Transform frontend contact persons to backend contact details array
 */
export const transformContactPersonsToBackend = (frontendData: {
  contactPersons?: Array<{ name?: string; email?: string; mobile?: string; designation?: string }>;
  contactPersonOne?: { name?: string; email?: string; mobile?: string; designation?: string };
  contactPersonTwo?: { name?: string; email?: string; mobile?: string; designation?: string };
  contactPersonThree?: { name?: string; email?: string; mobile?: string; designation?: string };
}) => {
  const contactDetails = [];
  
  // If new array format is provided, use it
  if (frontendData.contactPersons && Array.isArray(frontendData.contactPersons)) {
    for (const contact of frontendData.contactPersons) {
      if (contact && contact.name && contact.mobile) {
        contactDetails.push(mapContactToBackend({ 
          name: contact.name, 
          mobile: contact.mobile, 
          email: contact.email, 
          designation: contact.designation 
        }));
      }
    }
    return contactDetails;
  }
  
  // Fall back to old format for backward compatibility
  if (frontendData.contactPersonOne && frontendData.contactPersonOne.name && frontendData.contactPersonOne.mobile) {
    contactDetails.push(mapContactToBackend({
      name: frontendData.contactPersonOne.name,
      mobile: frontendData.contactPersonOne.mobile,
      email: frontendData.contactPersonOne.email,
      designation: frontendData.contactPersonOne.designation
    }));
  }
  if (frontendData.contactPersonTwo && frontendData.contactPersonTwo.name && frontendData.contactPersonTwo.mobile) {
    contactDetails.push(mapContactToBackend({
      name: frontendData.contactPersonTwo.name,
      mobile: frontendData.contactPersonTwo.mobile,
      email: frontendData.contactPersonTwo.email,
      designation: frontendData.contactPersonTwo.designation
    }));
  }
  if (frontendData.contactPersonThree && frontendData.contactPersonThree.name && frontendData.contactPersonThree.mobile) {
    contactDetails.push(mapContactToBackend({
      name: frontendData.contactPersonThree.name,
      mobile: frontendData.contactPersonThree.mobile,
      email: frontendData.contactPersonThree.email,
      designation: frontendData.contactPersonThree.designation
    }));
  }
  
  return contactDetails;
};

/**
 * Normalize GST number (trim and handle empty strings)
 */
export const normalizeGstNumber = (gstNumber?: string): string | null => {
  if (!gstNumber) return null;
  const trimmed = gstNumber.trim();
  return trimmed === "" ? null : trimmed;
};

/**
 * Format validation errors for API response
 */
export const formatValidationErrors = (error: { issues: Array<{ path: (string | number | symbol)[]; message: string }> }) => {
  return error.issues.map(err => ({
    field: err.path.filter((p): p is string | number => typeof p === 'string' || typeof p === 'number').join('.'),
    message: err.message
  }));
};

