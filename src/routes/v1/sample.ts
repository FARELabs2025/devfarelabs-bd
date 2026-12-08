import { NextFunction, Request, RequestHandler, Response, Router } from 'express';
import { 
    createSampleForm, 
    getSampleForms, 
    getSampleFormById, 
    deleteSampleForm, 
    downloadSSF,
    samplesByUserId,
    samplesByManagerId,
    getUserDrafts,
    updateSampleForm,
    uploadQuotation,
    uploadAdditionalDoc,
} from '../../controller/sample/sampleController';
import {
    uploadQuotationFile,
    handleQuotationUploadError,
} from '../../middleware/quotationUploadMiddleware';
import {
    uploadAdditionalDocFile,
    handleAdditionalDocUploadError,
} from '../../middleware/additionalDocUploadMiddleware';

const router = Router();

router.post('/create', createSampleForm as unknown as RequestHandler);
router.post(
    '/upload-quotation',
    ((req: Request, res: Response, next: NextFunction) => {
        uploadQuotationFile(req, res, (err: unknown) => {
            if (err) {
                return handleQuotationUploadError(err, req, res, next);
            }
            next();
        });
    }) as unknown as RequestHandler,
    uploadQuotation as unknown as RequestHandler
);
router.post(
    '/upload-additional-doc',
    ((req: Request, res: Response, next: NextFunction) => {
        uploadAdditionalDocFile(req, res, (err: unknown) => {
            if (err) {
                return handleAdditionalDocUploadError(err, req, res, next);
            }
            next();
        });
    }) as unknown as RequestHandler,
    uploadAdditionalDoc as unknown as RequestHandler
);
router.get('/list', getSampleForms as unknown as RequestHandler);
router.get('/:id', getSampleFormById as unknown as RequestHandler);
router.put('/:id', updateSampleForm as unknown as RequestHandler);
router.delete('/:id', deleteSampleForm as unknown as RequestHandler);
router.post('/downloadSSF', downloadSSF as unknown as RequestHandler);
router.post('/samplesByUserId', samplesByUserId as unknown as RequestHandler);
router.post('/samplesByManagerId', samplesByManagerId as unknown as RequestHandler);

// Draft endpoint
router.post('/drafts', getUserDrafts as unknown as RequestHandler);

export default router;
