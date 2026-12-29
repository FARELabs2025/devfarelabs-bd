import { Router } from "express";
import type { RequestHandler } from "express";
import { getAllExecutives } from "../../controller/executive/executiveController";

const router = Router();

router.get("/getAllExecutives", getAllExecutives as unknown as RequestHandler);

export default router;
