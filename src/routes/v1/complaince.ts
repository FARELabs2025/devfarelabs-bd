import { Router } from "express";
import type { RequestHandler } from "express";
import { authenticateJWT } from "../../middleware/authMiddleware";
import { allowComplianceFlow } from "../../controller/thirdPartyOrder/complianceController";
import {
    addCustomerPayment,
    addLabPayment,
    addTestingEvent,
    approveComplianceOrder,
    getComplianceFinancials,
    getComplianceOrder,
    listComplianceOrders,
    rejectComplianceOrder,
    setLabPoAmount,
    verifyComplianceDocument,
    verifyCompliancePayment,
} from "../../controller/thirdPartyOrder/complianceController";

const router = Router();

router.use(authenticateJWT as unknown as RequestHandler);
router.use(allowComplianceFlow as unknown as RequestHandler);

router.get("/", listComplianceOrders as unknown as RequestHandler);
router.get("/:id/financials", getComplianceFinancials as unknown as RequestHandler);
router.get("/:id", getComplianceOrder as unknown as RequestHandler);
router.post("/:id/documents/:documentId", verifyComplianceDocument as unknown as RequestHandler);
router.post("/:id/approve", approveComplianceOrder as unknown as RequestHandler);
router.post("/:id/reject", rejectComplianceOrder as unknown as RequestHandler);
router.post("/:id/customer-payments", addCustomerPayment as unknown as RequestHandler);
router.post("/:id/lab-payments", addLabPayment as unknown as RequestHandler);
router.post("/:id/payments/:kind/:paymentId", verifyCompliancePayment as unknown as RequestHandler);
router.post("/:id/lab-po", setLabPoAmount as unknown as RequestHandler);
router.post("/:id/testing", addTestingEvent as unknown as RequestHandler);

export default router;
