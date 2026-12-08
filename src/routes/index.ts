import { Router } from "express";
import sample from "./v1/sample";
import dashboard from "./v1/dashboard";
import customer from "./v1/customer";
import notification from "./v1/notification";
import tpOrder from "./v1/tpOrder";
import indent from "./v1/indent";
import quotation from "./v1/quotation";

const router = Router();
const API_VERSION = "v1";

router.get("/", (_req, res) => {
    res.json({
        message: "Farelabs BD API",
        version: API_VERSION,
    });
});

router.use(`/${API_VERSION}/sample`, sample);
router.use(`/${API_VERSION}/dashboard`, dashboard);
router.use(`/${API_VERSION}/customer`, customer);
router.use(`/${API_VERSION}/notification`, notification);
router.use(`/${API_VERSION}/tpOrder`, tpOrder);
router.use(`/${API_VERSION}/indent`, indent);
router.use(`/${API_VERSION}/quotation`, quotation);

export default router;
