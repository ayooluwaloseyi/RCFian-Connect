import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import {
  getAdminUserByUid,
  parsePermissionsJson,
  upsertAdminUser,
} from '../db/adminQueries.ts';
import { adminAuth } from '../lib/firebase-admin.ts';

export const SUPER_ADMIN_EMAIL = 'ayozbam@gmail.com';

export const ALL_ADMIN_PERMISSIONS = [
  'manage_privileges',
  'create_forums',
  'create_rooms',
  'moderate_content',
  'publish_news',
  'verify_voters',
  'manage_settings',
] as const;

export type AdminPermissionKey = (typeof ALL_ADMIN_PERMISSIONS)[number];

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  adminRole?: 'super_admin' | 'admin' | 'moderator';
  adminPermissions?: string[];
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  try {
    req.user = await adminAuth.verifyIdToken(token);
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const uid = req.user?.uid ?? '';
  const email = req.user?.email?.toLowerCase() ?? '';
  const emailVerified = req.user?.email_verified === true;

  if (!uid || !emailVerified) {
    res.status(403).json({ error: 'Forbidden: Verified email required for admin access' });
    return;
  }

  if (email === SUPER_ADMIN_EMAIL) {
    try {
      req.adminRole = 'super_admin';
      req.adminPermissions = [...ALL_ADMIN_PERMISSIONS];
      await upsertAdminUser(uid, req.user?.email ?? email, 'super_admin', {
        permissions: [...ALL_ADMIN_PERMISSIONS],
      });
      next();
      return;
    } catch (error) {
      console.error('Super admin sync failed:', error);
      res.status(500).json({ error: 'Admin backend temporarily unavailable.' });
      return;
    }
  }

  try {
    const stored = await getAdminUserByUid(uid);
    if (!stored || (stored.role !== 'admin' && stored.role !== 'moderator')) {
      res.status(403).json({ error: 'Forbidden: Administrator privileges required' });
      return;
    }
    req.adminRole = stored.role;
    req.adminPermissions = parsePermissionsJson(stored.permissions);
    await upsertAdminUser(uid, req.user?.email ?? stored.email, stored.role);
    next();
  } catch (error) {
    console.error('Admin lookup failed:', error);
    res.status(500).json({ error: 'Admin backend temporarily unavailable.' });
  }
};

export const requireSuperAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (req.adminRole !== 'super_admin') {
    res.status(403).json({ error: 'Forbidden: Super Admin access required' });
    return;
  }
  next();
};

export const requirePermission = (permission: AdminPermissionKey) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (
      req.adminRole === 'super_admin' ||
      (req.adminPermissions && req.adminPermissions.includes(permission))
    ) {
      next();
      return;
    }
    res.status(403).json({ error: `Forbidden: Missing "${permission}" privilege` });
  };
};
