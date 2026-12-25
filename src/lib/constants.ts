import type { ChatChannelId, ForumTopic, NewsCategory } from '../types';

export const ADMIN_EMAIL = 'Ayozbam@gmail.com';

export const NEWS_CATEGORIES: NewsCategory[] = [
  'INEC Updates',
  'National',
  'State News',
  'Voter Education',
];

export const FORUM_TOPICS: ForumTopic[] = [
  'Infrastructure',
  'Education',
  'Elections',
  'Healthcare',
  'Security',
  'Economy',
];

export const CHAT_CHANNELS: {
  id: ChatChannelId;
  name: string;
  description: string;
}[] = [
  {
    id: 'general',
    name: 'General Member Hall',
    description: 'Nationwide updates and constructive member dialogue.',
  },
  {
    id: 'youth-campus',
    name: 'Youth & Campus',
    description: 'Student chapters, NYSC voter drives, and first-time voters.',
  },
  {
    id: 'state-coordinators',
    name: 'State Coordinators',
    description: 'Local town hall logistics and ward outreach updates.',
  },
  {
    id: 'election-watch',
    name: 'Election Watch',
    description: 'Polling unit readiness, CVR schedules, and official alerts.',
  },
];

export const REJECTION_PRESETS: string[] = [
  'Blurry or unreadable PVC photo',
  'VIN does not match card',
  'Name mismatch',
  'Invalid or expired slip',
];

export const MAX_PVC_FILE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_PVC_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Normalizes Nigerian phone numbers into strict E.164 +234XXXXXXXXXX format.
 * Examples:
 * - "0803 123 4567" -> "+2348031234567"
 * - "8031234567" -> "+2348031234567"
 * - "2348031234567" -> "+2348031234567"
 * - "+2348031234567" -> "+2348031234567"
 */
export function normalizeNigerianPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('234') && digits.length === 13) {
    return `+${digits}`;
  }
  if (digits.startsWith('0') && digits.length === 11) {
    return `+234${digits.slice(1)}`;
  }
  if (digits.length === 10 && /^[789]/.test(digits)) {
    return `+234${digits}`;
  }
  return raw.trim();
}

export function isValidNigerianPhone(raw: string): boolean {
  const normalized = normalizeNigerianPhone(raw);
  return /^\+234[0-9]{10}$/.test(normalized);
}

export function formatVinInput(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 19);
}

export function isValidVin(vin: string): boolean {
  return vin === '' || /^[A-Z0-9]{19}$/.test(vin);
}

export function isAdminEmail(email?: string | null, emailVerified?: boolean): boolean {
  if (!email) return false;
  if (emailVerified === false) return false;
  return email.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();
}

export function formatRelativeTime(value: unknown): string {
  if (!value) return 'Just now';
  let date: Date;
  if (typeof value === 'string') {
    date = new Date(value);
  } else if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    date = (value as { toDate: () => Date }).toDate();
  } else {
    return 'Just now';
  }
  if (Number.isNaN(date.getTime())) return 'Recently';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return date.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function getInitials(name?: string | null): string {
  if (!name) return 'RC';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
