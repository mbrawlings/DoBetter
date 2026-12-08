import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import Asset from '../db/models/asset.js';
import Household from '../db/models/household.js';
import Log from '../db/models/log.js';
import MaintenanceInvite from '../db/models/maintenanceInvite.js';
import Person from '../db/models/person.js';
import Procedure from '../db/models/procedure.js';
import {
  ACCEPT,
  ASSET,
  CREATE_ASSET,
  CREATE_LOG,
  DELETE_LOG,
  INVITE,
  PERSONS,
  SHARE,
  STOP,
  UPDATE_ASSET,
  cabinet,
  clearDatabase,
  createUser,
  emailFails,
  emailWorks,
  fails,
  ok,
  seedCabinet,
  share,
  startTestServer,
  stopTestServer,
} from './helpers.js';

function ids(rows) {
  return rows.map((row) => row.id).sort();
}

let matt;
let wife;
let neighbor;

before(startTestServer, { timeout: 120_000 });
after(stopTestServer);

beforeEach(async () => {
  await clearDatabase();
  emailWorks();
  matt = await createUser('matt@example.com', 'Matt');
  wife = await createUser('wife@example.com', 'Sam');
  neighbor = await createUser('neighbor@example.com', 'Lee');
});

afterEach(() => {
  mock.restoreAll();
});

describe('invite rules', () => {
  it('sends one email to the invited address', async () => {
    const fetchMock = emailWorks();
    await ok(matt, INVITE, { email: ' Wife@Example.com ' });

    assert.equal(fetchMock.mock.callCount(), 1);
    const [, request] = fetchMock.mock.calls[0].arguments;
    assert.deepEqual(JSON.parse(request.body).to, ['wife@example.com']);

    const { maintenanceShare } = await ok(wife, SHARE);
    assert.equal(maintenanceShare.incomingInvite.email, 'wife@example.com');
  });

  it('rejects inviting yourself', async () => {
    const message = await fails(matt, INVITE, { email: matt.email });
    assert.match(message, /yourself/);
    assert.equal(await MaintenanceInvite.countDocuments(), 0);
  });

  it('rejects a second invite while one is pending', async () => {
    await ok(matt, INVITE, { email: wife.email });
    const message = await fails(matt, INVITE, { email: neighbor.email });
    assert.match(message, /already sent/);
    assert.equal(await MaintenanceInvite.countDocuments(), 1);
  });

  it('rejects inviting someone who already shares', async () => {
    await share(matt, wife, 'JOIN');
    const message = await fails(neighbor, INVITE, { email: wife.email });
    assert.match(message, /already sharing/);
    assert.equal(await MaintenanceInvite.countDocuments(), 0);
  });

  it('removes the invite when the email fails', async () => {
    emailFails();
    const message = await fails(matt, INVITE, { email: wife.email });
    assert.match(message, /could not be sent/);
    assert.equal(await MaintenanceInvite.countDocuments(), 0);

    emailWorks();
    await ok(matt, INVITE, { email: wife.email });
    assert.equal(await MaintenanceInvite.countDocuments(), 1);
  });
});

describe('accept', () => {
  it('refuses join when the recipient already has records', async () => {
    await seedCabinet(matt);
    const hers = await seedCabinet(wife);
    await ok(matt, INVITE, { email: wife.email });

    const { maintenanceShare } = await ok(wife, SHARE);
    assert.equal(maintenanceShare.incomingInvite.hasCabinet, true);

    const message = await fails(wife, ACCEPT, { choice: 'JOIN' });
    assert.match(message, /Merge or delete/);
    assert.equal(await Household.countDocuments(), 0);
    assert.equal(await MaintenanceInvite.countDocuments(), 1);
    assert.deepEqual(ids((await cabinet(wife)).assets), [hers.placeId, hers.furnaceId].sort());
  });

  it('join shares the sender cabinet when the recipient has none', async () => {
    const his = await seedCabinet(matt);
    const householdId = await share(matt, wife, 'JOIN');

    for (const member of [matt, wife]) {
      const view = await cabinet(member);
      assert.deepEqual(ids(view.assets), [his.placeId, his.furnaceId].sort());
      assert.deepEqual(ids(view.procedures), [his.procedureId]);
      assert.deepEqual(ids(view.logs), [his.logId]);
    }
    assert.equal(await Asset.countDocuments({ orgId: householdId }), 2);
    assert.equal(await Asset.countDocuments({ orgId: matt._id }), 0);
    assert.equal(await MaintenanceInvite.countDocuments(), 0);

    const { maintenanceShare } = await ok(wife, SHARE);
    assert.equal(maintenanceShare.member.email, matt.email);
  });

  it('merge keeps both cabinets with their links intact', async () => {
    const his = await seedCabinet(matt);
    const hers = await seedCabinet(wife);
    await share(matt, wife, 'MERGE');

    const view = await cabinet(matt);
    assert.equal(view.assets.filter((asset) => asset.name === 'Furnace').length, 2);
    for (const seeded of [his, hers]) {
      const furnace = view.assets.find((asset) => asset.id === seeded.furnaceId);
      assert.equal(furnace.parentId, seeded.placeId);
      const procedure = view.procedures.find((row) => row.id === seeded.procedureId);
      assert.equal(procedure.assetId, seeded.furnaceId);
      const log = view.logs.find((row) => row.id === seeded.logId);
      assert.equal(log.procedureId, seeded.procedureId);
      assert.equal(log.assetId, seeded.furnaceId);
    }
    assert.deepEqual(ids((await cabinet(wife)).assets), ids(view.assets));
  });

  it('delete removes only the recipient records', async () => {
    const his = await seedCabinet(matt);
    const hers = await seedCabinet(wife);
    const theirs = await seedCabinet(neighbor);
    const householdId = await share(matt, wife, 'DELETE');

    assert.equal(await Asset.exists({ _id: hers.placeId }), null);
    assert.equal(await Asset.exists({ _id: hers.furnaceId }), null);
    assert.equal(await Procedure.exists({ _id: hers.procedureId }), null);
    assert.equal(await Log.exists({ _id: hers.logId }), null);

    assert.equal(await Asset.countDocuments({ orgId: householdId }), 2);
    assert.deepEqual(ids((await cabinet(wife)).assets), [his.placeId, his.furnaceId].sort());
    assert.deepEqual(ids((await cabinet(neighbor)).assets), [theirs.placeId, theirs.furnaceId].sort());
  });
});

describe('scoping', () => {
  it('lets both members read and write the household cabinet', async () => {
    const his = await seedCabinet(matt);
    await share(matt, wife, 'JOIN');

    const { createAsset } = await ok(wife, CREATE_ASSET, {
      input: { name: 'Truck', realm: 'vehicle' },
    });
    assert.ok((await cabinet(matt)).assets.some((asset) => asset.id === createAsset.id));

    const { createLog } = await ok(matt, CREATE_LOG, {
      input: { procedureId: his.procedureId, date: '2026-12-01', note: 'New filter' },
    });
    assert.ok((await cabinet(wife)).logs.some((log) => log.id === createLog.id));
  });

  it('keeps a non-member out of the household cabinet', async () => {
    const his = await seedCabinet(matt);
    await share(matt, wife, 'JOIN');

    const { asset } = await ok(neighbor, ASSET, { id: his.furnaceId });
    assert.equal(asset, null);

    const message = await fails(neighbor, UPDATE_ASSET, {
      id: his.furnaceId,
      input: { name: 'Mine now' },
    });
    assert.match(message, /Asset not found/);
    assert.equal((await Asset.findById(his.furnaceId).lean()).name, 'Furnace');
    assert.deepEqual((await cabinet(neighbor)).assets, []);
  });

  it('never shares People lists', async () => {
    await Person.create({ orgId: matt._id, firstName: 'Alex', lastName: 'Friend' });
    await Person.create({ orgId: wife._id, firstName: 'Jordan', lastName: 'Friend' });
    const householdId = await share(matt, wife, 'JOIN');

    assert.deepEqual((await ok(matt, PERSONS)).persons.map((person) => person.firstName), ['Alex']);
    assert.deepEqual((await ok(wife, PERSONS)).persons.map((person) => person.firstName), ['Jordan']);
    assert.equal(await Person.countDocuments({ orgId: householdId }), 0);
  });
});

describe('stop sharing', () => {
  it('gives each account a full copy with links remapped', async () => {
    const his = await seedCabinet(matt);
    const householdId = await share(matt, wife, 'JOIN');
    await ok(wife, STOP);

    assert.equal(await Household.countDocuments(), 0);
    assert.equal(await Asset.countDocuments({ orgId: householdId }), 0);
    assert.equal(await Procedure.countDocuments({ orgId: householdId }), 0);
    assert.equal(await Log.countDocuments({ orgId: householdId }), 0);

    const furnaceIds = new Set();
    for (const member of [matt, wife]) {
      assert.equal(await Asset.countDocuments({ orgId: member._id }), 2);
      const place = await Asset.findOne({ orgId: member._id, name: 'Cabin' }).lean();
      const furnace = await Asset.findOne({ orgId: member._id, name: 'Furnace' }).lean();
      const procedure = await Procedure.findOne({ orgId: member._id }).lean();
      const log = await Log.findOne({ orgId: member._id }).lean();

      assert.equal(String(furnace.parentId), String(place._id));
      assert.equal(furnace.note, 'Basement');
      assert.equal(furnace.favorite, true);
      assert.equal(String(procedure.assetId), String(furnace._id));
      assert.deepEqual(procedure.steps, ['Turn off power', 'Swap filter']);
      assert.deepEqual(procedure.parts, [{ name: 'Filter', quantity: '1' }]);
      assert.equal(String(log.procedureId), String(procedure._id));
      assert.equal(String(log.assetId), String(furnace._id));
      assert.equal(log.date, '2026-11-01');
      assert.equal(log.cost, 24.5);
      assert.equal(log.note, 'Dusty');
      assert.deepEqual(log.meter, { unit: 'hours', value: 120 });
      assert.equal(log.title, 'Change filter');
      assert.deepEqual(log.specs, [{ label: 'Size', value: '16x25x1' }]);

      assert.notEqual(String(furnace._id), his.furnaceId);
      furnaceIds.add(String(furnace._id));
    }
    assert.equal(furnaceIds.size, 2);

    const { maintenanceShare } = await ok(matt, SHARE);
    assert.equal(maintenanceShare.member, null);
  });

  it('keeps later edits on the account that made them', async () => {
    await seedCabinet(matt);
    await share(matt, wife, 'JOIN');
    await ok(matt, STOP);

    const mine = await cabinet(matt);
    const hers = await cabinet(wife);
    const myFurnace = mine.assets.find((asset) => asset.name === 'Furnace');
    await ok(matt, UPDATE_ASSET, { id: myFurnace.id, input: { name: 'Old furnace' } });
    await ok(matt, DELETE_LOG, { id: mine.logs[0].id });

    const herView = await cabinet(wife);
    assert.deepEqual(herView.assets.map((asset) => asset.name).sort(), ['Cabin', 'Furnace']);
    assert.deepEqual(ids(herView.logs), ids(hers.logs));

    const message = await fails(wife, UPDATE_ASSET, { id: myFurnace.id, input: { name: 'Hers' } });
    assert.match(message, /Asset not found/);
  });

  it('leaves the shared cabinet unchanged if the copy fails', async () => {
    const his = await seedCabinet(matt);
    const householdId = await share(matt, wife, 'JOIN');

    mock.method(Log, 'insertMany', async () => {
      throw new Error('Copy failed');
    });
    const message = await fails(wife, STOP);
    assert.match(message, /Copy failed/);
    mock.restoreAll();

    assert.equal(await Household.countDocuments({ _id: householdId }), 1);
    assert.equal(await Asset.countDocuments({ orgId: householdId }), 2);
    assert.equal(await Procedure.countDocuments({ orgId: householdId }), 1);
    assert.equal(await Log.countDocuments({ orgId: householdId }), 1);
    for (const member of [matt, wife]) {
      assert.equal(await Asset.countDocuments({ orgId: member._id }), 0);
      assert.equal(await Procedure.countDocuments({ orgId: member._id }), 0);
      assert.deepEqual(ids((await cabinet(member)).assets), [his.placeId, his.furnaceId].sort());
    }
  });
});
