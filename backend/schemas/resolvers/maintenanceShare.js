import mongoose from 'mongoose';
import Asset from '../../db/models/asset.js';
import Log from '../../db/models/log.js';
import Procedure from '../../db/models/procedure.js';
import Household from '../../db/models/household.js';
import MaintenanceInvite from '../../db/models/maintenanceInvite.js';
import User from '../../db/models/User.js';
import { assertValidEmail, normalizeEmail } from '../../utils/authHelpers.js';
import { sendMaintenanceInviteEmail } from '../../utils/email.js';
import {
  retagMaintenance,
  splitCabinet,
  wipeMaintenance,
  withTransaction,
} from '../../utils/maintenanceCabinet.js';

const { Types } = mongoose;

function isDuplicateKey(err) {
  return err?.code === 11000;
}

async function loadUser(orgId) {
  const user = await User.findById(orgId).select('email name');
  if (!user) throw new Error('Unauthorized');
  return user;
}

async function senderHasHousehold(userId) {
  return Boolean(await Household.exists({ memberIds: userId }));
}

function presentInvite(invite, fromUser, hasCabinet) {
  return {
    id: String(invite._id),
    email: invite.toEmail,
    fromName: fromUser?.name?.trim() || null,
    fromEmail: fromUser?.email || '',
    hasCabinet: Boolean(hasCabinet),
  };
}

function presentMember(user) {
  if (!user) return null;
  return {
    id: String(user._id),
    name: user.name?.trim() || null,
    email: user.email,
  };
}

async function userHasCabinet(userId, session) {
  const assetQuery = Asset.exists({ orgId: userId });
  const asset = await (session ? assetQuery.session(session) : assetQuery);
  if (asset) return true;
  const procedureQuery = Procedure.exists({ orgId: userId });
  const procedure = await (session ? procedureQuery.session(session) : procedureQuery);
  if (procedure) return true;
  const logQuery = Log.exists({ orgId: userId });
  const log = await (session ? logQuery.session(session) : logQuery);
  return Boolean(log);
}

function assertChoice(choice) {
  switch (choice) {
    case 'JOIN':
    case 'MERGE':
    case 'DELETE':
      return choice;
    default:
      throw new Error('Choose join, merge, or delete.');
  }
}

const Query = {
  async maintenanceShare(_, __, { orgId }) {
    const user = await loadUser(orgId);
    const household = await Household.findOne({ memberIds: user._id }).lean();
    let member = null;
    if (household) {
      const otherId = household.memberIds.find((id) => String(id) !== String(user._id));
      if (otherId) {
        const other = await User.findById(otherId).select('email name').lean();
        member = presentMember(other);
      }
    }

    const outgoing = await MaintenanceInvite.findOne({
      fromUserId: user._id,
      status: 'pending',
    }).lean();
    const incoming = await MaintenanceInvite.findOne({
      toEmail: user.email,
      status: 'pending',
    }).lean();

    let outgoingInvite = null;
    if (outgoing) {
      outgoingInvite = presentInvite(outgoing, user, false);
    }

    let incomingInvite = null;
    if (incoming) {
      const fromUser = await User.findById(incoming.fromUserId).select('email name').lean();
      const hasCabinet = await userHasCabinet(user._id);
      incomingInvite = presentInvite(incoming, fromUser, hasCabinet);
    }

    return { member, outgoingInvite, incomingInvite };
  },
};

const Mutation = {
  async inviteMaintenance(_, { email }, { orgId }) {
    const sender = await loadUser(orgId);
    const toEmail = normalizeEmail(email);
    assertValidEmail(toEmail);

    if (toEmail === normalizeEmail(sender.email)) {
      throw new Error("You can't share a cabinet with yourself.");
    }
    if (await senderHasHousehold(sender._id)) {
      throw new Error('Maintenance is already shared. Stop sharing before inviting someone else.');
    }
    if (await MaintenanceInvite.exists({ fromUserId: sender._id, status: 'pending' })) {
      throw new Error('Cancel the invite you already sent.');
    }
    if (await MaintenanceInvite.exists({ toEmail: sender.email, status: 'pending' })) {
      throw new Error('Respond to the invite you already have.');
    }
    if (await MaintenanceInvite.exists({ toEmail, status: 'pending' })) {
      throw new Error('That person already has an invite.');
    }

    const recipient = await User.findOne({ email: toEmail }).select('_id').lean();
    if (recipient) {
      if (await senderHasHousehold(recipient._id)) {
        throw new Error('That person is already sharing a cabinet.');
      }
      if (await MaintenanceInvite.exists({ fromUserId: recipient._id, status: 'pending' })) {
        throw new Error('That person already has an invite.');
      }
    }

    let invite;
    try {
      invite = await MaintenanceInvite.create({
        fromUserId: sender._id,
        toEmail,
        status: 'pending',
      });
    } catch (err) {
      if (isDuplicateKey(err)) throw new Error('That person already has an invite.');
      throw err;
    }

    try {
      await sendMaintenanceInviteEmail({
        to: toEmail,
        fromName: sender.name?.trim() || sender.email,
      });
    } catch {
      await MaintenanceInvite.deleteOne({ _id: invite._id }).catch(() => {});
      throw new Error('The invite email could not be sent.');
    }

    return presentInvite(invite, sender, false);
  },

  async cancelMaintenanceInvite(_, __, { orgId }) {
    const res = await MaintenanceInvite.deleteOne({ fromUserId: orgId, status: 'pending' });
    return res.deletedCount === 1;
  },

  async declineMaintenanceInvite(_, __, { orgId }) {
    const user = await loadUser(orgId);
    const res = await MaintenanceInvite.deleteOne({ toEmail: user.email, status: 'pending' });
    return res.deletedCount === 1;
  },

  async acceptMaintenanceInvite(_, { choice }, { orgId }) {
    const selected = assertChoice(choice);
    const recipient = await loadUser(orgId);
    const invite = await MaintenanceInvite.findOne({
      toEmail: recipient.email,
      status: 'pending',
    });
    if (!invite) throw new Error('There is no invite to accept.');
    if (String(invite.fromUserId) === String(recipient._id)) {
      throw new Error('That invite is no longer available.');
    }
    if (await senderHasHousehold(recipient._id)) {
      throw new Error('You are already sharing a cabinet.');
    }
    if (await MaintenanceInvite.exists({ fromUserId: recipient._id, status: 'pending' })) {
      throw new Error('Cancel the invite you sent first.');
    }

    const sender = await User.findById(invite.fromUserId).select('_id').lean();
    if (!sender || (await senderHasHousehold(sender._id))) {
      await MaintenanceInvite.deleteOne({ _id: invite._id });
      throw new Error('That invite is no longer available.');
    }

    const householdId = new Types.ObjectId();
    try {
      await withTransaction(async (session) => {
        const stillPending = await MaintenanceInvite.findOne({
          _id: invite._id,
          status: 'pending',
        }).session(session);
        if (!stillPending) throw new Error('There is no invite to accept.');

        const hasCabinet = await userHasCabinet(recipient._id, session);
        if (selected === 'JOIN' && hasCabinet) {
          throw new Error('Your cabinet has places. Merge or delete it.');
        }

        if (selected === 'DELETE') {
          await wipeMaintenance(recipient._id, session);
        } else if (selected === 'JOIN') {
          await wipeMaintenance(recipient._id, session);
        }

        await Household.create(
          [{ _id: householdId, memberIds: [sender._id, recipient._id] }],
          { session }
        );
        await retagMaintenance(sender._id, householdId, session);
        if (selected === 'MERGE') {
          await retagMaintenance(recipient._id, householdId, session);
        }
        await MaintenanceInvite.deleteOne({ _id: invite._id }).session(session);
      });
    } catch (err) {
      if (isDuplicateKey(err)) throw new Error('Maintenance is already shared.');
      throw err;
    }

    return true;
  },

  async stopSharingMaintenance(_, __, { orgId }) {
    const household = await Household.findOne({ memberIds: orgId }).lean();
    if (!household) throw new Error('Maintenance is not shared.');

    await withTransaction(async (session) => {
      const current = await Household.findOne({ _id: household._id }).session(session).lean();
      if (!current) throw new Error('Maintenance is not shared.');
      await splitCabinet(current._id, current.memberIds, session);
      await Household.deleteOne({ _id: current._id }).session(session);
    });

    return true;
  },
};

export default { Query, Mutation };
