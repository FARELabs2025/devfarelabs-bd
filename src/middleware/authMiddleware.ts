import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";

export interface AuthUser {
  id: string;
  userName?: string;
  role?: {
    _id?: string;
    roleName?: string;
  } | string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

export const authenticateJWT = (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        status: false,
        message: "Authorization token required",
      });
    }

    const token = authHeader.slice(7).trim();
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      return res.status(500).json({
        status: false,
        message: "JWT secret not configured on server",
      });
    }

    const decoded = jwt.verify(token, jwtSecret) as AuthUser & { id: string };
    req.user = {
      id: String(decoded.id),
      userName: decoded.userName,
      role: decoded.role,
    };
    return next();
  } catch {
    return res.status(401).json({
      status: false,
      message: "Invalid or expired token",
    });
  }
};

export const getRoleName = (user?: AuthUser): string => {
  if (!user?.role) return "";
  if (typeof user.role === "string") return user.role.toLowerCase();
  return (user.role.roleName || "").toLowerCase();
};
