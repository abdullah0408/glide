import type { User } from "../user/user.types.js";

export type AuthSession = {
  id: string;
  user: User;
  expiresAt: Date;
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
