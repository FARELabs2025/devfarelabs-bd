import { PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { s3Client, quotationConfig } from '../config/s3Config';
import fs from 'fs/promises';
import path from 'path';

export interface QuotationUploadResult {
    url: string;
    key: string;
    bucket: string;
    fileName: string;
    fileSize: number;
    contentType: string;
    uploadedAt: Date;
}

/**
 * Sanitizes a value for use in an S3 object key.
 * Mirrors the devlims convention: keep alphanumerics, underscore and dash.
 */
const sanitizeForKey = (value: string): string =>
    value.trim().replace(/[^a-zA-Z0-9_-]/g, '_');

const localPublicBase = (): string => {
    const configured = process.env.PUBLIC_FILE_BASE_URL?.trim();
    if (configured) return configured.replace(/\/$/, '');
    return 'http://localhost:3004';
};

const saveLocalFile = async (
    folder: string,
    storedName: string,
    buffer: Buffer
): Promise<{ url: string; key: string }> => {
    const dir = path.join(process.cwd(), 'uploads', folder);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, storedName), buffer);
    return {
        url: `${localPublicBase()}/uploads/${folder}/${storedName}`,
        key: `local/${folder}/${storedName}`,
    };
};

/**
 * Uploads a quotation document to the bd-next S3 bucket.
 * The object is stored at quotations/{quotationNumber}{ext}, so re-uploading
 * with the same quotation number overwrites the previous file.
 */
export const uploadQuotationToS3 = async (
    file: Express.Multer.File,
    quotationNumber: string
): Promise<QuotationUploadResult> => {
    if (!quotationConfig.allowedMimeTypes.includes(file.mimetype)) {
        throw new Error(
            `Invalid file type. Allowed types: ${quotationConfig.allowedMimeTypes.join(', ')}`
        );
    }

    if (file.size > quotationConfig.maxFileSize) {
        throw new Error(
            `File too large. Maximum size: ${quotationConfig.maxFileSize / (1024 * 1024)}MB`
        );
    }

    const sanitizedNumber = sanitizeForKey(quotationNumber);
    if (!sanitizedNumber) {
        throw new Error('Quotation number is required to store the document');
    }

    const extension = path.extname(file.originalname).toLowerCase();
    const fileName = `${sanitizedNumber}${extension}`;
    const key = `${quotationConfig.folder}/${fileName}`;

    const uploadParams = {
        Bucket: quotationConfig.bucketName,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype,
        Metadata: {
            originalName: file.originalname,
            quotationNumber: quotationNumber,
            uploadedAt: new Date().toISOString(),
        },
    };

    try {
        await s3Client.send(new PutObjectCommand(uploadParams));

        const url = `https://${quotationConfig.bucketName}.s3.${quotationConfig.region}.amazonaws.com/${key}`;

        return {
            url,
            key,
            bucket: quotationConfig.bucketName,
            fileName: file.originalname,
            fileSize: file.size,
            contentType: file.mimetype,
            uploadedAt: new Date(),
        };
    } catch (error) {
        console.warn('S3 quotation upload failed, saving the file locally:', error);
        const local = await saveLocalFile(quotationConfig.folder, fileName, file.buffer);
        return {
            url: local.url,
            key: local.key,
            bucket: 'local',
            fileName: file.originalname,
            fileSize: file.size,
            contentType: file.mimetype,
            uploadedAt: new Date(),
        };
    }
};

/**
 * Deletes a quotation document from S3 by its object key.
 */
export const deleteQuotationFromS3 = async (key: string): Promise<boolean> => {
    if (!key) return false;
    try {
        await s3Client.send(
            new DeleteObjectCommand({
                Bucket: quotationConfig.bucketName,
                Key: key,
            })
        );
        return true;
    } catch (error) {
        console.error('Error deleting quotation document from S3:', error);
        return false;
    }
};
