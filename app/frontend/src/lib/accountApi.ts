import type { BoostPayment } from '@/lib/boostPayment';
import type { CabinetOrderRow } from '@/lib/orderRoutes';
export type OtpChannel = 'whatsapp' | 'telegram' | 'sms';
import { LEGAL_VERSION } from '@/content/legal';
import { getAPIBaseURL } from "@/lib/config";
import { humanizeApiError } from "@/lib/apiErrors";
import {
  clearPersistedAccountToken,
  persistAccountToken,
  readAccountToken,
} from "@/lib/sessionStore";

function apiBase(): string {
  return getAPIBaseURL().replace(/\/$/, "");
}

export type AccountRole = "user" | "courier" | "master" | "driver" | "seller" | "moderator" | "admin" | "superadmin";

export interface SavedAddress {
  id: number;
  label?: string | null;
  address: string;
  comment?: string | null;
  lat?: number | null;
  lng?: number | null;
  is_default: boolean;
  created_at?: string | null;
}

export interface DeletionRequest {
  id: string; status: 'pending' | 'completed'; requested_at: string; due_at: string; completed_at?: string | null;
}

export interface SavedAddressInput {
  label?: string;
  address?: string;
  comment?: string;
  lat?: number | null;
  lng?: number | null;
  is_default?: boolean;
}

export interface UserNotificationItem {
  id: number;
  category: string;
  title: string;
  body?: string | null;
  path?: string | null;
  entity_type?: string | null;
  entity_id?: string | null;
  is_read: boolean;
  created_at?: string | null;
}

/** Signed params for a direct, chunked upload of an ad video to Cloudinary. */
export interface VideoUploadSignature {
  cloud_name: string;
  api_key: string;
  timestamp: number;
  signature: string;
  public_id: string;
  overwrite: string;
  resource_type: string;
  object_key: string;
}

export function getAccountToken(): string {
  return readAccountToken();
}

export function setAccountToken(token: string) {
  persistAccountToken(token);
}

export function clearAccountToken() {
  clearPersistedAccountToken();
}

function readAdminToken(): string {
  try {
    return localStorage.getItem("token") || localStorage.getItem("_sp924_token") || "";
  } catch {
    return "";
  }
}

function authHeaders(): Record<string, string> {
  const token = getAccountToken() || readAdminToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export class AccountApiError extends Error {
  constructor(message: string, public readonly status: number) { super(message); this.name = "AccountApiError"; }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch(`${apiBase()}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...authHeaders(),
        ...(init?.headers || {}),
      },
    });
  } catch (err) {
    throw new Error(humanizeApiError(err));
  }
  if (!resp.ok) {
    const txt = await resp.text().catch(() => "");
    let message = txt || `HTTP ${resp.status}`;
    try {
      const parsed = JSON.parse(txt);
      if (typeof parsed.detail === "string") message = parsed.detail;
      else if (Array.isArray(parsed.detail)) message = parsed.detail.map((d: any) => d.msg || d).join(", ");
    } catch {
      // keep raw text
    }
    throw new AccountApiError(message, resp.status);
  }
  return (await resp.json()) as T;
}

/** «personal» — the resident's own purchases and news, «shop» — work of a shop he runs. */
export type NotificationScope = 'personal' | 'shop';

function queryOf(values: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams(Object.entries(values).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]]))).toString();
  return query && `?${query}`;
}

export const accountApi = {
  deletionStatus: () => api<{ request: DeletionRequest | null }>("/api/v1/account-deletion/me"),
  requestDeletion: (confirm: { password?: string; code?: string }) => api<{ request: DeletionRequest }>("/api/v1/account-deletion/me", { method: "POST", body: JSON.stringify({ confirmed: true, ...confirm }) }),
  requestDeletionCode: (channel?: OtpChannel) => api<{ ttl_seconds: number; resend_after_seconds: number; channel?: OtpChannel; bot_url?: string; on_screen_code_hint?: string }>("/api/v1/account-deletion/me/code", { method: "POST", body: JSON.stringify(channel ? { channel } : {}) }),
  bonusRules: () => api<{ enabled: boolean; tenge_rate: number; max_order_percent: number; registration?: { points: number }; earn?: { percent: number; welcome_points: number } }>("/api/v1/account/bonus-rules"),
  googleStatus: () => api<{ enabled: boolean; signup?: boolean }>("/api/v1/account/google/status"),
  googleLinkStart: () => api<{ url: string }>("/api/v1/account/google/link/start", { method: "POST" }),
  requestPhoneLinkCode: (phone: string, channel?: OtpChannel) => api<{ ttl_seconds: number; resend_after_seconds: number; sms_pending_moderation?: boolean; on_screen_code_hint?: string; channel?: OtpChannel; bot_url?: string }>("/api/v1/account/phone/link/request-sms", { method: "POST", body: JSON.stringify({ phone, ...(channel ? { channel } : {}) }) }),
  confirmPhoneLinkCode: (phone: string, code: string) => api<{ verified: boolean }>("/api/v1/account/phone/link/confirm", { method: "POST", body: JSON.stringify({ phone, code }) }),
  startGoogle: (language: string, accepted: boolean, subjectName?: string) => api<{ url: string }>("/api/v1/account/google/start", { method: "POST", body: JSON.stringify({ language, accepted, legal_version: accepted ? LEGAL_VERSION : undefined, legal_subject_name: accepted ? subjectName : undefined }) }),
  googleStartUrl: (language: string = "ru", accepted = false) =>
    `${apiBase()}/api/v1/account/google/start?language=${encodeURIComponent(language)}&agreement_accepted=${accepted}&privacy_accepted=${accepted}`,
  /** For WhatsApp nothing is sent: the response has wa_url (the person sends us the ready text) and login_id to poll. */
  requestSignInCode: (phone: string, subjectName: string, language: string, channel?: OtpChannel) => api<{ success: boolean; ttl_seconds: number; resend_after_seconds: number; sms_pending_moderation?: boolean; on_screen_code_hint?: string; channel?: OtpChannel; bot_url?: string; wa_url?: string; login_id?: string }>("/api/v1/account/signin/request-sms", { method: "POST", body: JSON.stringify({ phone, legal_version: LEGAL_VERSION, legal_subject_name: subjectName, language, agreement_accepted: true, privacy_accepted: true, ...(channel ? { channel } : {}) }) }),
  whatsAppSignInStatus: (body: { login_id: string; language: string; agreement_accepted: boolean; privacy_accepted: boolean; legal_version?: string; legal_subject_name?: string }) => api<{ status: 'pending' } | { status: 'done'; token: string; user_id: string; role: AccountRole }>("/api/v1/account/signin/whatsapp/status", { method: "POST", body: JSON.stringify(body) }),
  /** WhatsApp is offered for sign-in only (the person writes to us first); other phone checks use Telegram/SMS. */
  otpChannels: (purpose?: 'signin') => api<{ channels: OtpChannel[] }>(`/api/v1/account/otp-channels${purpose ? `?purpose=${purpose}` : ''}`),
  confirmSignInCode: (body: { phone: string; code: string; language: string; agreement_accepted: boolean; privacy_accepted: boolean; legal_version?: string; legal_subject_name?: string }) => api<{ token: string; user_id: string; role: AccountRole }>("/api/v1/account/signin/confirm", { method: "POST", body: JSON.stringify(body) }),
  requestSmsCode: (body: { phone: string; legal_version?: string; legal_subject_name?: string; language?: string; agreement_accepted?: boolean; privacy_accepted?: boolean }) => api<{ success: boolean; ttl_seconds: number; resend_after_seconds: number; debug_code?: string; sms_pending_moderation?: boolean; on_screen_code_hint?: string }>("/api/v1/account/register/request-sms", { method: "POST", body: JSON.stringify(body) }),
  confirmRegistration: (body: any) => api<{ token: string; user_id: string; role: AccountRole }>("/api/v1/account/register/confirm", { method: "POST", body: JSON.stringify(body) }),
  register: (body: any) => api<{ token: string; user_id: string; role: AccountRole }>("/api/v1/account/register", { method: "POST", body: JSON.stringify(body) }),
  login: (body: any) => api<{ token: string; user_id: string; role: AccountRole }>("/api/v1/account/login", { method: "POST", body: JSON.stringify(body) }),
  logout: () => api<{ success: boolean }>("/api/v1/account/logout", { method: "POST" }),
  me: () => api<any>("/api/v1/account/me"),
  notifications: (q: { limit?: number; scope?: NotificationScope; shop?: string; before?: number } = {}) =>
    api<{ unread_count: number; unread: Record<NotificationScope, number>; has_more: boolean; items: UserNotificationItem[] }>(`/api/v1/account/notifications${queryOf(q)}`),
  markNotificationRead: (id: number) =>
    api<{ success: boolean }>(`/api/v1/account/notifications/${id}/read`, { method: "POST" }),
  /** `up_to` — the newest message on the screen: anything that comes later stays unread. */
  markAllNotificationsRead: (q: { scope: NotificationScope; shop?: string; up_to?: number }) =>
    api<{ success: boolean; marked: number }>(`/api/v1/account/notifications/read-all${queryOf(q)}`, { method: "POST" }),
  updateMe: (body: any) => api<any>("/api/v1/account/me", { method: "PUT", body: JSON.stringify(body) }),
  changePassword: (body: { current_password: string; new_password: string }) =>
    api<{ success: boolean }>("/api/v1/account/me/change-password", { method: "POST", body: JSON.stringify(body) }),
  setPassword: (body: { new_password: string }) =>
    api<{ success: boolean }>("/api/v1/account/me/set-password", { method: "POST", body: JSON.stringify(body) }),
  avatarUploadUrl: () =>
    api<{
      upload_url: string;
      image_url?: string;
      thumbnail_url?: string;
      object_key?: string;
      thumbnail_object_key?: string;
    }>('/api/v1/account/me/avatar-upload-url', { method: 'POST' }),
  videoUploadSignature: (objectKey: string) =>
    api<VideoUploadSignature>('/api/v1/storage/video-upload-signature', {
      method: 'POST',
      body: JSON.stringify({ bucket_name: 'portal-images', object_key: objectKey }),
    }),
  cabinet: () => api<any>("/api/v1/account/cabinet"),
  orders: (q: { state: 'all' | 'active' | 'finished'; offset?: number; limit?: number }) =>
    api<{ items: CabinetOrderRow[]; total: number; active: number }>(`/api/v1/account/orders${queryOf(q)}`),
  orderDetail: (source: string, orderId: number | string) =>
    api<any>(`/api/v1/account/orders/${encodeURIComponent(source)}/${orderId}`),
  receiptCommand: <T,>(orderId: number | string, command: string, method = 'GET', body?: unknown) =>
    api<T>(`/api/v1/account/orders/food/${orderId}/receipt${command ? `/${command}` : ''}`, {method, ...(body ? {body: JSON.stringify(body)} : {})}),
  listAddresses: () => api<SavedAddress[]>("/api/v1/account/me/addresses"),
  geocodeAddress: (address: string) =>
    api<{ found: boolean; lat?: number | null; lng?: number | null; display_address?: string | null; detected_city?: string | null }>(
      "/api/v1/account/me/addresses/geocode",
      { method: "POST", body: JSON.stringify({ address }) },
    ),
  createAddress: (body: SavedAddressInput) =>
    api<SavedAddress>("/api/v1/account/me/addresses", { method: "POST", body: JSON.stringify(body) }),
  updateAddress: (id: number, body: SavedAddressInput) =>
    api<SavedAddress>(`/api/v1/account/me/addresses/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  setDefaultAddress: (id: number) =>
    api<SavedAddress>(`/api/v1/account/me/addresses/${id}/default`, { method: "POST" }),
  deleteAddress: (id: number) =>
    api<{ success: boolean }>(`/api/v1/account/me/addresses/${id}`, { method: "DELETE" }),
  masterCabinet: () => api<any>("/api/v1/account/master/cabinet"),
  updateMasterProfile: (body: Record<string, unknown>) =>
    api<{ success: boolean }>("/api/v1/account/master/profile", { method: "PUT", body: JSON.stringify(body) }),
  getMasterReviews: (masterId: number, skip = 0, limit = 20) =>
    api<{ items: any[]; total: number; avg_rating: number; skip: number; limit: number }>(
      `/api/v1/account/masters/${masterId}/reviews?skip=${skip}&limit=${limit}`,
    ),
  getMyMasterReview: (masterId: number) =>
    api<{ reviewed: boolean; review?: { id: number; rating: number; comment?: string; created_at?: string } }>(
      `/api/v1/account/masters/${masterId}/reviews/mine`,
    ),
  createMasterReview: (masterId: number, body: { rating: number; comment?: string }) =>
    api<{ success: boolean; id: number }>(`/api/v1/account/masters/${masterId}/reviews`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateMasterRequestStatus: (requestId: number, status: "in_progress" | "done") =>
    api<{ success: boolean; status: string }>(`/api/v1/account/master/requests/${requestId}/status`, {
      method: "PUT",
      body: JSON.stringify({ status }),
    }),
  getMyAnnouncement: (id: number) => api<any>(`/api/v1/account/me/announcements/${id}`),
  myAnnouncementStats: (id: number) => api<any>(`/api/v1/account/me/announcements/${id}/stats`),
  updateMyAnnouncement: (id: number, body: Record<string, unknown>) =>
    api<{ success: boolean; announcement: any }>(`/api/v1/account/me/announcements/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  unpublishMyAnnouncement: (id: number) =>
    api<{ success: boolean; announcement: any }>(`/api/v1/account/me/announcements/${id}/unpublish`, {
      method: "POST",
    }),
  markMyAnnouncementSold: (id: number) =>
    api<{ success: boolean; announcement: any }>(`/api/v1/account/me/announcements/${id}/sold`, { method: "POST" }),
  deleteMyAnnouncement: (id: number) =>
    api<{ success: boolean }>(`/api/v1/account/me/announcements/${id}`, { method: "DELETE" }),
  extendMyAnnouncement: (id: number) =>
    api<{ success: boolean; announcement: any }>(`/api/v1/account/me/announcements/${id}/extend`, { method: "POST" }),
  boostMyAnnouncement: (id: number) =>
    api<{ success: boolean; announcement?: any; payment?: BoostPayment }>(`/api/v1/account/me/announcements/${id}/boost`, { method: "POST" }),
  getMyRealEstate: (id: number) => api<any>(`/api/v1/account/me/real-estate/${id}`),
  updateMyRealEstate: (id: number, body: Record<string, unknown>) =>
    api<{ success: boolean; listing: any }>(`/api/v1/account/me/real-estate/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  unpublishMyRealEstate: (id: number) =>
    api<{ success: boolean; listing: any }>(`/api/v1/account/me/real-estate/${id}/unpublish`, { method: "POST" }),
  deleteMyRealEstate: (id: number) =>
    api<{ success: boolean }>(`/api/v1/account/me/real-estate/${id}`, { method: "DELETE" }),
  extendMyRealEstate: (id: number) =>
    api<{ success: boolean; listing: any }>(`/api/v1/account/me/real-estate/${id}/extend`, { method: "POST" }),
  boostMyRealEstate: (id: number) =>
    api<{ success: boolean; listing?: any; payment?: BoostPayment }>(`/api/v1/account/me/real-estate/${id}/boost`, { method: "POST" }),
  approveBecomeMasterRequest: (requestId: number) =>
    api<{ success: boolean; master_id: number; role_assigned: boolean }>(
      `/api/v1/account/admin/masters/approve-become-request/${requestId}`,
      { method: "POST" },
    ),
  partnerCabinet: () => api<any>("/api/v1/account/partner/cabinet"),
  adminDashboard: () => api<any>("/api/v1/account/admin/dashboard"),
  adminUsers: () => api<any[]>("/api/v1/account/admin/users"),
  adminRegistrations: () => api<any[]>("/api/v1/account/admin/registrations"),
  adminBonuses: () => api<any[]>("/api/v1/account/admin/bonuses"),
  adminOrders: () => api<any[]>("/api/v1/account/admin/orders"),
  adminComplaints: () => api<any[]>("/api/v1/account/admin/complaints"),
  adminAnnouncements: () => api<any[]>("/api/v1/account/admin/announcements"),
  adminLogs: () => api<any[]>("/api/v1/account/admin/logs"),
  adminSettings: () => api<any>("/api/v1/account/admin/settings"),
  // Compatibility aliases
  driverCabinet: () => api<any>("/api/v1/taxi/driver/cabinet"),
  adminModeration: async () => ({
    ads: await api<any[]>("/api/v1/account/admin/announcements"),
    complaints: await api<any[]>("/api/v1/account/admin/complaints"),
    news: [],
  }),
  adminPayments: () => Promise.resolve([] as any[]),
  adminFeatureToggles: () => Promise.resolve([] as any[]),
  adminUpdateUser: (userId: string, body: any) => api<{ success: boolean }>(`/api/v1/account/admin/users/${userId}`, { method: "PUT", body: JSON.stringify(body) }),
  adminDeleteUser: (userId: string) => api<{ success: boolean }>(`/api/v1/account/admin/users/${userId}`, { method: "DELETE" }),
};
