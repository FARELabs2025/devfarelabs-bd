import { Router } from "express";
import type { RequestHandler } from "express";
import { orderDetails, userDashboard, managerDashboard, managerDailyOrder } from "../../controller/sample/dashboardController";

const router = Router();

router.post('/userDashboard', userDashboard as unknown as RequestHandler);
router.post('/orderDetails', orderDetails as unknown as RequestHandler);
router.post('/managerDashboard', managerDashboard as unknown as RequestHandler);
router.post('/managerDailyOrder', managerDailyOrder as unknown as RequestHandler);

export default router;