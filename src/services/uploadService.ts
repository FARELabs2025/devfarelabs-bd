import { PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { s3Client, s3Config, uploadConfig } from '../config/s3Config';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';

export interface UploadResult {
    success: boolean;
    url?: string;
    key?: string;
    error?: string;
}

/**
 * Uploads a file to AWS S3
 * @param file - The file object from multer
 * @param folder - The folder in S3 where file should be stored
 * @returns Promise<UploadResult>
 */
export const uploadFileToS3 = async (
    file: Express.Multer.File,
    folder: string = 'uploads'
): Promise<UploadResult> => {
    try {
        if (!uploadConfig.allowedMimeTypes.includes(file.mimetype)) {
            return { success: false, error: `Invalid file type` };
        }

        if (file.size > uploadConfig.maxFileSize) {
            return { success: false, error: `File too large` };
        }

        const fileExtension = path.extname(file.originalname);
        const uniqueFileName = `${uuidv4()}${fileExtension}`;
        const s3Key = `${folder}/${uniqueFileName}`; 

        const uploadParams = {
            Bucket: s3Config.bucketName,
            Key: s3Key,
            Body: file.buffer,
            ContentType: file.mimetype
        };

        const command = new PutObjectCommand(uploadParams);
        await s3Client.send(command);

        const fileUrl = `https://${s3Config.bucketName}.s3.${s3Config.region}.amazonaws.com/${s3Key}`;

        return { success: true, url: fileUrl, key: s3Key };

    } catch (error) {
        console.error('Error uploading file to S3:', error);
        return { success: false, error: 'Failed to upload file to S3' };
    }
};


/**
 * Generates a signed URL for private file access (if needed)
 * @param key - The S3 object key
 * @param expiresIn - URL expiration time in seconds (default: 1 hour)
 * @returns Promise<string>
 */
export const getSignedFileUrl = async (
    key: string,
    expiresIn: number = 3600
): Promise<string> => {
    try {
        const command = new GetObjectCommand({
            Bucket: s3Config.bucketName,
            Key: key,
        });

        const signedUrl = await getSignedUrl(s3Client, command, { expiresIn });
        return signedUrl;
    } catch (error) {
        console.error('Error generating signed URL:', error);
        throw new Error('Failed to generate signed URL');
    }
};

/**
 * Deletes a file from S3 (if needed)
 * @param key - The S3 object key
 * @returns Promise<boolean>
 */
export const deleteFileFromS3 = async (key: string): Promise<boolean> => {
    try {
        const { DeleteObjectCommand } = await import('@aws-sdk/client-s3');
        const command = new DeleteObjectCommand({
            Bucket: s3Config.bucketName,
            Key: key,
        });

        await s3Client.send(command);
        return true;
    } catch (error) {
        console.error('Error deleting file from S3:', error);
        return false;
    }
};
