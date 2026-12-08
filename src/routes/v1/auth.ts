import { Router } from "express";
import type { RequestHandler } from "express";
import { createUser, deleteUser, getAllUser, getManagerByRole, getUserById, getUserByRole, updateUser, userLogin } from "../../controller/auth/authController";
import { uploadSignature, handleUploadError } from "../../middleware/uploadMiddleware";

const router = Router();

router.post('/userLogin', userLogin as unknown as RequestHandler)
router.post('/createUser', uploadSignature, handleUploadError, createUser as unknown as RequestHandler)
router.post('/getAllUser', getAllUser as unknown as RequestHandler)
router.put('/updateUser/:id', updateUser as unknown as RequestHandler)
router.get('/getUserById/:id', getUserById as unknown as RequestHandler)
router.post('/getUserByRole', getUserByRole as unknown as RequestHandler)
router.get('/getManagerByRole', getManagerByRole as unknown as RequestHandler)
router.put('/deleteUser/:id', deleteUser as unknown as RequestHandler)

export default router;