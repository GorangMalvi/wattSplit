import { Capacitor } from '@capacitor/core';
import { createContext, useContext, useMemo } from 'react';
import { createApi } from './api';

const blobToBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

// Android: WebViews can't download, so save to the cache and open the share sheet.
const shareOnDevice = async (blob, filename) => {
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ]);
  const { uri } = await Filesystem.writeFile({
    path: filename,
    data: await blobToBase64(blob),
    directory: Directory.Cache,
  });
  await Share.share({ title: filename, files: [uri] });
};

const HouseholdApiContext = createContext(null);

export function HouseholdApiProvider({ householdId, userId, children }) {
  const api = useMemo(() => createHouseholdApi(householdId, userId), [householdId, userId]);
  return <HouseholdApiContext.Provider value={api}>{children}</HouseholdApiContext.Provider>;
}

export function useHouseholdApi() {
  return useContext(HouseholdApiContext);
}

function createHouseholdApi(householdId, userId) {
  const api = createApi({ 'X-Household-Id': householdId }, userId);

  // Months
  const getMonths = () => api.get('/months').then((res) => res.data);

  const getMonth = (month, signal) => api.get(`/months/${month}`, { signal }).then((res) => res.data);

  const createMonth = (payload) => api.post('/months', payload).then((res) => res.data);

  // Owner: delete a month and its meter readings (payments stay: they're by date).
  const deleteMonth = (month) => api.delete(`/months/${month}`);

  // Owner: delete the active household and everything in it. confirmName: its name, typed.
  const deleteHousehold = (confirmName) =>
    api.delete('/household', { params: { confirm_name: confirmName } });

  // Owner: everyone who has joined (emails masked), take one out, or replace the join code.
  const getMembers = () => api.get('/household/members').then((res) => res.data);
  const removeMember = (userId) => api.delete(`/household/members/${encodeURIComponent(userId)}`);
  const newJoinCode = () => api.post('/household/join-code').then((res) => res.data.invite_code);

  // A member leaves the active household (the owner hands it over or deletes it instead).
  const leaveHousehold = () => api.delete('/household/membership');

  const updateMonth = (month, payload) =>
    api.put(`/months/${month}`, payload).then((res) => res.data);

  // Roommates
  const getRoommates = () => api.get('/roommates').then((res) => res.data);

  const createRoommate = (payload) =>
    api.post('/roommates', payload).then((res) => res.data);

  const updateRoommate = (id, payload) =>
    api.put(`/roommates/${id}`, payload).then((res) => res.data);

  // Owner: invite someone by email to be this roommate. Returns the invite with
  // its link/code and whether the email went out (email_sent, email_error).
  const inviteRoommate = (roommateId, email) =>
    api.post(`/roommates/${roommateId}/invite`, { email }).then((res) => res.data);

  const getInvites = () => api.get('/invites').then((res) => res.data);

  const revokeInvite = (id) => api.delete(`/invites/${id}`);

  // Owner only: detach the login linked to a roommate
  const unlinkRoommate = (id) => api.delete(`/roommates/${id}/link`);

  // Owner: hand the household over to a linked member.
  const makeOwner = (roommateId) =>
    api.post('/household/owner', { roommate_id: roommateId }).then((res) => res.data);

  // The signed-in user: role, linked roommate, personal dashboard
  const getMe = () => api.get('/me').then((res) => res.data);

  // payload: { roommate_id } to pick an existing roommate, or { name } to add yourself
  const linkMyRoommate = (payload) =>
    api.post('/me/roommate', payload).then((res) => res.data);

  const unlinkMyRoommate = () => api.delete('/me/roommate');

  const getMyDashboard = (signal) =>
    api.get('/me/dashboard', { params: { payment_limit: 25 }, signal }).then((res) => res.data);

  const getMyPayments = (cursor, signal) =>
    api.get('/me/recharges', { params: { before_date: cursor.date, before_id: cursor.id }, signal })
      .then((res) => res.data);

  // Owner: the meter provider's Monthly Consumption Report (.xlsx), sent as the
  // raw body. dryRun: only preview what would be imported.
  const uploadMeterReport = (file, { dryRun }) =>
    api
      .post('/meter-report', file, {
        params: { dry_run: dryRun },
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
      })
      .then((res) => res.data);

  // A recording of someone saying a payment -> a draft { transcript, amount,
  // date, date_said, meter, meter_said }. Nothing is saved. today: the phone's
  // date, so "today"/"yesterday" mean the user's day, not the server's.
  const voicePayment = (audio, todayDate, signal) =>
    api
      .post('/voice/payment', audio, {
        params: { today: todayDate },
        signal,
        headers: { 'Content-Type': audio.type || 'audio/webm' },
      })
      .then((res) => res.data);

  // Send, verify, or undo a payment according to the server's allowed actions.
  const getSettleUp = (includeBalances) =>
    api.get('/settle-up', { params: { include_balances: includeBalances } }).then((res) => res.data);

  const getHistory = () => api.get('/history').then((res) => res.data);

  const createSettlement = (payload) =>
    api.post('/settlements', payload).then((res) => res.data);

  const respondSettlement = (id, action, reason) =>
    api.post(`/settlements/${id}/${action}`, { reason }).then((res) => res.data);

  // Calculated split + balances for a month
  const getCalculate = (month, signal) =>
    api.get(`/calculate/${month}`, { params: { include_running: false }, signal }).then((res) => res.data);

  // Readings
  // A replacement includes old_meter_final, and new_meter confirms a zero start.
  // Either reading may be supplied on its own. Null clears that field.
  // A plain number means the month-end reading.
  const updateReading = (month, roommateId, fields) =>
    api
      .put(
        `/readings/${month}/${roommateId}`,
        typeof fields === 'number' ? { current_reading: fields } : fields
      )
      .then((res) => res.data);

  const deleteReading = (month, roommateId) => api.delete(`/readings/${month}/${roommateId}`);

  // Recharges
  const getRecharges = (month, signal) =>
    api.get('/recharges', { params: { month }, signal }).then((res) => res.data);

  const createRecharge = (payload) =>
    api.post('/recharges', payload).then((res) => res.data);

  const updateRecharge = (id, payload) =>
    api.put(`/recharges/${id}`, payload).then((res) => res.data);

  const deleteRecharge = (id) =>
    api.delete(`/recharges/${id}`).then((res) => res.data);

  // Export: fetched with auth headers, then saved via a temporary link.
  const downloadExport = async (month) => {
    const res = await api.get(`/export/${month}`, { responseType: 'blob' });
    const filename = `${month}_report.xlsx`;
    if (Capacitor.isNativePlatform()) {
      await shareOnDevice(res.data, filename);
      return;
    }
    const url = URL.createObjectURL(res.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return {
    getMonths,
    getMonth,
    createMonth,
    deleteMonth,
    deleteHousehold,
    getMembers,
    removeMember,
    newJoinCode,
    leaveHousehold,
    updateMonth,
    getRoommates,
    createRoommate,
    updateRoommate,
    inviteRoommate,
    getInvites,
    revokeInvite,
    unlinkRoommate,
    makeOwner,
    getMe,
    linkMyRoommate,
    unlinkMyRoommate,
    getMyDashboard,
    getMyPayments,
    uploadMeterReport,
    voicePayment,
    getSettleUp,
    getHistory,
    createSettlement,
    respondSettlement,
    getCalculate,
    updateReading,
    deleteReading,
    getRecharges,
    createRecharge,
    updateRecharge,
    deleteRecharge,
    downloadExport,
  };
}
