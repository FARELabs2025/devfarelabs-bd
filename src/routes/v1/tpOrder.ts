import { Router } from "express";
import type { RequestHandler } from "express";
import {createTPOrder, updateTPOrder, getAllTPOrder, getTPOrderById, getTPOrderByUserId} from '../../controller/thirdPartyOrder/TPOrderController'

const router = Router();
router.post("/createTPOrder", createTPOrder as unknown as RequestHandler)
router.put("/updateTPOrder/:id", updateTPOrder as unknown as RequestHandler )
router.get("/getAllTPOrder", getAllTPOrder as unknown as RequestHandler )
router.get("/getTPOrderById/:id", getTPOrderById as unknown as RequestHandler)
router.get("/getTPOrderByuserId/:id", getTPOrderByUserId as unknown as RequestHandler)
export default router;