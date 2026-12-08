export default `#graphql
  enum MaintenanceAcceptChoice {
    JOIN
    MERGE
    DELETE
  }

  type MaintenanceMember {
    id: ID!
    name: String
    email: String!
  }

  type MaintenanceInvite {
    id: ID!
    email: String!
    fromName: String
    fromEmail: String!
    hasCabinet: Boolean!
  }

  type MaintenanceShare {
    member: MaintenanceMember
    outgoingInvite: MaintenanceInvite
    incomingInvite: MaintenanceInvite
  }

  extend type Query {
    maintenanceShare: MaintenanceShare!
  }

  extend type Mutation {
    inviteMaintenance(email: String!): MaintenanceInvite!
    cancelMaintenanceInvite: Boolean!
    declineMaintenanceInvite: Boolean!
    acceptMaintenanceInvite(choice: MaintenanceAcceptChoice!): Boolean!
    stopSharingMaintenance: Boolean!
  }
`;
