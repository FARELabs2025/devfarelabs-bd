import { PutObjectCommand } from "@aws-sdk/client-s3";
import { s3Client, quotationConfig } from "../config/s3Config";
import path from "path";

const INDENT_FOLDER = "indents";
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB for excel/pdf
const ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
];

export interface IndentUploadResult {
  url: string;
  key: string;
  bucket: string;
  fileName: string;
  fileSize: number;
  contentType: string;
  uploadedAt: Date;
}

const sanitizeForKey = (value: string): string =>
  value.trim().replace(/[^a-zA-Z0-9_-]/g, "_");

export const uploadIndentFileToS3 = async (
  file: Express.Multer.File,
  indentNumber?: string
): Promise<IndentUploadResult> => {
  if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    throw new Error(
      `Invalid file type. Allowed types: PDF, images, Excel, CSV`
    );
  }

  if (file.size > MAX_FILE_SIZE) {
    throw new Error(`File too large. Maximum size: ${MAX_FILE_SIZE / (1024 * 1024)}MB`);
  }

  const extension = path.extname(file.originalname).toLowerCase();
  const prefix = sanitizeForKey(indentNumber || "indent");
  const fileName = `${prefix}_${Date.now()}${extension}`;
  const key = `${INDENT_FOLDER}/${fileName}`;

  await s3Client.send(
    new PutObjectCommand({
      Bucket: quotationConfig.bucketName,
      Key: key,
      Body: file.buffer,
      ContentType: file.mimetype,
      Metadata: {
        originalName: file.originalname,
        uploadedAt: new Date().toISOString(),
      },
    })
  );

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
};

export { MAX_FILE_SIZE, ALLOWED_MIME_TYPES, INDENT_FOLDER };
