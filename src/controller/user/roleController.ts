import { Request, Response } from "express";
import logger from "../../utils/logger";
import userDetailsModel from "../../models/userDetails.model";
import userRolesModel from "../../models/userRoles.model";
import { ObjectId } from "mongodb";
import bcrypt from 'bcrypt'

interface AuthenticatedRequest extends Request {
    user?: {
        id: string;
        [key: string]: any;
    };
}


const VALID_ROLES = ["BD", "MANAGER", "COMPLIANCE", "PURCHASE", "MANAGEMENT", "ACCOUNTS"];

const VALID_MODULES = [
    "bd",
    "lab",
    "report",
    "sample",
    "parameter",
    "user",
    "settings",
    "indent",
];

const indentModulePermission = (actions: {
    create?: boolean;
    read?: boolean;
    update?: boolean;
    delete?: boolean;
    export?: boolean;
    approve?: boolean;
}) => ({
    moduleName: "indent" as const,
    actions: {
        create: !!actions.create,
        read: !!actions.read,
        update: !!actions.update,
        delete: !!actions.delete,
        export: !!actions.export,
        approve: !!actions.approve,
    },
});

/** Ensures the compliance and accounts roles exist for the third-party order pipeline. */
export const ensureThirdPartyRoles = async () => {
    const specs = [
        {
            roleName: "compliance",
            description: "Reviews and approves or rejects third-party indents.",
            permissions: [
                indentModulePermission({ read: true, update: true, approve: true }),
            ],
        },
        {
            roleName: "accounts",
            description: "Creates purchase orders for approved third-party indents.",
            permissions: [
                indentModulePermission({ read: true, create: true, update: true }),
            ],
        },
    ];

    for (const spec of specs) {
        const existing = await userRolesModel.findOne({
            roleName: { $regex: new RegExp(`^${spec.roleName}$`, "i") },
            safeDelete: { $ne: true },
        });
        if (existing) {
            logger.info(`${spec.roleName} role already exists`);
            continue;
        }
        await userRolesModel.create({
            ...spec,
            isActive: true,
            safeDelete: false,
        });
        logger.info(`${spec.roleName} role created`);
    }
};

export const createAdminRole = async () => {
    try {
        const existingRole = await userRolesModel.findOne({ roleName: "Admin" });

        if (existingRole) {
            logger.info("Admin role already exists");
            return existingRole;
        }

        const tempAdminId = new ObjectId();

        const adminRole = new userRolesModel({
            roleName: "Admin",
            description: "System administrator with full access.",
            permissions: [
                {
                    moduleName: "bd",
                    actions: {
                        create: true,
                        read: true,
                        update: true,
                        delete: true,
                        export: true,
                        approve: true,
                    },
                },
                {
                    moduleName: "lab",
                    actions: {
                        create: true,
                        read: true,
                        update: true,
                        delete: true,
                        export: true,
                        approve: true,
                    },
                },
                {
                    moduleName: "report",
                    actions: {
                        create: true,
                        read: true,
                        update: true,
                        delete: true,
                        export: true,
                        approve: true,
                    },
                },
                {
                    moduleName: "sample",
                    actions: {
                        create: true,
                        read: true,
                        update: true,
                        delete: true,
                        export: true,
                        approve: true,
                    },
                },
                {
                    moduleName: "parameter",
                    actions: {
                        create: true,
                        read: true,
                        update: true,
                        delete: true,
                        export: true,
                        approve: true,
                    },
                },
                {
                    moduleName: "user",
                    actions: {
                        create: true,
                        read: true,
                        update: true,
                        delete: true,
                        export: true,
                        approve: true,
                    },
                },
                {
                    moduleName: "settings",
                    actions: {
                        create: true,
                        read: true,
                        update: true,
                        delete: true,
                        export: true,
                        approve: true,
                    },
                },
            ],
            createdBy: tempAdminId,
            isActive: true,
        });

        await adminRole.save();
        logger.info("Admin role created successfully");
        return adminRole;

    } catch (error) {
        console.error(error);
        logger.error('Error creating role', {
            service: 'Role',
            error
        })

        throw new Error("Failed to create admin role")
    }
}

export const createAdminUser = async (req: Request, res: Response) => {
    try {
        const existingAdmin = await userDetailsModel.findOne({
            userName: "admin",
            safeDelete: false,
        });

        if (existingAdmin) {
            return res.status(400).json({
                status: false,
                message: "Existing admin user"
            })
        }

        const adminRole = await createAdminRole();
        if (!adminRole) {
            return res.status(400).json({
                status: false,
                message: "Failed to create admin role"
            })
        }

        const hashedPassword = await bcrypt.hash("Admin@123", 10)

        const adminUser = new userDetailsModel({
            userName: "admin",
            email: "admin@devlims.com",
            password: hashedPassword,
            fullName: "System Administrator",
            role: adminRole._id,
            mobile: "9142573615",
            department: "Administration",
            designation: "System Administrator",
            isActive: true,
            safeDelete: false,
        });

        await adminUser.save();
        logger.info("Admin user created successfully");

        if (adminRole && adminRole._id) {
            await userRolesModel.findByIdAndUpdate(adminRole._id, {
                createdBy: adminUser._id,
            });
            logger.info("Admin role updated with correct createdBy reference");

            return res.status(200).json({
                status: true,
                message: "Admin user created successfully"
            })
        }

    } catch (error) {
        console.error(error);
        logger.error('Error creating user', {
            service: 'Role',
            error
        })

        return res.status(500).json({
            status: false,
            message: "Internal server error."
        })
    }
}

export const createUserRoles = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const { roleName, description, permissions } = req.body;
        if (!roleName) {
            return res.status(400).json({
                status: false,
                message: 'Missing required fields: roleName is required'
            })
        }

        const validRole = VALID_ROLES.includes(roleName.toUpperCase());
        if (!validRole) {
            return res.status(400).json({
                status: false,
                message: `Please enter a valid role. Valid roles are: ${VALID_ROLES.join(", ")}`
            })
        }

        const existingRole = await userRolesModel.findOne({
            roleName: roleName,
            safeDelete: { $ne: true },
        });

        if (existingRole) {
            return res.status(400).json({
                status: false,
                message: `Role with name ${roleName} already exists`
            })
        }

        if (
            !permissions ||
            !Array.isArray(permissions) ||
            permissions.length === 0
        ) {
            return res.status(400).json({
                status: false,
                message: "Permissions must be a non-empty array"
            })
        }

        for (const permission of permissions) {
            if (!VALID_MODULES.includes(permission.moduleName)) {
                return res.status(400).json({
                    status: false,
                    message: `Invalid module name: ${permission.moduleName}. Valid modules are: ${VALID_MODULES.join(", ")}`
                })
            }

            const requiredActions = [
                "create",
                "read",
                "update",
                "delete",
                "export",
                "approve",
            ];
            for (const action of requiredActions) {
                if (typeof permission.actions[action] !== "boolean") {
                    permission.actions[action] = false;
                }
            }
        }

        const newRole = new userRolesModel({
            roleName,
            description: description || `Role for ${roleName}`,
            permissions,
            createdBy: req.user ? req.user.id : null,
            isActive: true,
            safeDelete: false,
        });

        await newRole.save();

        logger.info(`New role created: ${roleName}`);

        return res.status(200).json({
            status: true,
            message: 'Role created successfully'
        })
    } catch (error) {
        console.error(error);
        logger.error('Error creating role', {
            service: 'Role',
            error
        });

        return res.status(500).json({
            status: false,
            message: "Internal server error"
        })
    }
}

export const getAllRoles = async (req: Request, res: Response) => {
    try {
        const roles = await userRolesModel
            .find({ safeDelete: { $ne: true } })
            .populate("createdBy", "userName fullName")
            .sort({ createdAt: -1 });

        logger.info(`Retrieved ${roles.length} roles`);

        return res.status(200).json({
            status: true,
            data: roles,
        });
    } catch (error) {
        console.error(error);
        logger.error('Error getting roles', {
            service: 'Role',
            error,
        });

        return res.status(500).json({
            status: false,
            message: "Internal server error.",
        });
    }
};

// export const initializeAdmin = async (req: Request, res: Response) => {
//     try {
//         const adminUser = await createAdminUser();

//         return res.status(200).json({
//             status: true,
//             message: "Admin role and user initialized successfully",
//             data: {
//                 username: adminUser.userName,
//                 email: adminUser.email,
//                 role: "Admin",
//             },
//         });

//     } catch (error) {
//         console.error(error);
//         logger.error('Error initializing admin', {
//             service: 'Role',
//             error
//         })

//         return res.status(500).json({
//             status: false,
//             message: 'Internal server error'
//         })
//     }
// }
