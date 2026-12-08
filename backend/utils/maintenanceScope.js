import mongoose from 'mongoose';
import Household from '../db/models/household.js';

export async function resolveMaintenanceOrgId(orgId) {
  if (!orgId || !mongoose.Types.ObjectId.isValid(orgId)) return orgId;
  const household = await Household.findOne({ memberIds: orgId }).select('_id').lean();
  return household ? String(household._id) : orgId;
}

export function maintenanceScope(context) {
  const id = context?.maintenanceOrgId || context?.orgId;
  if (!id) throw new Error('Unauthorized');
  return id;
}
