import mongoose from 'mongoose';

const { Schema, Types } = mongoose;

const households = new Schema(
  {
    memberIds: {
      type: [{ type: Types.ObjectId, ref: 'User' }],
      required: true,
      validate: {
        validator(ids) {
          return Array.isArray(ids) && ids.length === 2 && new Set(ids.map(String)).size === 2;
        },
        message: 'A household has two members.',
      },
    },
  },
  { timestamps: true }
);

// Each user id can appear in only one household.
households.index({ memberIds: 1 }, { unique: true });

const Household = mongoose.model('Household', households);

export default Household;
