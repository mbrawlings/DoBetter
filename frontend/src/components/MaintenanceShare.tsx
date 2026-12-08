import * as React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useMutation, useQuery } from '@apollo/client';
import { Text } from 'react-native-paper';
import ConfirmSheet from './modals/ConfirmSheet';
import FormModal from './modals/FormModal';
import { FieldGroup, FieldRow, NavIconAction, PrimaryButton } from './ui';
import {
  ACCEPT_MAINTENANCE_INVITE_MUTATION,
  CANCEL_MAINTENANCE_INVITE_MUTATION,
  DECLINE_MAINTENANCE_INVITE_MUTATION,
  INVITE_MAINTENANCE_MUTATION,
  MAINTENANCE_SHARE_QUERY,
  STOP_SHARING_MAINTENANCE_MUTATION,
} from '../graphql/operations';
import { colorsLight, fontFamily } from '../theme/theme';

export type MaintenanceMember = {
  id: string;
  name?: string | null;
  email: string;
};

export type MaintenanceInvite = {
  id: string;
  email: string;
  fromName?: string | null;
  fromEmail: string;
  hasCabinet: boolean;
};

type ShareData = {
  maintenanceShare?: {
    member?: MaintenanceMember | null;
    outgoingInvite?: MaintenanceInvite | null;
    incomingInvite?: MaintenanceInvite | null;
  } | null;
};

const SHARE_REFETCH = ['MaintenanceShare'];
const CABINET_REFETCH = ['MaintenanceShare', 'Assets'];

function errorText(err: unknown, fallback: string) {
  return err instanceof Error && err.message ? err.message : fallback;
}

function personLabel(member: MaintenanceMember) {
  return member.name?.trim() || member.email;
}

export function useCabinetShare() {
  const { data, loading, error, refetch } = useQuery<ShareData>(MAINTENANCE_SHARE_QUERY, {
    fetchPolicy: 'cache-and-network',
  });
  const share = data?.maintenanceShare;
  const member = share?.member ?? null;
  const outgoing = share?.outgoingInvite ?? null;
  const incoming = member ? null : (share?.incomingInvite ?? null);

  const [open, setOpen] = React.useState(false);
  const [email, setEmail] = React.useState('');
  const [formError, setFormError] = React.useState<string | null>(null);
  const [stopOpen, setStopOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);

  const [inviteMaintenance] = useMutation(INVITE_MAINTENANCE_MUTATION);
  const [cancelInvite] = useMutation(CANCEL_MAINTENANCE_INVITE_MUTATION);
  const [declineInvite] = useMutation(DECLINE_MAINTENANCE_INVITE_MUTATION);
  const [acceptInvite] = useMutation(ACCEPT_MAINTENANCE_INVITE_MUTATION);
  const [stopSharing] = useMutation(STOP_SHARING_MAINTENANCE_MUTATION);

  const run = React.useCallback(async (work: () => Promise<unknown>, fallback: string) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setFormError(null);
    setBusy(true);
    try {
      await work();
      return true;
    } catch (err) {
      setFormError(errorText(err, fallback));
      throw err;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  const openSheet = React.useCallback(() => {
    setFormError(null);
    setEmail('');
    setOpen(true);
  }, []);

  const onInvite = React.useCallback(async () => {
    const sent = await run(
      () =>
        inviteMaintenance({
          variables: { email: email.trim() },
          refetchQueries: SHARE_REFETCH,
        }),
      'The invite could not be sent.',
    );
    if (!sent) return;
    setOpen(false);
    setEmail('');
  }, [email, inviteMaintenance, run]);

  const onCancelInvite = React.useCallback(async () => {
    try {
      const canceled = await run(
        () => cancelInvite({ refetchQueries: SHARE_REFETCH }),
        'The invite could not be canceled.',
      );
      if (canceled) setOpen(false);
    } catch {
      // The sheet stays open with the error.
    }
  }, [cancelInvite, run]);

  const onDecline = React.useCallback(async () => {
    try {
      await run(
        () => declineInvite({ refetchQueries: SHARE_REFETCH }),
        'The invite could not be declined.',
      );
    } catch {
      // The gate stays up with the error.
    }
  }, [declineInvite, run]);

  const accept = React.useCallback(
    async (choice: 'JOIN' | 'MERGE' | 'DELETE') => {
      return run(
        () =>
          acceptInvite({
            variables: { choice },
            refetchQueries: CABINET_REFETCH,
          }),
        'The cabinet could not be shared.',
      );
    },
    [acceptInvite, run],
  );

  const onJoin = React.useCallback(async () => {
    try {
      await accept('JOIN');
    } catch {
      // The gate stays up with the error.
    }
  }, [accept]);

  const onMerge = React.useCallback(async () => {
    try {
      await accept('MERGE');
    } catch {
      // The gate stays up with the error.
    }
  }, [accept]);

  const onConfirmDelete = React.useCallback(async () => {
    try {
      const accepted = await accept('DELETE');
      if (accepted !== false) setDeleteOpen(false);
    } catch {
      setDeleteOpen(false);
    }
  }, [accept]);

  const onConfirmStop = React.useCallback(async () => {
    try {
      const stopped = await run(
        () => stopSharing({ refetchQueries: CABINET_REFETCH }),
        'Sharing could not be stopped.',
      );
      if (stopped === false) return;
      setStopOpen(false);
    } catch {
      setStopOpen(false);
      setOpen(true);
    }
  }, [run, stopSharing]);

  const lineLabel = member
    ? `Shared with ${personLabel(member)}`
    : outgoing
      ? `Invite sent to ${outgoing.email}`
      : null;

  const sheetTitle = member ? 'Shared cabinet' : outgoing ? 'Invite sent' : 'Share cabinet';
  const saveLabel = member ? 'Stop sharing' : outgoing ? 'Cancel invite' : 'Invite';

  const dialogs = (
    <>
      <FormModal
        visible={open}
        title={sheetTitle}
        onDismiss={() => {
          if (busy) return;
          setOpen(false);
        }}
        cancelLabel={member || outgoing ? 'Close' : 'Cancel'}
        onSave={
          member
            ? async () => {
                setOpen(false);
                setStopOpen(true);
              }
            : outgoing
              ? onCancelInvite
              : onInvite
        }
        saveLabel={saveLabel}
        saveDisabled={!member && !outgoing && !email.trim()}
      >
        {member ? (
          <Text style={styles.sheetBody}>Shared with {personLabel(member)}.</Text>
        ) : outgoing ? (
          <Text style={styles.sheetBody}>Waiting for {outgoing.email} to accept.</Text>
        ) : (
          <FieldGroup>
            <FieldRow
              label="Email"
              value={email}
              onChangeText={setEmail}
              placeholder="name@email.com"
              textInputProps={{
                autoCapitalize: 'none',
                autoCorrect: false,
                keyboardType: 'email-address',
                textContentType: 'emailAddress',
              }}
            />
          </FieldGroup>
        )}
        {formError && open ? <Text style={styles.error}>{formError}</Text> : null}
      </FormModal>

      <ConfirmSheet
        visible={stopOpen}
        title="Stop sharing?"
        message="Each of you keeps a copy of this cabinet. Later changes stay on the account that made them."
        confirmLabel="Stop sharing"
        destructive
        loading={busy}
        onConfirm={() => {
          void onConfirmStop();
        }}
        onDismiss={() => setStopOpen(false)}
      />

      <ConfirmSheet
        visible={deleteOpen}
        title="Delete your cabinet?"
        message="Your places, procedures, and logs will be removed."
        confirmLabel="Delete and join"
        destructive
        loading={busy}
        onConfirm={() => {
          void onConfirmDelete();
        }}
        onDismiss={() => setDeleteOpen(false)}
      />
    </>
  );

  return {
    settled: Boolean(data) || Boolean(error),
    failed: Boolean(error) && !data,
    queryError: error,
    refetch,
    incoming,
    shared: Boolean(member),
    lineLabel,
    hideShare: Boolean(incoming),
    openSheet,
    busy,
    formError,
    onJoin,
    onMerge,
    askDelete: () => setDeleteOpen(true),
    onDecline,
    dialogs,
  };
}

export function CabinetShareLine({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.line} accessibilityRole="button">
      <Text style={styles.lineText}>{label}</Text>
    </Pressable>
  );
}

export function CabinetShareButton({ onPress, shared }: { onPress: () => void; shared: boolean }) {
  return (
    <NavIconAction
      icon={shared ? 'account-multiple' : 'share-variant'}
      onPress={onPress}
      accessibilityLabel={shared ? 'Shared cabinet' : 'Share cabinet'}
    />
  );
}

export function CabinetShareGate({
  invite,
  busy,
  error,
  onJoin,
  onMerge,
  onDelete,
  onDecline,
}: {
  invite: MaintenanceInvite;
  busy: boolean;
  error: string | null;
  onJoin: () => void;
  onMerge: () => void;
  onDelete: () => void;
  onDecline: () => void;
}) {
  const who = invite.fromName?.trim() || invite.fromEmail || 'Someone';
  return (
    <View style={styles.gate}>
      <Text style={styles.gateTitle}>{who} invited you to share a cabinet.</Text>
      {invite.hasCabinet ? (
        <Text style={styles.gateBody}>
          Merge keeps your places and adds them to the shared cabinet. Delete removes your places,
          procedures, and logs, then you join theirs.
        </Text>
      ) : (
        <Text style={styles.gateBody}>Your cabinet is empty. Joining shares theirs with you.</Text>
      )}
      <View style={styles.actions}>
        {invite.hasCabinet ? (
          <>
            <PrimaryButton label="Merge my cabinet" full loading={busy} onPress={onMerge} />
            <PrimaryButton label="Delete my cabinet" tone="danger" full disabled={busy} onPress={onDelete} />
          </>
        ) : (
          <PrimaryButton label="Join" full loading={busy} onPress={onJoin} />
        )}
      </View>
      {error ? <Text style={styles.gateError}>{error}</Text> : null}
      <Pressable onPress={onDecline} disabled={busy} hitSlop={8} style={styles.decline}>
        <Text style={[styles.declineLabel, busy ? styles.declineDisabled : null]}>Decline</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  line: {
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  lineText: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 14,
    color: colorsLight.textMuted,
    includeFontPadding: false,
  },
  gate: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 28,
  },
  gateTitle: {
    fontFamily: fontFamily.bold,
    fontWeight: '700',
    fontSize: 22,
    letterSpacing: -0.4,
    color: colorsLight.text,
    includeFontPadding: false,
  },
  gateBody: {
    fontFamily: fontFamily.regular,
    fontWeight: '400',
    fontSize: 15,
    lineHeight: 21,
    color: colorsLight.textMuted,
    marginTop: 10,
    includeFontPadding: false,
  },
  actions: {
    marginTop: 24,
    gap: 12,
  },
  decline: {
    alignSelf: 'center',
    marginTop: 20,
    paddingVertical: 8,
  },
  declineLabel: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 15,
    color: colorsLight.primary,
    includeFontPadding: false,
  },
  declineDisabled: {
    opacity: 0.5,
  },
  sheetBody: {
    fontFamily: fontFamily.regular,
    fontWeight: '400',
    fontSize: 15,
    lineHeight: 21,
    color: colorsLight.text,
    marginHorizontal: 20,
    includeFontPadding: false,
  },
  gateError: {
    color: colorsLight.danger,
    fontFamily: fontFamily.medium,
    fontSize: 13,
    marginTop: 12,
  },
  error: {
    color: colorsLight.danger,
    fontFamily: fontFamily.medium,
    fontSize: 13,
    marginTop: 12,
    marginHorizontal: 20,
  },
});
