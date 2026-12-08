import { Router } from "express";
import type { RequestHandler } from "express";
import {
    createSsfOutOfScopeOrder,
    downloadSsfOutOfScopeOrder,
    getSsfOutOfScopeOrderById,
    getSsfOutOfScopeOrderBySsf,
    listSsfOutOfScopeOrders,
    updateSsfOutOfScopeOrder,
} from "../../controller/thirdPartyOrder/ssfOutOfScopeOrderController";

const router = Router();

router.post("/create", createSsfOutOfScopeOrder as unknown as RequestHandler);
router.put("/update/:id", updateSsfOutOfScopeOrder as unknown as RequestHandler);
router.get("/by-ssf/:ssfId", getSsfOutOfScopeOrderBySsf as unknown as RequestHandler);
router.get("/by-id/:id", getSsfOutOfScopeOrderById as unknown as RequestHandler);
router.get("/list", listSsfOutOfScopeOrders as unknown as RequestHandler);
router.get("/download/:id", downloadSsfOutOfScopeOrder as unknown as RequestHandler);

export default router;
