import multer from 'multer';
import { uploadConfig } from '../config/s3Config';

// Configure multer for memory storage (we'll upload directly to S3)
const storage = multer.memoryStorage();

// File filter function
const fileFilter = (req: any, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
    // Check file type
    if (uploadConfig.allowedMimeTypes.includes(file.mimetype)) {
        cb(null, true);
    } else {
        cb(new Error(`Invalid file type. Allowed types: ${uploadConfig.allowedMimeTypes.join(', ')}`));
    }
};

// Multer configuration
export const upload = multer({
    storage: storage,
    fileFilter: fileFilter,
    limits: {
        fileSize: uploadConfig.maxFileSize, // 5MB limit
        files: 1, // Only allow 1 file at a time
    },
});

// Middleware for signature upload
export const uploadSignature = upload.single('signature');

// Error handling middleware for multer
export const handleUploadError = (error: any, req: any, res: any, next: any) => {
    if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
                status: false,
                message: `File too large. Maximum size: ${uploadConfig.maxFileSize / (1024 * 1024)}MB`
            });
        }
        if (error.code === 'LIMIT_FILE_COUNT') {
            return res.status(400).json({
                status: false,
                message: 'Too many files. Only 1 file allowed.'
            });
        }
    }
    
    if (error.message.includes('Invalid file type')) {
        return res.status(400).json({
            status: false,
            message: error.message
        });
    }

    next(error);
};
