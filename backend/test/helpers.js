import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { ApolloServer } from '@apollo/server';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import Asset from '../db/models/asset.js';
import Household from '../db/models/household.js';
import Log from '../db/models/log.js';
import MaintenanceInvite from '../db/models/maintenanceInvite.js';
import Person from '../db/models/person.js';
import Procedure from '../db/models/procedure.js';
import User from '../db/models/User.js';
import resolvers from '../schemas/resolvers.js';
import typeDefs from '../schemas/typeDefs.js';
import { resolveMaintenanceOrgId } from '../utils/maintenanceScope.js';

// Invite mail goes through Resend, which calls the global fetch. Tests replace
// fetch, so these values never reach a real account.
process.env.RESEND_API_KEY = 're_test_key';
process.env.RESEND_FROM_EMAIL = 'DoBetter <test@example.com>';

const MODELS = [Asset, Household, Log, MaintenanceInvite, Person, Procedure, User];

let replSet;
let server;

export async function startTestServer() {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(replSet.getUri());
  for (const model of MODELS) {
    await model.init();
  }
  server = new ApolloServer({ typeDefs, resolvers });
  await server.start();
}

export async function stopTestServer() {
  await server?.stop();
  await mongoose.disconnect();
  await replSet?.stop();
}

export async function clearDatabase() {
  await Promise.all(MODELS.map((model) => model.deleteMany({})));
}

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function emailWorks() {
  mock.restoreAll();
  return mock.method(globalThis, 'fetch', async () => jsonResponse(200, { id: 'email_test' }));
}

export function emailFails() {
  mock.restoreAll();
  mock.method(console, 'error', () => {});
  return mock.method(globalThis, 'fetch', async () =>
    jsonResponse(422, { name: 'validation_error', message: 'Invalid recipient' })
  );
}

export async function createUser(email, name) {
  const user = await User.create({
    email,
    name,
    password: 'password123',
    emailVerifiedAt: new Date(),
  });
  return user.toObject();
}

async function execute(user, query, variables) {
  const orgId = String(user._id);
  const contextValue = { orgId, maintenanceOrgId: await resolveMaintenanceOrgId(orgId) };
  const response = await server.executeOperation({ query, variables }, { contextValue });
  assert.equal(response.body.kind, 'single');
  return response.body.singleResult;
}

export async function ok(user, query, variables) {
  const result = await execute(user, query, variables);
  if (result.errors?.length) {
    throw new Error(result.errors.map((error) => error.message).join('; '));
  }
  return result.data;
}

export async function fails(user, query, variables) {
  const result = await execute(user, query, variables);
  assert.ok(result.errors?.length, 'Expected the operation to fail.');
  return result.errors[0].message;
}

// A place, a component under it, a procedure on the component, and one log.
export async function seedCabinet(owner) {
  const orgId = owner._id;
  const place = await Asset.create({ orgId, name: 'Cabin', realm: 'home' });
  const furnace = await Asset.create({
    orgId,
    name: 'Furnace',
    realm: 'home',
    parentId: place._id,
    note: 'Basement',
    favorite: true,
  });
  const procedure = await Procedure.create({
    orgId,
    assetId: furnace._id,
    title: 'Change filter',
    steps: ['Turn off power', 'Swap filter'],
    parts: [{ name: 'Filter', quantity: '1' }],
    tools: ['Screwdriver'],
    specs: [{ label: 'Size', value: '16x25x1' }],
  });
  const log = await Log.create({
    orgId,
    procedureId: procedure._id,
    assetId: furnace._id,
    date: '2026-11-01',
    cost: 24.5,
    note: 'Dusty',
    meter: { unit: 'hours', value: 120 },
    title: procedure.title,
    steps: procedure.steps,
    parts: [{ name: 'Filter', quantity: '1' }],
    tools: procedure.tools,
    specs: [{ label: 'Size', value: '16x25x1' }],
  });
  return {
    placeId: String(place._id),
    furnaceId: String(furnace._id),
    procedureId: String(procedure._id),
    logId: String(log._id),
  };
}

export const ASSETS = `query { assets { id name realm parentId note favorite } }`;
export const ASSET = `query ($id: ID!) { asset(id: $id) { id name } }`;
export const CREATE_ASSET = `mutation ($input: AssetInput!) { createAsset(input: $input) { id name } }`;
export const UPDATE_ASSET = `mutation ($id: ID!, $input: AssetUpdateInput!) { updateAsset(id: $id, input: $input) { id name } }`;
export const PROCEDURES = `query ($assetIds: [ID!]!) { proceduresForAssets(assetIds: $assetIds) { id assetId title } }`;
export const LOGS = `query ($assetIds: [ID!]!) { logsForAssets(assetIds: $assetIds) { id assetId procedureId date title note } }`;
export const CREATE_LOG = `mutation ($input: LogInput!) { createLog(input: $input) { id } }`;
export const DELETE_LOG = `mutation ($id: ID!) { deleteLog(id: $id) }`;
export const PERSONS = `query { persons { id firstName } }`;
export const SHARE = `query {
  maintenanceShare {
    member { id email }
    outgoingInvite { email }
    incomingInvite { email hasCabinet }
  }
}`;
export const INVITE = `mutation ($email: String!) { inviteMaintenance(email: $email) { id email } }`;
export const ACCEPT = `mutation ($choice: MaintenanceAcceptChoice!) { acceptMaintenanceInvite(choice: $choice) }`;
export const STOP = `mutation { stopSharingMaintenance }`;

export async function cabinet(user) {
  const { assets } = await ok(user, ASSETS);
  const assetIds = assets.map((asset) => asset.id);
  const { proceduresForAssets } = await ok(user, PROCEDURES, { assetIds });
  const { logsForAssets } = await ok(user, LOGS, { assetIds });
  return { assets, procedures: proceduresForAssets, logs: logsForAssets };
}

export async function share(sender, recipient, choice) {
  await ok(sender, INVITE, { email: recipient.email });
  await ok(recipient, ACCEPT, { choice });
  const household = await Household.findOne({ memberIds: sender._id }).lean();
  assert.ok(household, 'Expected a household after accepting.');
  return household._id;
}
