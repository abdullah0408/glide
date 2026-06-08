import type { Permission } from "@glide/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emailDispatcher } from "../email/email.dispatcher.js";
import { userRepository } from "./user.repository.js";
import { userService } from "./user.service.js";
import type { User } from "./user.types.js";

vi.mock("./user.repository.js");
vi.mock("../email/email.dispatcher.js");
vi.mock("../../utils/password.js", () => ({
  hashPassword: vi.fn().mockResolvedValue("hashed_password"),
}));

const mockAdminUser: User = {
  id: "admin-id",
  name: "Admin",
  email: "admin@example.com",
  role: "admin",
  permissions: [],
  avatar: "",
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockStandardUser: User = {
  id: "user-id",
  name: "User",
  email: "user@example.com",
  avatar: "",
  role: "user",
  permissions: ["users:view"],
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("User Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("createUser", () => {
    it("should allow admin to create a user", async () => {
      vi.mocked(userRepository.findByEmail).mockResolvedValue(null);
      vi.mocked(userRepository.create).mockResolvedValue({
        ...mockStandardUser,
        id: "new-user",
      });

      const result = await userService.createUser(
        {
          name: "New User",
          email: "new@example.com",
          password: "password",
          permissions: [],
        },
        mockAdminUser,
      );

      expect(result.ok).toBe(true);
      expect(userRepository.create).toHaveBeenCalled();
      expect(emailDispatcher.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: "user.created" }),
      );
    });

    it("should prevent non-admin without users:create permission from creating user", async () => {
      const actor = { ...mockStandardUser, permissions: [] as Permission[] };
      const result = await userService.createUser(
        {
          name: "New User",
          email: "new@example.com",
          password: "password",
          permissions: [],
        },
        actor,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe("forbidden");
      }
      expect(userRepository.create).not.toHaveBeenCalled();
    });

    it("should allow user with users:create to create a user without permissions", async () => {
      const actor = { ...mockStandardUser, permissions: ["users:create"] as Permission[] };
      vi.mocked(userRepository.findByEmail).mockResolvedValue(null);
      vi.mocked(userRepository.create).mockResolvedValue({ ...mockStandardUser, id: "new-id" });

      const result = await userService.createUser(
        {
          name: "New",
          email: "new@example.com",
          password: "pw",
          permissions: [],
        },
        actor,
      );

      expect(result.ok).toBe(true);
      expect(userRepository.create).toHaveBeenCalled();
    });

    it("should return user_exists if email is taken", async () => {
      vi.mocked(userRepository.findByEmail).mockResolvedValue(mockStandardUser);

      const result = await userService.createUser(
        {
          name: "Exists",
          email: "user@example.com",
          password: "pw",
          permissions: [],
        },
        mockAdminUser,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe("user_exists");
      }
    });

    it("should prevent user without permissions:edit from assigning permissions", async () => {
      const actor = { ...mockStandardUser, permissions: ["users:create"] as Permission[] };
      const result = await userService.createUser(
        {
          name: "New",
          email: "new@example.com",
          password: "pw",
          permissions: ["users:view"],
        },
        actor,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe("forbidden");
      }
    });

    it("should prevent permission escalation", async () => {
      const actor = {
        ...mockStandardUser,
        permissions: ["users:create", "users:permissions:edit"] as Permission[],
      };
      
      const result = await userService.createUser(
        {
          name: "New",
          email: "new@example.com",
          password: "pw",
          permissions: ["users:delete"], // actor doesn't have users:delete
        },
        actor,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe("escalation");
      }
    });
  });

  describe("updateUser", () => {
    it("should update a user if admin", async () => {
      vi.mocked(userRepository.findById).mockResolvedValue(mockStandardUser);
      vi.mocked(userRepository.update).mockResolvedValue({ ...mockStandardUser, name: "Updated" });

      const result = await userService.updateUser(
        mockStandardUser.id,
        { name: "Updated" },
        mockAdminUser,
      );

      expect(result.ok).toBe(true);
      expect(userRepository.update).toHaveBeenCalled();
      expect(emailDispatcher.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: "user.updated" }),
      );
    });

    it("should return user_not_found if target doesn't exist", async () => {
      vi.mocked(userRepository.findById).mockResolvedValue(null);

      const result = await userService.updateUser("invalid", { name: "1" }, mockAdminUser);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("user_not_found");
    });

    it("should prevent updating an admin target", async () => {
      vi.mocked(userRepository.findById).mockResolvedValue(mockAdminUser);

      const result = await userService.updateUser(mockAdminUser.id, { name: "1" }, mockAdminUser);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("admin_protected");
    });

    it("should prevent user from changing their own permissions", async () => {
      vi.mocked(userRepository.findById).mockResolvedValue(mockStandardUser);

      const result = await userService.updateUser(
        mockStandardUser.id,
        { permissions: [] },
        mockStandardUser,
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("self_permission_change");
    });

    it("should prevent non-admin without users:edit from updating identity", async () => {
      vi.mocked(userRepository.findById).mockResolvedValue(mockStandardUser);
      const actor = { ...mockStandardUser, id: "another", permissions: [] as Permission[] };

      const result = await userService.updateUser(
        mockStandardUser.id,
        { name: "New Name" },
        actor,
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("forbidden");
    });
  });

  describe("deleteUser", () => {
    it("should delete user if admin", async () => {
      vi.mocked(userRepository.findById).mockResolvedValue(mockStandardUser);
      vi.mocked(userRepository.delete).mockResolvedValue(mockStandardUser);

      const result = await userService.deleteUser(mockStandardUser.id, mockAdminUser);
      expect(result.ok).toBe(true);
      expect(userRepository.delete).toHaveBeenCalled();
      expect(emailDispatcher.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: "user.deleted" }),
      );
    });

    it("should prevent deleting an admin", async () => {
      vi.mocked(userRepository.findById).mockResolvedValue(mockAdminUser);

      const result = await userService.deleteUser(mockAdminUser.id, mockAdminUser);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("admin_protected");
    });

    it("should prevent self deletion", async () => {
      vi.mocked(userRepository.findById).mockResolvedValue(mockStandardUser);

      const result = await userService.deleteUser(mockStandardUser.id, mockStandardUser);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("self_permission_change");
    });

    it("should prevent deletion without users:delete permission", async () => {
      vi.mocked(userRepository.findById).mockResolvedValue(mockStandardUser);
      const actor = { ...mockStandardUser, id: "another", permissions: [] as Permission[] };

      const result = await userService.deleteUser(mockStandardUser.id, actor);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("forbidden");
    });
  });

  describe("getUserById", () => {
    it("should return user if admin", async () => {
      vi.mocked(userRepository.findById).mockResolvedValue(mockStandardUser);
      const result = await userService.getUserById(mockStandardUser.id, mockAdminUser);
      expect(result).not.toBeNull();
    });

    it("should return user if actor is themselves", async () => {
      vi.mocked(userRepository.findById).mockResolvedValue(mockStandardUser);
      const result = await userService.getUserById(mockStandardUser.id, mockStandardUser);
      expect(result).not.toBeNull();
    });

    it("should return null if not authorized", async () => {
      const actor = { ...mockStandardUser, id: "another", permissions: [] as Permission[] };
      const result = await userService.getUserById(mockStandardUser.id, actor);
      expect(result).toBeNull();
    });
  });

  describe("getUsers", () => {
    it("should return all users if admin", async () => {
      vi.mocked(userRepository.findMany).mockResolvedValue([mockAdminUser, mockStandardUser]);
      const result = await userService.getUsers(mockAdminUser);
      expect(result.length).toBe(2);
      expect(userRepository.findMany).toHaveBeenCalled();
    });

    it("should return only actor if not authorized", async () => {
      const actor = { ...mockStandardUser, id: "unauth-user", permissions: [] as Permission[] };
      const result = await userService.getUsers(actor);
      expect(result.length).toBe(1);
      expect(result[0].id).toBe("unauth-user");
      expect(userRepository.findMany).not.toHaveBeenCalled();
    });
  });
});
