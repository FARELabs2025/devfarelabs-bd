import { ObjectId } from "mongodb";
import Entry from "../models/entry.model";
import Executive from "../models/executive.model";

export type EntryExecutiveFields = {
    entryId?: string;
    executiveId?: string;
    samplingExecutiveName?: string;
    samplingExecutiveMobile?: string;
};

export async function resolveEntryAndExecutive(
    method: string | undefined,
    fields: EntryExecutiveFields,
    required: boolean
): Promise<{
    entryId?: ObjectId;
    executiveId?: ObjectId;
    samplingExecutiveName?: string;
    samplingExecutiveMobile?: string;
}> {
    const receivingMethod = String(method || "");

    if (receivingMethod === "courier" || receivingMethod === "inHand") {
        if (!fields.entryId) {
            if (required) {
                throw new Error("Entry number is required when sample receiving method is courier or in hand");
            }
            return {
                entryId: undefined,
                executiveId: undefined,
                samplingExecutiveName: undefined,
                samplingExecutiveMobile: undefined,
            };
        }

        if (!ObjectId.isValid(fields.entryId)) {
            throw new Error("Invalid entry id");
        }

        const entry = await Entry.findOne({
            _id: fields.entryId,
            safeDelete: { $ne: true },
        }).select("_id");

        if (!entry) {
            throw new Error("Entry not found");
        }

        return {
            entryId: new ObjectId(fields.entryId),
            executiveId: undefined,
            samplingExecutiveName: undefined,
            samplingExecutiveMobile: undefined,
        };
    }

    if (receivingMethod === "pickup" || receivingMethod === "sampling") {
        if (!fields.executiveId) {
            if (required) {
                throw new Error("Sampling executive is required when sample receiving method is pickup or sampling");
            }
            return {
                entryId: undefined,
                executiveId: undefined,
                samplingExecutiveName: fields.samplingExecutiveName,
                samplingExecutiveMobile: fields.samplingExecutiveMobile,
            };
        }

        if (!ObjectId.isValid(fields.executiveId)) {
            throw new Error("Invalid executive id");
        }

        const executive = await Executive.findOne({
            _id: fields.executiveId,
            safeDelete: { $ne: true },
        }).select("_id fullName mobile_no");

        if (!executive) {
            throw new Error("Executive not found");
        }

        return {
            entryId: undefined,
            executiveId: new ObjectId(fields.executiveId),
            samplingExecutiveName: executive.fullName || fields.samplingExecutiveName,
            samplingExecutiveMobile: fields.samplingExecutiveMobile || executive.mobile_no,
        };
    }

    return {
        entryId: undefined,
        executiveId: undefined,
        samplingExecutiveName: undefined,
        samplingExecutiveMobile: undefined,
    };
}
