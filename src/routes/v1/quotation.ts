import { Router } from "express";
import type { RequestHandler } from "express";
import {
    createQuotation,
    updateQuotation,
    getAllQuotation,
    getQuotById,
    getQuotByUserId,
} from "../../controller/thirdPartyOrder/quotationController";

const router = Router();

router.post("/createQuotation", createQuotation as unknown as RequestHandler);
router.put("/updateQuotation/:id", updateQuotation as unknown as RequestHandler);
router.get("/getAllQuotation", getAllQuotation as unknown as RequestHandler);
router.get("/getQuotById/:id", getQuotById as unknown as RequestHandler);
router.get("/getQuotByUserId/:id", getQuotByUserId as unknown as RequestHandler);

export default router;
