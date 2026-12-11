import axios from 'axios';
import { supabase } from './supabase';

// Same-origin by default: Vite (dev) and nginx (Docker) both proxy /api.
const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

export function createApi(headers, userId) {
  const api = axios.create({ baseURL: API_BASE_URL, headers });

  api.interceptors.request.use(async (config) => {
    // getSession() refreshes the access token when it is about to expire.
    const { data } = (await supabase?.auth.getSession()) ?? {};
    if (userId && data?.session?.user.id !== userId) {
      throw new Error('Your session changed. Sign in to continue.');
    }
    const token = data?.session?.access_token;
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
  });

  api.interceptors.response.use(
    (response) => response,
    async (error) => {
      if (error.response?.status === 401 && error.config?.headers?.Authorization) {
        // An old request must not sign out a replacement or refreshed session.
        const { data } = await supabase.auth.getSession();
        if (error.config.headers.Authorization === `Bearer ${data.session?.access_token}`) {
          void supabase.auth.signOut();
        }
      }
      const detail = error.response?.data?.detail;
      const message = Array.isArray(detail)
        ? detail.map((d) => d.msg).join('; ')
        : detail || error.message || 'Something went wrong';
      const err = new Error(message);
      err.status = error.response?.status;
      return Promise.reject(err);
    }
  );

  return api;
}

const api = createApi();

// Households
export const getHouseholds = () => api.get('/households').then((res) => res.data);

export const createHousehold = (name) =>
  api.post('/households', { name }).then((res) => res.data);

export const joinHousehold = (inviteCode) =>
  api.post('/households/join', { invite_code: inviteCode }).then((res) => res.data);

// The signed-in account: { email, households: [{ id, name, role, others, blocks }] }.
export const getAccount = () => api.get('/account').then((res) => res.data);

// Deletes the account (confirm: "DELETE"). See the privacy policy for what stays.
export const deleteAccount = (confirm) => api.delete('/account', { params: { confirm } });

// Owner: hand the active household over to a roommate who has joined.
export const makeOwner = (roommateId) =>
  api.post('/household/owner', { roommate_id: roommateId }).then((res) => res.data);

// Local development sign-in (code 123456, no email): see backend/app/dev_login.py.
// Only used when import.meta.env.DEV, i.e. never in production builds.
export const getDevLogin = () => api.get('/dev/login').then((res) => res.data);

export const devLogin = (email, code) =>
  api.post('/dev/login', { email, code }).then((res) => res.data);

// No sign-in needed: who the invite is for (household, roommate, email).
export const lookupInvite = (code) =>
  api.get(`/invites/lookup/${encodeURIComponent(code)}`, { timeout: 15000 }).then((res) => res.data);

export const acceptInvite = (code, userId) =>
  createApi(undefined, userId).post('/invites/accept', { code }).then((res) => res.data);
