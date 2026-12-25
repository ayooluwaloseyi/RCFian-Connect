import type { Timestamp } from 'firebase/firestore';

export type VerificationStatus = 'unverified' | 'pending' | 'verified' | 'rejected';

export type AppTab = 'news' | 'forum' | 'chat' | 'profile';

export type NewsCategory = 'INEC Updates' | 'National' | 'State News' | 'Voter Education';

export type ForumTopic =
  | 'Infrastructure'
  | 'Education'
  | 'Elections'
  | 'Healthcare'
  | 'Security'
  | 'Economy';

export type ChatChannelId =
  | 'general'
  | 'youth-campus'
  | 'state-coordinators'
  | 'election-watch';

export interface UserPrivate {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  state: string;
  lga: string;
  vin?: string;
  pvcStoragePath?: string;
  pvcUrl?: string;
  verificationStatus: VerificationStatus;
  rejectionReason?: string;
  role: 'member' | 'admin';
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
  reviewedAt?: Timestamp | string;
  reviewedBy?: string;
}

export interface PublicProfile {
  uid: string;
  displayName: string;
  state: string;
  lga: string;
  verificationStatus: VerificationStatus;
  updatedAt?: Timestamp | string;
}

export interface NewsArticle {
  id: string;
  title: string;
  summary: string;
  content: string;
  category: NewsCategory;
  imageUrl: string;
  imageStoragePath?: string;
  source?: string;
  readMinutes?: number;
  createdAt: Timestamp | string;
  isSeed?: boolean;
}

export type AdminRole = 'super_admin' | 'admin' | 'moderator' | 'member';

export type AdminPermission =
  | 'manage_privileges'
  | 'create_forums'
  | 'create_rooms'
  | 'moderate_content'
  | 'publish_news'
  | 'verify_voters'
  | 'manage_settings';

export type ForumBoardScope = 'all' | 'verified' | 'isolo' | 'ejigbo' | 'admin';

export interface ForumBoard {
  id: string;
  name: string;
  description: string;
  accessScope: ForumBoardScope;
  locked: boolean;
  createdBy?: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface ForumPost {
  id: string;
  authorId: string;
  authorName: string;
  authorState: string;
  authorLga: string;
  topic: ForumTopic;
  boardId?: string;
  boardName?: string;
  title: string;
  body: string;
  upvoteCount: number;
  commentCount: number;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
  isSeed?: boolean;
}

export interface ForumComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorState: string;
  body: string;
  createdAt?: Timestamp | string;
}

export type RoomAccessScope = 'all' | 'isolo' | 'ejigbo' | 'admin';

export interface ChatRoom {
  id: string;
  name: string;
  subtitle: string;
  accessScope: RoomAccessScope;
  createdBy?: string;
  createdAt?: Timestamp | string;
  isBuiltIn?: boolean;
}

export interface ChatMessage {
  id: string;
  channelId?: ChatChannelId;
  roomId: string;
  roomName: string;
  senderId: string;
  senderName: string;
  senderState: string;
  text: string;
  createdAt?: Timestamp | string;
  isSeed?: boolean;
}

export interface DirectMessage {
  id: string;
  threadId: string;
  participants: string[];
  senderId: string;
  senderName: string;
  senderState: string;
  recipientId: string;
  recipientName: string;
  text: string;
  createdAt?: Timestamp | string;
}

export interface DmPeer {
  uid: string;
  displayName: string;
  state: string;
  verificationStatus: VerificationStatus;
}

export interface SyncedContact {
  peerUid: string;
  displayName: string;
  state: string;
  verificationStatus: VerificationStatus;
  syncedAt?: Timestamp | string;
}

