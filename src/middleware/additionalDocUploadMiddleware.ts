import multer from 'multer';
import { additionalDocConfig } from '../config/s3Config';

const MAX_FILE_SIZE = additionalDocConfig.maxFileSize;
const ALLOWED_MIME_TYPES = additionalDocConfig.allowedMimeTypes;

// Memory storage: the buffer is streamed straight to S3 (no local disk)
const storage = multer.memoryStorage();

const fileFilter = (_req: any, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
    if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
        cb(null, true);
    } else {
        cb(new Error(`Invalid file type. Allowed types: ${ALLOWED_MIME_TYPES.join(', ')}`));
    }
};

export const uploadAdditionalDocFile = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: MAX_FILE_SIZE,
        files: 1,
    },
}).single('document');

export const handleAdditionalDocUploadError = (error: any, _req: any, res: any, next: any) => {
    if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
                status: false,
                message: `File too large. Maximum size: ${MAX_FILE_SIZE / (1024 * 1024)}MB`,
            });
        }
        if (error.code === 'LIMIT_FILE_COUNT') {
            return res.status(400).json({
                status: false,
                message: 'Too many files. Only 1 file allowed per upload.',
            });
        }
        return res.status(400).json({
            status: false,
            message: error.message || 'Upload error',
        });
    }

    if (error?.message?.includes('Invalid file type')) {
        return res.status(400).json({
            status: false,
            message: error.message,
        });
    }

    next(error);
};

export { MAX_FILE_SIZE, ALLOWED_MIME_TYPES };
