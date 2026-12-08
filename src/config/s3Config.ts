import { S3Client } from '@aws-sdk/client-s3';
import dotenv from 'dotenv';

dotenv.config();

// AWS S3 Configuration
export const s3Client = new S3Client({
    region: process.env.AWS_REGION || 'us-east-1',
    credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
    },
});

// S3 Bucket Configuration
export const s3Config = {
    bucketName: process.env.S3_BUCKET_NAME || 'your-bucket-name',
    region: process.env.AWS_REGION || 'us-east-1',
};

// File upload settings
export const uploadConfig = {
    maxFileSize: 5 * 1024 * 1024, // 5MB
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/jpg', 'image/gif'],
    signatureFolder: 'signatures/', // Folder in S3 where signatures will be stored
};

// Quotation document storage settings (bd-next bucket)
export const quotationConfig = {
    bucketName: process.env.QUOTATION_BUCKET_NAME || 'bd-next',
    region: process.env.AWS_REGION || 'us-east-1',
    folder: 'quotations', // Folder in S3 where quotation documents are stored
    maxFileSize: 5 * 1024 * 1024, // 5MB
    allowedMimeTypes: [
        'application/pdf',
        'image/jpeg',
        'image/jpg',
        'image/png',
        'image/webp',
    ],
};

// Additional SSF document storage settings (bd-next bucket)
// Restricted to PDF/JPG/PNG only, since these are the formats pdf-lib can
// append as trailing pages on the generated SSF PDF.
export const additionalDocConfig = {
    bucketName: process.env.QUOTATION_BUCKET_NAME || 'bd-next',
    region: process.env.AWS_REGION || 'us-east-1',
    folder: 'additional_doc', // Folder in S3 where additional SSF documents are stored
    maxFileSize: 5 * 1024 * 1024, // 5MB
    allowedMimeTypes: [
        'application/pdf',
        'image/jpeg',
        'image/jpg',
        'image/png',
    ],
};
