import type { User } from "../user/user.types.js";

export type AuthSession = {
  id: string;
  user: User;
  expiresAt: Date;
};

export type SessionMetadata = {
  ipAddress: string | null;
  userAgent: string | null;
  browser: string | null;
  os: string | null;
  device: string | null;
  location: string | null;
};

export type UserSession = SessionMetadata & {
  id: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  isCurrent: boolean;
};

export type SetupRootInput = {
  name: string;
  email: string;
  password: string;
};

export type LoginInput = {
  email: string;
  password: string;
};

export type ChangePasswordInput = {
  currentPassword: string;
  newPassword: string;
};

export type AuthenticatedResult = {
  user: User;
  token: string;
  expiresAt: Date;
};
