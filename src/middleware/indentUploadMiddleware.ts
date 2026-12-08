import multer from "multer";
import { ALLOWED_MIME_TYPES, MAX_FILE_SIZE } from "../services/indentStorageService";

const storage = multer.memoryStorage();

const fileFilter = (
  _req: any,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback
) => {
  if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error("Invalid file type. Allowed: PDF, images, Excel, CSV"));
  }
};

export const uploadIndentFile = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
  },
}).single("file");

export const handleIndentUploadError = (
  error: any,
  _req: any,
  res: any,
  next: any
) => {
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({
        status: false,
        message: `File too large. Maximum size: ${MAX_FILE_SIZE / (1024 * 1024)}MB`,
      });
    }
    return res.status(400).json({
      status: false,
      message: error.message || "Upload error",
    });
  }

  if (error?.message?.includes("Invalid file type")) {
    return res.status(400).json({
      status: false,
      message: error.message,
    });
  }

  next(error);
};
