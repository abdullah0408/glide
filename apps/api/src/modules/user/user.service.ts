import { hashPassword } from "../../utils/password.js";
import { userRepository } from "./user.repository.js";
import type { CreateUserInput } from "./user.types.js";

export const userService = {
  async createUser(input: CreateUserInput) {
    const existingUser = await userRepository.findByEmail(input.email);

    if (existingUser) {
      return null;
    }

    const userCount = await userRepository.count();
    const passwordHash = await hashPassword(input.password);
    const user = {
      name: input.name,
      email: input.email,
      passwordHash,
      role: userCount === 0 ? "admin" : "user"
    };

    return userRepository.create(
      input.avatar
        ? {
            ...user,
            avatar: input.avatar
          }
        : user
    );
  },

  getUserById(id: string) {
    return userRepository.findById(id);
  },

  getUsers() {
    return userRepository.findMany();
  }
};
