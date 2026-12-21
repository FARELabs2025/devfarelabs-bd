import mongoose, { Document, Schema } from "mongoose";

export interface IUserRoles extends Document {
    roleName: string;
    description: string;
    apps: Array<'fare_lims' | 'farelabs_bd' | 'farelabs_sample' | 'farelabs_executive'>;
    permissions: [{
        moduleName: 'bd' | 'lab' | 'report' | 'sample' | 'parameter' | 'user' | 'settings' | 'indent';
        actions: {
            create: boolean;
            read: boolean;
            update: boolean;
            delete: boolean;
            export: boolean;
            approve: boolean;
        }
    }];
    createdBy: mongoose.Types.ObjectId;
    isActive: boolean;
    safeDelete: boolean;
    createdAt: Date;
}

const userRoleSchema: Schema = new Schema({
    roleName: {
        type: String,
        required: true
    },
    description: {
        type: String
    },
    apps: {
        type: [{
            type: String,
            enum: ['fare_lims', 'farelabs_bd', 'farelabs_sample', 'farelabs_executive'],
        }],
        default: [],
    },
    permissions: [{
        moduleName: {
            type: String,
            required: true,
            enum: ['bd', 'lab', 'report', 'sample', 'parameter', 'user', 'settings', 'indent']
        },
        actions: {
            create: {
                type: Boolean,
                default: false
            },
            read: {
                type: Boolean,
                default: false
            },
            update: {
                type: Boolean,
                default: false
            },
            delete: {
                type: Boolean,
                default: false
            },
            export: {
                type: Boolean,
                default: false
            },
            approve: {
                type: Boolean,
                default: false
            }
        }
    }],
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        // required: true,
        ref: 'userDetails'
    },
    createdAt: {
        type: Date,
        default: Date.now()
    },
    isActive: {
        type: Boolean,
        default: true
    },
    safeDelete: {
        type: Boolean,
        default: false
    }
}, {
    versionKey: false,
    timestamps: true
});

export default mongoose.model<IUserRoles>('UserRole', userRoleSchema);
