import { Router } from "express";
import type { RequestHandler } from "express";
import { createIndent,updateIndent, getAllIndent, getIndentByUserId, getIndentById} from "../../controller/thirdPartyOrder/indentController";

const router = Router();

router.post('/createIndent', createIndent as unknown as RequestHandler)
router.put('/updateIndent', updateIndent as unknown as RequestHandler )
router.get('/getAllIndent', getAllIndent as unknown as RequestHandler)
router.get('/getIndentByUserId', getIndentByUserId as unknown as RequestHandler)
router.get('/getIndentById', getIndentById as unknown as RequestHandler)

export default Router;