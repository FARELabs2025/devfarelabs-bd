import { Router } from "express";
import type { RequestHandler } from "express";
import { authenticateJWT } from "../../middleware/authMiddleware";
import {
    allowAccountsFlow,
    createPurchaseOrder,
    downloadPurchaseOrder,
    getPurchaseOrder,
    listPurchaseOrders,
} from "../../controller/thirdPartyOrder/purchaseOrderController";

const router = Router();

router.use(authenticateJWT as unknown as RequestHandler);
router.use(allowAccountsFlow as unknown as RequestHandler);

router.get("/", listPurchaseOrders as unknown as RequestHandler);
router.get("/:id/download", downloadPurchaseOrder as unknown as RequestHandler);
router.get("/:id", getPurchaseOrder as unknown as RequestHandler);
router.post("/:id", createPurchaseOrder as unknown as RequestHandler);

export default router;
