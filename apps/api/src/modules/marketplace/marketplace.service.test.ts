import { beforeEach, describe, expect, it, vi } from "vitest";
import { domainRepository } from "../domain/domain.repository.js";
import { projectRepository } from "../project/project.repository.js";
import { projectService } from "../project/project.service.js";
import { marketplaceCatalog } from "./marketplace.catalog.js";
import { marketplaceService } from "./marketplace.service.js";
import type { User } from "../user/user.types.js";

vi.mock("../domain/domain.repository.js");
vi.mock("../project/project.repository.js");
vi.mock("../project/project.service.js");
vi.mock("./marketplace.catalog.js");
vi.mock("../../config/env.js", () => ({ env: { deploymentBaseDomain: "example.com" } }));

const mockActor: User = {
  id: "user-1",
  name: "User",
  email: "user@example.com",
  role: "user",
  permissions: [],
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("Marketplace Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("install", () => {
    it("should return template_not_found if slug is invalid", async () => {
      vi.mocked(marketplaceCatalog.get).mockReturnValue(undefined);
      const result = await marketplaceService.install(
        { templateSlug: "invalid", name: "test" },
        mockActor
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("template_not_found");
    });

    it("should return validation error if compose check fails", async () => {
      vi.mocked(marketplaceCatalog.get).mockReturnValue({
        slug: "test",
        name: "test",
        description: "",
        composeFile: "ports: ['${GLIDE_PORT}:3000']",
        ports: [],
        env: [],
        category: "app",
      });
      const result = await marketplaceService.install(
        { templateSlug: "test", name: "test" },
        mockActor
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("validation");
    });

    it("should return validation error if env check fails", async () => {
      vi.mocked(marketplaceCatalog.get).mockReturnValue({
        slug: "test",
        name: "test",
        description: "",
        composeFile: "services: {}",
        ports: [],
        env: [{ key: "REQ", required: true, description: "" }],
        category: "app",
      });
      const result = await marketplaceService.install(
        { templateSlug: "test", name: "test" },
        mockActor
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("validation");
    });

    it("should install successfully", async () => {
      vi.mocked(marketplaceCatalog.get).mockReturnValue({
        slug: "test",
        name: "test",
        description: "",
        composeFile: "services: {}",
        ports: [],
        env: [],
        category: "app",
      });
      vi.mocked(projectRepository.findProjectByDomain).mockResolvedValue(null);
      vi.mocked(domainRepository.findByDomain).mockResolvedValue(null);
      vi.mocked(projectService.createProject).mockResolvedValue({ id: "proj-1" } as any);

      const result = await marketplaceService.install(
        { templateSlug: "test", name: "My App", domain: "test.example.com" },
        mockActor
      );
      expect(result.ok).toBe(true);
      expect(projectService.createProject).toHaveBeenCalled();
    });

    it("should return domain_exists if domain already in use", async () => {
      vi.mocked(marketplaceCatalog.get).mockReturnValue({
        slug: "test",
        name: "test",
        description: "",
        composeFile: "services: {}",
        ports: [],
        env: [],
        category: "app",
      });
      vi.mocked(projectRepository.findProjectByDomain).mockResolvedValue({ id: "exists" } as any);

      const result = await marketplaceService.install(
        { templateSlug: "test", name: "My App", domain: "test.example.com" },
        mockActor
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("domain_exists");
    });
  });
});
