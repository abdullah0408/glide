import type { Permission, UserRole } from "@glide/shared";

export type User = {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  role: UserRole;
  permissions: Permission[];
  createdAt: Date;
  updatedAt: Date;
};

export type CreateUserInput = {
  name: string;
  email: string;
  password: string;
  role: Exclude<UserRole, "super_admin">;
  permissions: Permission[];
  avatar?: string;
};

export type CreateUserRecord = Omit<CreateUserInput, "password" | "role"> & {
  passwordHash: string;
  role: UserRole;
};

export type UpdateUserInput = {
  name?: string;
  email?: string;
  role?: Exclude<UserRole, "super_admin">;
  permissions?: Permission[];
};

export type UserWithPasswordHash = User & {
  passwordHash: string;
};
