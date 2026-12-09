import { PutObjectCommand, DeleteObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { s3Client, additionalDocConfig } from '../config/s3Config';
import fs from 'fs/promises';
import path from 'path';

export interface AdditionalDocUploadResult {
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
 * Uploads an additional SSF document to the bd-next S3 bucket.
 * Object key includes a timestamp since these documents have no unique
 * business identifier (unlike quotations, which are keyed by number).
 */
export const uploadAdditionalDocToS3 = async (
    file: Express.Multer.File
): Promise<AdditionalDocUploadResult> => {
    if (!additionalDocConfig.allowedMimeTypes.includes(file.mimetype)) {
        throw new Error(
            `Invalid file type. Allowed types: ${additionalDocConfig.allowedMimeTypes.join(', ')}`
        );
    }

    if (file.size > additionalDocConfig.maxFileSize) {
        throw new Error(
            `File too large. Maximum size: ${additionalDocConfig.maxFileSize / (1024 * 1024)}MB`
        );
    }

    const extension = path.extname(file.originalname).toLowerCase();
    const baseName = sanitizeForKey(path.basename(file.originalname, extension)) || 'document';
    const fileName = `${Date.now()}_${baseName}${extension}`;
    const key = `${additionalDocConfig.folder}/${fileName}`;

    const uploadParams = {
        Bucket: additionalDocConfig.bucketName,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype,
        Metadata: {
            originalName: file.originalname,
            uploadedAt: new Date().toISOString(),
        },
    };

    try {
        await s3Client.send(new PutObjectCommand(uploadParams));

        const url = `https://${additionalDocConfig.bucketName}.s3.${additionalDocConfig.region}.amazonaws.com/${key}`;

        return {
            url,
            key,
            bucket: additionalDocConfig.bucketName,
            fileName: file.originalname,
            fileSize: file.size,
            contentType: file.mimetype,
            uploadedAt: new Date(),
        };
    } catch (error) {
        console.warn('S3 additional document upload failed, saving the file locally:', error);
        const local = await saveLocalFile(additionalDocConfig.folder, fileName, file.buffer);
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
 * Deletes an additional document from S3 by its object key.
 */
export const deleteAdditionalDocFromS3 = async (key: string): Promise<boolean> => {
    if (!key) return false;
    try {
        await s3Client.send(
            new DeleteObjectCommand({
                Bucket: additionalDocConfig.bucketName,
                Key: key,
            })
        );
        return true;
    } catch (error) {
        console.error('Error deleting additional document from S3:', error);
        return false;
    }
};

/**
 * Fetches the raw bytes of an additional document from S3.
 * Used server-side (e.g. to append the document into the SSF PDF), so it
 * does not depend on the object being publicly readable.
 */
export const getAdditionalDocBuffer = async (key: string): Promise<Buffer> => {
    if (key.startsWith('local/')) {
        const relative = key.slice('local/'.length);
        return fs.readFile(path.join(process.cwd(), 'uploads', relative));
    }

    const response = await s3Client.send(
        new GetObjectCommand({
            Bucket: additionalDocConfig.bucketName,
            Key: key,
        })
    );

    const body = response.Body;
    if (!body) {
        throw new Error(`Empty response body for key: ${key}`);
    }

    const chunks: Buffer[] = [];
    // @ts-expect-error - Body is a Node.js Readable stream at runtime
    for await (const chunk of body) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
};
