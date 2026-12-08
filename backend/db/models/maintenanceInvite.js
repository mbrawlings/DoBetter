import mongoose from 'mongoose';

const { Schema, Types } = mongoose;

const invites = new Schema(
  {
    fromUserId: { type: Types.ObjectId, ref: 'User', required: true },
    toEmail: { type: String, required: true, lowercase: true, trim: true },
    status: { type: String, enum: ['pending'], default: 'pending', required: true },
  },
  { timestamps: true }
);

invites.index(
  { fromUserId: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } }
);
invites.index(
  { toEmail: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } }
);

const MaintenanceInvite = mongoose.model('MaintenanceInvite', invites);

export default MaintenanceInvite;
