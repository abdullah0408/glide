import { describe, expect, it } from "vitest";
import {
  normalizeGitRef,
  normalizePort,
  normalizeEnvironmentVariables,
  defaultProjectDomain,
  validateCreateProject,
  validateCreateComposeProject,
  normalizeProjectName,
  validateUpdateProject,
} from "./project.validation.js";

describe("normalizeGitRef", () => {
  it("returns empty string for null/undefined/empty", () => {
    expect(normalizeGitRef(null)).toBe("");
    expect(normalizeGitRef(undefined)).toBe("");
    expect(normalizeGitRef("")).toBe("");
  });

  it("trims and strips refs/heads/ prefix", () => {
    expect(normalizeGitRef("refs/heads/main")).toBe("main");
    expect(normalizeGitRef("  refs/heads/develop  ")).toBe("develop");
  });

  it("strips leading and trailing slashes", () => {
    expect(normalizeGitRef("/feature/branch/")).toBe("feature/branch");
  });

  it("accepts valid branch names", () => {
    expect(normalizeGitRef("main")).toBe("main");
    expect(normalizeGitRef("feature/my-branch")).toBe("feature/my-branch");
    expect(normalizeGitRef("v1.0.0")).toBe("v1.0.0");
    expect(normalizeGitRef("abc123")).toBe("abc123");
  });

  it("rejects refs with path traversal", () => {
    expect(() => normalizeGitRef("../main")).toThrow();
  });

  it("rejects refs starting with dash", () => {
    expect(() => normalizeGitRef("-flag")).toThrow();
  });

  it("rejects refs with backslashes", () => {
    expect(() => normalizeGitRef("branch\\name")).toThrow();
  });
});

describe("normalizePort", () => {
  it("returns 3000 for null/undefined/empty", () => {
    expect(normalizePort(null)).toBe(3000);
    expect(normalizePort(undefined)).toBe(3000);
    expect(normalizePort("")).toBe(3000);
  });

  it("parses numeric port", () => {
    expect(normalizePort(8080)).toBe(8080);
    expect(normalizePort("3001")).toBe(3001);
  });

  it("rejects ports outside 1-65535", () => {
    expect(() => normalizePort(0)).toThrow();
    expect(() => normalizePort(65536)).toThrow();
    expect(() => normalizePort(-1)).toThrow();
  });

  it("rejects non-integer ports", () => {
    expect(() => normalizePort(3.14)).toThrow();
  });
});

describe("normalizeEnvironmentVariables", () => {
  it("returns empty string for null/undefined/empty", () => {
    expect(normalizeEnvironmentVariables(null)).toBe("");
    expect(normalizeEnvironmentVariables(undefined)).toBe("");
    expect(normalizeEnvironmentVariables("")).toBe("");
  });

  it("parses valid KEY=value lines", () => {
    expect(normalizeEnvironmentVariables("FOO=bar\nBAZ=qux")).toBe(
      "FOO=bar\nBAZ=qux",
    );
  });

  it("filters empty lines and comments", () => {
    expect(normalizeEnvironmentVariables("FOO=bar\n\n# comment\nBAZ=qux")).toBe(
      "FOO=bar\nBAZ=qux",
    );
  });

  it("rejects lines without separator", () => {
    expect(() => normalizeEnvironmentVariables("INVALID")).toThrow();
  });

  it("rejects invalid variable names", () => {
    expect(() => normalizeEnvironmentVariables("123BAD=value")).toThrow();
    expect(() => normalizeEnvironmentVariables("BAD-NAME=value")).toThrow();
  });

  it("accepts underscore-prefixed names", () => {
    expect(normalizeEnvironmentVariables("_FOO=bar")).toBe("_FOO=bar");
  });
});

describe("defaultProjectDomain", () => {
  it("generates a domain from project name and base domain", () => {
    expect(defaultProjectDomain("myapp", "example.com")).toBe(
      "myapp.example.com",
    );
  });

  it("slugifies special characters", () => {
    expect(defaultProjectDomain("app@#$!", "example.com")).toBe(
      "app.example.com",
    );
  });
});

describe("validateCreateProject", () => {
  const validBody = {
    name: "My App",
    repositoryUrl: "https://github.com/user/repo",
  };

  it("validates a correct git project input", () => {
    const result = validateCreateProject(validBody, "example.com");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.kind).toBe("git");
      expect(result.data.name).toBe("My App");
      expect(result.data.repositoryUrl).toBe(
        "https://github.com/user/repo",
      );
      expect(result.data.port).toBe(3000);
      expect(result.data.buildCommand).toBe("npm run build");
      expect(result.data.startCommand).toBe("npm run start");
    }
  });

  it("fails when name is missing", () => {
    const result = validateCreateProject(
      { repositoryUrl: "https://github.com/user/repo" },
      "example.com",
    );

    expect(result.success).toBe(false);
  });

  it("fails on invalid repository URL", () => {
    const result = validateCreateProject(
      { name: "App", repositoryUrl: "https://gitlab.com/user/repo" },
      "example.com",
    );

    expect(result.success).toBe(false);
  });

  it("accepts SSH repository URL", () => {
    const result = validateCreateProject(
      { name: "App", repositoryUrl: "git@github.com:user/repo.git" },
      "example.com",
    );

    expect(result.success).toBe(true);
  });

  it("rejects path traversal in rootDirectory", () => {
    const result = validateCreateProject(
      {
        name: "App",
        repositoryUrl: "https://github.com/user/repo",
        rootDirectory: "../etc",
      },
      "example.com",
    );

    expect(result.success).toBe(false);
  });

  it("accepts valid rootDirectory", () => {
    const result = validateCreateProject(
      {
        name: "App",
        repositoryUrl: "https://github.com/user/repo",
        rootDirectory: "packages/app",
      },
      "example.com",
    );

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.rootDirectory).toBe("packages/app");
    }
  });

  it("defaults rootDirectory to .", () => {
    const result = validateCreateProject(validBody, "example.com");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.rootDirectory).toBe(".");
    }
  });
});

describe("validateCreateComposeProject", () => {
  const options = {
    baseDomain: "example.com",
    composeFile: "version: '3'\nservices:\n  app:\n    ports:\n      - ${GLIDE_PORT}:3000",
    templateSlug: "wordpress",
    primaryContainerPort: 80,
  };

  it("validates a correct compose project input", () => {
    const result = validateCreateComposeProject(
      { name: "My App" },
      options,
    );

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.kind).toBe("compose");
      expect(result.data.composeFile).toBe(options.composeFile);
      expect(result.data.templateSlug).toBe("wordpress");
      expect(result.data.port).toBe(80);
    }
  });

  it("fails when name is missing", () => {
    const result = validateCreateComposeProject({}, options);

    expect(result.success).toBe(false);
  });
});

describe("normalizeProjectName", () => {
  it("accepts valid names", () => {
    expect(normalizeProjectName("My App")).toBe("My App");
  });

  it("rejects empty names", () => {
    expect(() => normalizeProjectName("")).toThrow();
    expect(() => normalizeProjectName("  ")).toThrow();
  });
});

describe("validateUpdateProject", () => {
  it("validates a correct update input", () => {
    const result = validateUpdateProject({ name: "New Name" });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe("New Name");
    }
  });

  it("fails if no fields are provided", () => {
    const result = validateUpdateProject({});

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe("At least one field is required");
    }
  });

  it("validates multiple fields", () => {
    const result = validateUpdateProject({
      name: "App",
      port: 8080,
      buildCommand: "yarn build",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.port).toBe(8080);
      expect(result.data.buildCommand).toBe("yarn build");
    }
  });

  it("rejects invalid port in update", () => {
    const result = validateUpdateProject({ port: 99999 });

    expect(result.success).toBe(false);
  });
});
