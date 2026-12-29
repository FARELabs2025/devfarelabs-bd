import { Request, Response } from "express";
import logger from "../../utils/logger";
import userDetailsModel from "../../models/userDetails.model";
import userRolesModel from "../../models/userRoles.model";
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { ObjectId } from "mongodb";
import { uploadFileToS3 } from "../../services/uploadService";
import { uploadConfig } from "../../config/s3Config";
import { routeParam } from "../../utils/routeParam";


export const userLogin = async (req: Request, res: Response) => {
    try {
        const { userName, password } = req.body;

        if (!userName || !password) {
            return res.status(401).json({
                status: false,
                message: "Required field missing: Either userName or password"
            })
        }

        const user = await userDetailsModel.findOne({ userName: userName }).populate("role", "roleName");
        if (!user) {
            return res.status(404).json({
                status: false,
                message: 'User not found'
            })
        }

        const roleId = user.role._id

        const role = await userRolesModel.findById({ _id: roleId })

        if (!role) {
            return res.status(404).json({
                status: false,
                message: "Invalid roleId"
            })
        }

        if (!user.isActive) {
            return res.status(400).json({
                status: false,
                message: "Your account has been deactivated. Please contact adminstrator."
            })
        }

        const isPasswordValid = await bcrypt.compare(password, user.password);
        if (!isPasswordValid) {
            return res.status(400).json({
                status: false,
                message: "Invalid password."
            })
        }

        const roleDoc = user.role as { _id?: unknown; roleName?: string } | null;
        const payload = {
            id: user._id,
            userName: user.userName,
            role: {
                _id: roleDoc?._id,
                roleName: roleDoc?.roleName || role.roleName,
            },
        }

        const jwtSecret = process.env.JWT_SECRET;
        if (!jwtSecret) {
            return res.status(500).json({
                status: false,
                message: "JWT secret not configured on server"
            });
        }

        const token = jwt.sign(payload, jwtSecret, {
            expiresIn: "24h"
        });

        return res.status(200).json({
            status: true,
            message: "Login successful",
            token: token,
            data: user
        });
    } catch (error) {
        console.error(error);
        logger.error('Error login user', {
            service: 'Auth',
            error,
        })

        return res.status(500).json({
            status: false,
            message: "Internal server error"
        })
    }
}

export const createUser = async (req: Request, res: Response) => {
    try {
        const {
            userName,
            email,
            password,
            fullName,
            roleId,
            department,
            labId,
            designation,
            mobile,
            creditManager
        } = req.body;

        if (!userName || !email || !password || !fullName || !roleId || !mobile) {
            return res.status(400).json({
                status: false,
                message: "Requied field missing: Either userName, email, password, fullName, roleId or mobile"
            })
        }

        if (!password || password.lenght < 5) {
            return res.status(400).json({
                status: false,
                message: "password must be more than 5 character"
            })
        }

        const existingUserName = await userDetailsModel.findOne({ userName: userName });
        if (existingUserName) {
            return res.status(400).json({
                status: false,
                message: "username already exists."
            })
        }

        const existingRole = await userRolesModel.findById(roleId);
        if (!existingRole) {
            return res.status(400).json({
                status: false,
                message: "Invalid roleId"
            })
        }

        // Signature is no longer required for any roles
        let signatureUrl = '';

        const hashedPassword = await bcrypt.hash(password, 10);

        // Build user object
        const userData: any = {
            userName,
            email,
            password: hashedPassword,
            fullName,
            role: roleId,
            department: department || "",
            labId: labId,
            designation: designation || "",
            mobile,
            creditManager: creditManager || "",
            isActive: true,
            createdBy: req.body.createdBy || "67f8ce9b350a337d8ac4b9c7",
        };

        const newUser = new userDetailsModel(userData);

        const payload = {
            id: newUser._id,
            userName: newUser.userName,
            role: newUser.role
        }

        const jwtSecret = process.env.JWT_SECRET;
        if (!jwtSecret) {
            return res.status(500).json({
                status: false,
                message: "JWT secret not configured on server"
            });
        }

        const token = jwt.sign(payload, jwtSecret, {
            expiresIn: "24h"
        });

        newUser.token = token;

        await newUser.save();

        const populatedUser = await newUser.populate("role", "roleName");

        if ((populatedUser.role as any).roleName && (populatedUser.role as any).roleName.toLowerCase() === "manager") {
            newUser.createdBy = newUser._id as any;
            await newUser.save();
        }

        const userResponse: any = {
            _id: newUser._id,
            userName: newUser.userName,
            email: newUser.email,
            fullName: newUser.fullName,
            role: {
                _id: (populatedUser.role as any)._id,
                roleName: (populatedUser.role as any).roleName
            },
            department: newUser.department,
            designation: newUser.designation,
            mobile: newUser.mobile,
            creditManager: newUser.creditManager, // Include creditManager in response
            isActive: newUser.isActive,
            createdBy: newUser.createdBy,
            createdAt: newUser.createdAt
        };

        // Signature field removed - no longer used

        return res.status(200).json({
            status: true,
            message: "User created successfully",
            data: userResponse
        })

    } catch (error) {
        console.error(error);
        logger.error('Error creating user', {
            service: 'Auth',
            error
        })

        return res.status(500).json({
            status: false,
            message: "Internal server error"
        })
    }
}

export const updateUser = async (req: Request, res: Response) => {
    try {
        const id = routeParam(req.params.id);
        const { 
            userName, 
            fullName, 
            email,
            mobile, 
            password,
            department,
            designation,
            roleId,
            labId,
            creditManager,
            createdBy
        } = req.body;

        const query = {
            _id: new ObjectId(id),
            safeDelete: false
        }

        const user = await userDetailsModel.findOne(query);
        if (!user) {
            return res.status(400).json({
                status: false,
                message: "User not found"
            })
        }

        // Check username duplicate only if username is being changed
        if (userName && userName !== user.userName) {
            const existingUserName = await userDetailsModel.findOne({ 
                userName: userName,
                _id: { $ne: new ObjectId(id) }
            });
            if (existingUserName) {
                return res.status(400).json({
                    status: false,
                    message: "Username already exists."
                })
            }
            user.userName = userName;
        }

        // Update fields if provided
        if (fullName) user.fullName = fullName;
        if (email) user.email = email;
        if (mobile) user.mobile = mobile;
        if (department !== undefined) user.department = department;
        if (designation !== undefined) user.designation = designation;
        if (creditManager !== undefined) user.creditManager = creditManager;
        if (createdBy) user.createdBy = new ObjectId(createdBy) as any;

        // Update role if provided
        if (roleId) {
            const roleExists = await userRolesModel.findById(roleId);
            if (!roleExists) {
                return res.status(400).json({
                    status: false,
                    message: "Invalid roleId"
                })
            }
            user.role = new ObjectId(roleId) as any;
        }

        // Update labId if provided (can be null/undefined to clear it)
        if (labId !== undefined) {
            if (labId && labId !== "") {
                user.labId = new ObjectId(labId) as any;
            } else {
                user.labId = undefined;
            }
        }

        // Update password only if provided
        if (password) {
            if (password.length < 6) {
                return res.status(400).json({
                    status: false,
                    message: "Password must be at least 6 characters long"
                })
            }
            user.password = await bcrypt.hash(password, 10);
        }

        user.updatedAt = new Date();
        await user.save();

        await user.populate("role", "roleName");
        await user.populate("createdBy", "userName fullName");

        const updatedUser = {
            _id: user._id,
            userName: user.userName,
            email: user.email,
            fullName: user.fullName,
            role: {
                _id: (user.role as any)._id,
                roleName: (user.role as any).roleName,
            },
            department: user.department,
            designation: user.designation,
            mobile: user.mobile,
            creditManager: user.creditManager,
            labId: user.labId,
            createdBy: user.createdBy,
            token: user.token,
            isActive: user.isActive,
        };

        return res.status(200).json({
            status: true,
            message: "User updated successfully",
            data: updatedUser
        })

    } catch (error) {
        console.error(error);
        logger.error('Error updating user', {
            service: 'Auth',
            error
        })

        return res.status(500).json({
            status: false,
            message: "Internal server error."
        })
    }
}

export const getUserById = async (req: Request, res: Response) => {
    try {
        const id = routeParam(req.params.id);

        if (!id) {
            return res.status(400).json({
                status: false,
                message: 'Required field missing: id'
            })
        }

        const query = {
            _id: new ObjectId(id),
            safeDelete: false
        }

        const user = await userDetailsModel
            .findOne(query)
            .select("-password -token")
            .populate("role", "roleName permissions")
            .populate("createdBy", "userName fullName")
            .lean();

        if (!user) {
            return res.status(404).json({
                status: false,
                message: "User not found"
            })
        }

        return res.status(200).json({
            status: true,
            data: user
        })
    } catch (error) {
        console.error(error);
        logger.error('Error getting user', {
            service: 'Auth',
            error
        })

        return res.status(500).json({
            status: false,
            message: "Internal server error"
        })
    }
}

export const getUserByRole = async (req: Request, res: Response) => {
    try {
        const { roleId } = req.body;

        if (!roleId) {
            return res.status(401).json({
                status: false,
                message: "roleId is required",
                timestamp: new Date().toISOString(),
            });
        }

        if (!ObjectId.isValid(roleId)) {
            return res.status(400).json({
                status: false,
                message: "Invalid roleId",
                timestamp: new Date().toISOString(),
            });
        }

        const roleExists = await userRolesModel.findById(roleId).lean();
        if (!roleExists) {
            return res.status(404).json({
                status: false,
                message: "Role not found or inactive.",
                timestamp: new Date().toISOString(),
            });
        }

        const query = {
            role: new ObjectId(roleId),
            safeDelete: false,
            isActive: true,
        };

        const users = await userDetailsModel
            .find(query)
            .select("-password -token")
            .populate("role", "roleName permissions")
            .populate("createdBy", "userName fullName")
            .sort({ createdAt: -1 })
            .lean();

        return res.status(200).json({
            status: true,
            message: "Users retrieved successfully",
            timestamp: new Date().toISOString(),
            data: {
                users,
                roleInfo: {
                    roleId: roleExists._id,
                    roleName: roleExists.roleName,
                },
                totalUsers: users.length,
            },
        });
    } catch (error) {
        console.error(error);
        logger.error('Error getting user', {
            service: 'Auth',
            error
        })

        return res.status(500).json({
            status: false,
            message: "Internal server error"
        })
    }
};

export const getManagerByRole = async (req: Request, res: Response) => {
    try {
        const managerRole = await userRolesModel.findOne({ roleName: 'manager', isActive: true });
        if (!managerRole) {
            return res.status(404).json({
                status: false,
                message: 'Manager role not found'
            });
        }

        const managers = await userDetailsModel
            .find({ role: managerRole._id, isActive: true })
            .populate('role') 
            .populate('createdBy', '_id userName fullName'); 

        return res.status(200).json({
            status: true,
            data: managers
        });
    } catch (error) {
        console.error(error);
        logger.error('Error getting managers', { service: 'User', error });
        return res.status(500).json({ status: false, message: 'Internal server error' });
    }
};

export const getAllUser = async(req: Request, res: Response) => {
    try {
        const { managerId } = req.body;

        if(!managerId){
            return res.status(401).json({
                status: false,
                message:  "managerId is missing."
            })
        }

        const query: any = { 
            safeDelete: false, 
            isActive: true 
        };

        if (managerId) {
            query.createdBy = new ObjectId(managerId);
        }

        const users = await userDetailsModel
            .find(query)
            .select("-password -token")
            .populate("role", "roleName")
            .populate("createdBy", "userName fullName")
            .sort({ createdAt: -1})
            .lean();

        return res.status(200).json({
            status: true,
            message: "Users retrieved successfully",
            data: {
                users,
                totalUsers: users.length
            }
        });

    } catch (error) {
        console.error(error);
        logger.error('Error getting user', {
            service: 'Auth',
            error
        })

        return res.status(500).json({
            status: false,
            message: "Internal server error"
        })
    }
}

// export const deleteUser()

export const deleteUser = async (req: Request, res: Response) => {
  try {
    const id = routeParam(req.params.id);


    if (!id ) {
      return res.status(400).json({
        status: false,
        message: "userId is missing."
      });
    }
    const validUser = await userDetailsModel.findOne({_id:id, safeDelete:false,isActive:true})
    if(!validUser){
        return res.status(404).json({
            status:false,
            message:"User not found or inactive."
        })
    }

    // Soft delete (recommended)
    const deletedUser = await userDetailsModel.findByIdAndUpdate(
      new ObjectId(id),
      { safeDelete: true, isActive: false },
      { new: true }
    );

    if (!deletedUser) {
      return res.status(404).json({
        status: false,
        message: "User not found"
      });
    }

    return res.status(200).json({
      status: true,
      message: "User deleted successfully",
      data: deletedUser
    });

  } catch (error) {
    console.error(error);
    logger.error("Error deleting user", {
      service: "Auth",
      error
    });

    return res.status(500).json({
      status: false,
      message: "Internal server error"
    });
  }
};
