import mongoose from 'mongoose';
import Asset from '../db/models/asset.js';
import Procedure from '../db/models/procedure.js';
import Log from '../db/models/log.js';

const { Types } = mongoose;

export async function withTransaction(work) {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(work);
  } finally {
    await session.endSession();
  }
}

async function retag(fromId, toId, session) {
  const options = { session };
  await Asset.updateMany({ orgId: fromId }, { $set: { orgId: toId } }, options);
  await Procedure.updateMany({ orgId: fromId }, { $set: { orgId: toId } }, options);
  await Log.updateMany({ orgId: fromId }, { $set: { orgId: toId } }, options);
}

export async function wipeMaintenance(userId, session) {
  const options = { session };
  await Log.deleteMany({ orgId: userId }, options);
  await Procedure.deleteMany({ orgId: userId }, options);
  await Asset.deleteMany({ orgId: userId }, options);
}

export async function retagMaintenance(fromId, toId, session) {
  await retag(fromId, toId, session);
}

function mappedId(map, id, label) {
  const next = map.get(String(id));
  if (!next) throw new Error(`Missing ${label} while copying the cabinet.`);
  return next;
}

function copyParts(parts) {
  return (parts ?? []).map((part) => (
    part.quantity ? { name: part.name, quantity: part.quantity } : { name: part.name }
  ));
}

function copySpecs(specs) {
  return (specs ?? []).map((spec) => ({ label: spec.label, value: spec.value }));
}

async function copyCabinet({ assets, procedures, logs, memberId, session }) {
  const assetIds = new Map(assets.map((asset) => [String(asset._id), new Types.ObjectId()]));
  const procedureIds = new Map(
    procedures.map((procedure) => [String(procedure._id), new Types.ObjectId()])
  );

  if (assets.length) {
    await Asset.insertMany(
      assets.map((asset) => {
        const doc = {
          _id: assetIds.get(String(asset._id)),
          orgId: memberId,
          name: asset.name,
          realm: asset.realm,
          parentId: asset.parentId ? mappedId(assetIds, asset.parentId, 'parent') : null,
          favorite: Boolean(asset.favorite),
        };
        if (asset.note) doc.note = asset.note;
        return doc;
      }),
      { session }
    );
  }

  if (procedures.length) {
    await Procedure.insertMany(
      procedures.map((procedure) => ({
        _id: procedureIds.get(String(procedure._id)),
        orgId: memberId,
        assetId: mappedId(assetIds, procedure.assetId, 'asset'),
        title: procedure.title,
        steps: procedure.steps ?? [],
        parts: copyParts(procedure.parts),
        tools: procedure.tools ?? [],
        specs: copySpecs(procedure.specs),
      })),
      { session }
    );
  }

  if (logs.length) {
    await Log.insertMany(
      logs.map((log) => {
        const doc = {
          orgId: memberId,
          procedureId: mappedId(procedureIds, log.procedureId, 'procedure'),
          assetId: mappedId(assetIds, log.assetId, 'asset'),
          date: log.date,
          title: log.title,
          steps: log.steps ?? [],
          parts: copyParts(log.parts),
          tools: log.tools ?? [],
          specs: copySpecs(log.specs),
        };
        if (log.cost != null) doc.cost = log.cost;
        if (log.note) doc.note = log.note;
        if (log.meter?.unit && log.meter.value != null) {
          doc.meter = { unit: log.meter.unit, value: log.meter.value };
        }
        return doc;
      }),
      { session }
    );
  }
}

export async function splitCabinet(householdId, memberIds, session) {
  const assets = await Asset.find({ orgId: householdId }).session(session).lean();
  const procedures = await Procedure.find({ orgId: householdId }).session(session).lean();
  const logs = await Log.find({ orgId: householdId }).session(session).lean();

  for (const memberId of memberIds) {
    await copyCabinet({ assets, procedures, logs, memberId, session });
  }

  const options = { session };
  await Log.deleteMany({ orgId: householdId }, options);
  await Procedure.deleteMany({ orgId: householdId }, options);
  await Asset.deleteMany({ orgId: householdId }, options);
}
