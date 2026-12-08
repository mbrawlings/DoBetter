import { gql } from '@apollo/client';

export const LOGIN_MUTATION = gql`
  mutation Login($email: String!, $password: String!) {
    login(email: $email, password: $password) {
      token
      user {
        id
        email
        name
        emailVerified
      }
    }
  }
`;

export const SIGNUP_MUTATION = gql`
  mutation Signup($email: String!, $password: String!, $name: String) {
    signup(email: $email, password: $password, name: $name) {
      email
    }
  }
`;

export const VERIFY_EMAIL_MUTATION = gql`
  mutation VerifyEmail($email: String!, $code: String!) {
    verifyEmail(email: $email, code: $code) {
      token
      user {
        id
        email
        name
        emailVerified
      }
    }
  }
`;

export const RESEND_VERIFICATION_MUTATION = gql`
  mutation ResendVerificationEmail($email: String!) {
    resendVerificationEmail(email: $email)
  }
`;

export const UPDATE_ME_MUTATION = gql`
  mutation UpdateMe($name: String) {
    updateMe(name: $name) {
      id
      email
      name
      emailVerified
    }
  }
`;

export const CHANGE_PASSWORD_MUTATION = gql`
  mutation ChangePassword($currentPassword: String!, $newPassword: String!) {
    changePassword(currentPassword: $currentPassword, newPassword: $newPassword)
  }
`;

export const ME_QUERY = gql`
  query Me {
    me {
      id
      email
      name
      emailVerified
    }
  }
`;

export const WEB_PUSH_PUBLIC_KEY_QUERY = gql`
  query WebPushPublicKey {
    webPushPublicKey
  }
`;

export const SAVE_WEB_PUSH_SUBSCRIPTION = gql`
  mutation SaveWebPushSubscription(
    $subscription: PushSubscriptionInput!
    $settings: NotificationSettingsInput!
  ) {
    saveWebPushSubscription(subscription: $subscription, settings: $settings)
  }
`;

export const REMOVE_WEB_PUSH_SUBSCRIPTION = gql`
  mutation RemoveWebPushSubscription($endpoint: String!) {
    removeWebPushSubscription(endpoint: $endpoint)
  }
`;

export const UPDATE_NOTIFICATION_SETTINGS = gql`
  mutation UpdateNotificationSettings($settings: NotificationSettingsInput!) {
    updateNotificationSettings(settings: $settings)
  }
`;

export const PERSONS_QUERY = gql`
  query Persons($filter: PersonFilterInput) {
    persons(filter: $filter) {
      id
      firstName
      lastName
      relationship
      city
      tags
      contactIds
      birthDate
      anniversaryDate
      upcomingEvents { title date endDate startsAt notes }
      createdAt
      updatedAt
    }
  }
`;

export const PERSON_TAGS_QUERY = gql`
  query PersonTags {
    personTags
  }
`;

export const IMPORT_CONTACTS_MUTATION = gql`
  mutation ImportContacts($contacts: [ImportContactInput!]!) {
    importContacts(contacts: $contacts) {
      createdCount
      skippedCount
      created {
        id
        firstName
        lastName
      }
    }
  }
`;

export const CREATE_PERSON_MUTATION = gql`
  mutation CreatePerson($input: PersonInput!) {
    createPerson(input: $input) {
      id
      firstName
      lastName
    }
  }
`;

export const CREATE_GIFT_IDEA_MUTATION = gql`
  mutation CreateGiftIdea($input: GiftIdeaInput!) {
    createGiftIdea(input: $input) { id }
  }
`;

export const CREATE_INTERACTION_MUTATION = gql`
  mutation CreateInteraction($input: InteractionInput!) {
    createInteraction(input: $input) { id }
  }
`;

export const GET_PERSON_QUERY = gql`
  query Person($id: ID!) {
    person(id: $id) {
      id
      firstName
      lastName
      birthDate
      anniversaryDate
      relationship
      background
      city
      employer
      workRole
      interests
      tags
      currentEvents
      upcomingEvents { title date endDate startsAt notes }
    }
  }
`;

export const UPDATE_PERSON_MUTATION = gql`
  mutation UpdatePerson($id: ID!, $input: PersonInput!) {
    updatePerson(id: $id, input: $input) {
      id
      firstName
      lastName
    }
  }
`;

export const DELETE_PERSON_MUTATION = gql`
  mutation DeletePerson($id: ID!) { deletePerson(id: $id) }
`;

export const GIFT_IDEAS_QUERY = gql`
  query GiftIdeas($personId: ID!) { giftIdeas(personId: $personId) { id title notes occasion status priority createdAt } }
`;

export const INTERACTIONS_QUERY = gql`
  query Interactions($personId: ID!) { interactions(personId: $personId) { id date channel location summary } }
`;

export const UPDATE_GIFT_IDEA_MUTATION = gql`
  mutation UpdateGiftIdea($id: ID!, $input: GiftIdeaUpdateInput!) { updateGiftIdea(id: $id, input: $input) { id } }
`;

export const DELETE_GIFT_IDEA_MUTATION = gql`
  mutation DeleteGiftIdea($id: ID!) { deleteGiftIdea(id: $id) }
`;

export const UPDATE_INTERACTION_MUTATION = gql`
  mutation UpdateInteraction($id: ID!, $input: InteractionUpdateInput!) { updateInteraction(id: $id, input: $input) { id } }
`;

export const DELETE_INTERACTION_MUTATION = gql`
  mutation DeleteInteraction($id: ID!) { deleteInteraction(id: $id) }
`;

export const ASSETS_QUERY = gql`
  query Assets {
    assets {
      id
      name
      realm
      parentId
      note
      favorite
    }
  }
`;

export const ASSET_QUERY = gql`
  query Asset($id: ID!) {
    asset(id: $id) {
      id
      name
      realm
      parentId
      note
      favorite
    }
  }
`;

export const CREATE_ASSET_MUTATION = gql`
  mutation CreateAsset($input: AssetInput!) {
    createAsset(input: $input) {
      id
      name
      realm
      parentId
      note
      favorite
    }
  }
`;

export const UPDATE_ASSET_MUTATION = gql`
  mutation UpdateAsset($id: ID!, $input: AssetUpdateInput!) {
    updateAsset(id: $id, input: $input) {
      id
      name
      realm
      parentId
      note
      favorite
    }
  }
`;

export const DELETE_ASSET_MUTATION = gql`
  mutation DeleteAsset($id: ID!) {
    deleteAsset(id: $id)
  }
`;

export const PROCEDURES_QUERY = gql`
  query Procedures($assetIds: [ID!]!) {
    proceduresForAssets(assetIds: $assetIds) {
      id
      assetId
      title
    }
  }
`;

export const PROCEDURE_QUERY = gql`
  query Procedure($id: ID!) {
    procedure(id: $id) {
      id
      assetId
      title
      steps
      parts { name quantity }
      tools
      specs { label value }
    }
  }
`;

export const CREATE_PROCEDURE_MUTATION = gql`
  mutation CreateProcedure($input: ProcedureInput!) {
    createProcedure(input: $input) {
      id
      title
    }
  }
`;

export const UPDATE_PROCEDURE_MUTATION = gql`
  mutation UpdateProcedure($id: ID!, $input: ProcedureUpdateInput!) {
    updateProcedure(id: $id, input: $input) {
      id
      title
      steps
      parts { name quantity }
      tools
      specs { label value }
    }
  }
`;

export const DELETE_PROCEDURE_MUTATION = gql`
  mutation DeleteProcedure($id: ID!) {
    deleteProcedure(id: $id)
  }
`;

const LOG_LIST_FIELDS = `
  id
  assetId
  procedureId
  date
  cost
  note
  meter { unit value }
  title
`;

export const PROCEDURE_LOGS_QUERY = gql`
  query ProcedureLogs($procedureId: ID!) {
    logs(procedureId: $procedureId) {
      ${LOG_LIST_FIELDS}
    }
  }
`;

export const ASSET_LOGS_QUERY = gql`
  query AssetLogs($assetIds: [ID!]!) {
    logsForAssets(assetIds: $assetIds) {
      ${LOG_LIST_FIELDS}
    }
  }
`;

export const LOG_QUERY = gql`
  query Log($id: ID!) {
    log(id: $id) {
      ${LOG_LIST_FIELDS}
      steps
      parts { name quantity }
      tools
      specs { label value }
    }
  }
`;

export const CREATE_LOG_MUTATION = gql`
  mutation CreateLog($input: LogInput!) {
    createLog(input: $input) { id }
  }
`;

export const UPDATE_LOG_MUTATION = gql`
  mutation UpdateLog($id: ID!, $input: LogUpdateInput!) {
    updateLog(id: $id, input: $input) { id }
  }
`;

export const DELETE_LOG_MUTATION = gql`
  mutation DeleteLog($id: ID!) {
    deleteLog(id: $id)
  }
`;

export const MAINTENANCE_SHARE_QUERY = gql`
  query MaintenanceShare {
    maintenanceShare {
      member { id name email }
      outgoingInvite { id email fromName fromEmail hasCabinet }
      incomingInvite { id email fromName fromEmail hasCabinet }
    }
  }
`;

export const INVITE_MAINTENANCE_MUTATION = gql`
  mutation InviteMaintenance($email: String!) {
    inviteMaintenance(email: $email) { id email }
  }
`;

export const CANCEL_MAINTENANCE_INVITE_MUTATION = gql`
  mutation CancelMaintenanceInvite {
    cancelMaintenanceInvite
  }
`;

export const DECLINE_MAINTENANCE_INVITE_MUTATION = gql`
  mutation DeclineMaintenanceInvite {
    declineMaintenanceInvite
  }
`;

export const ACCEPT_MAINTENANCE_INVITE_MUTATION = gql`
  mutation AcceptMaintenanceInvite($choice: MaintenanceAcceptChoice!) {
    acceptMaintenanceInvite(choice: $choice)
  }
`;

export const STOP_SHARING_MAINTENANCE_MUTATION = gql`
  mutation StopSharingMaintenance {
    stopSharingMaintenance
  }
`;


