import {Router} from 'express';
import type { RequestHandler } from "express";
import { createAdminUser, createUserRoles, getAllRoles } from '../../controller/user/roleController';

const router = Router();


router.post("/createUserRoles", createUserRoles as unknown as RequestHandler);
router.post("/createAdminUser", createAdminUser as unknown as RequestHandler);
router.get('/getAllRoles',getAllRoles as unknown as RequestHandler)
// router.post("/seedIndentRoles", (async (_req: Request, res: Response) => {
//     try {
//         await ensureIndentRoles();
//         return res.status(200).json({
//             status: true,
//             message: "Indent roles seeded (Compliance, Purchase, Management)",
//         });
//     } catch (error) {
//         return res.status(500).json({
//             status: false,
//             message: "Failed to seed indent roles",
//         });
//     }
// }) as unknown as RequestHandler)

export default router