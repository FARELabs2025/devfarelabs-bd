import { Router } from "express";
import { batchUpdateCustomer } from "../../controller/sample/customerBatchController";

const router = Router();

// Batch update customer (addresses and contacts)
router.patch("/:customerId/batch-update", batchUpdateCustomer);

export default router;

