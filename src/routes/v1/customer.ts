import { RequestHandler, Router } from 'express';
import { 
    createCustomer, 
    getAllCustomer, 
    getCustomerById, 
    updateCustomer, 
    deleteCustomer,
    getCustomerByUserId
} from '../../controller/sample/customerController';
import { batchUpdateCustomer } from '../../controller/sample/customerBatchController';

const router = Router();

router.post('/create', createCustomer as unknown as RequestHandler);
router.get('/list', getAllCustomer as unknown as RequestHandler);
router.get('/user/:userId', getCustomerByUserId as unknown as RequestHandler);
router.get('/:customerId', getCustomerById as unknown as RequestHandler);
router.put('/:customerId', updateCustomer as unknown as RequestHandler);
router.patch('/:customerId/batch-update', batchUpdateCustomer as unknown as RequestHandler);
router.delete('/:customerId', deleteCustomer as unknown as RequestHandler);

export default router;

