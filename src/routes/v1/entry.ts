import { Router } from "express";
import type { RequestHandler } from "express";
import { getAllEntry } from "../../controller/entry/entryController";

const router = Router();

router.get("/getAllEntry", getAllEntry as unknown as RequestHandler);

export default router;
