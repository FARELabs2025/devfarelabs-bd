import { Router } from "express";
import auth from './v1/auth'
import role from './v1/roles'
import sample from './v1/sample'
import dashboard from './v1/dashboard'
import customer from './v1/customer'
import notification from './v1/notification'
import tpOrder from './v1/tpOrder'
import indent from './v1/indent'
import quotation from './v1/quotation'
import ssfOutOfScopeOrder from './v1/ssfOutOfScopeOrder'
import compliance from './v1/compliance'
import purchaseOrder from './v1/purchaseOrder'
import entry from './v1/entry'
import executive from './v1/executive'


const router = Router();
const API_VERSION = 'v1';

router.get('/', (req, res) => {
    res.json({
        message: "Welcome to Farelabs API...!",
        version: API_VERSION
    })
})

router.use(`/${API_VERSION}/auth`, auth)
router.use(`/${API_VERSION}/role`, role)
router.use(`/${API_VERSION}/sample`, sample)
router.use(`/${API_VERSION}/dashboard`,dashboard)
router.use(`/${API_VERSION}/customer`, customer)
router.use(`/${API_VERSION}/notification`, notification)
router.use(`/${API_VERSION}/tpOrder`, tpOrder)
router.use(`/${API_VERSION}/indent`, indent)
router.use(`/${API_VERSION}/quotation`, quotation)
router.use(`/${API_VERSION}/ssf-out-of-scope-order`, ssfOutOfScopeOrder)
router.use(`/${API_VERSION}/compliance`, compliance)
router.use(`/${API_VERSION}/purchase-order`, purchaseOrder)
router.use(`/${API_VERSION}/entry`, entry)
router.use(`/${API_VERSION}/executives`, executive)

export default router;