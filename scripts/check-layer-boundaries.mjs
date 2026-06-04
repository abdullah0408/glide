#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const sourceExtensions = new Set([".ts", ".tsx", ".mts", ".cts"]);
const ignoredDirectories = new Set([
  ".git",
  "dist",
  "node_modules",
  ".next",
  "coverage",
]);

const layers = [
  {
    name: "web",
    root: "apps/web",
    allowedWorkspacePackages: new Set(["@glide/shared"]),
  },
  {
    name: "api",
    root: "apps/api",
    allowedWorkspacePackages: new Set(["@glide/shared", "@glide/marketplace"]),
  },
  {
    name: "worker",
    root: "apps/worker",
    allowedWorkspacePackages: new Set(["@glide/shared"]),
  },
  {
    name: "github-connector",
    root: "apps/github-connector",
    allowedWorkspacePackages: new Set([]),
  },
  {
    name: "shared",
    root: "packages/shared",
    allowedWorkspacePackages: new Set([]),
  },
  {
    name: "marketplace",
    root: "packages/marketplace",
    allowedWorkspacePackages: new Set(["@glide/shared"]),
  },
];

const workspaceRoots = new Map(
  layers.map((layer) => [toPosix(path.join(repoRoot, layer.root)), layer]),
);

const importPattern =
  /\b(?:import|export)\s+(?:type\s+)?(?:[^'"`]*?\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

const violations = [];

for (const layer of layers) {
  const root = path.join(repoRoot, layer.root);

  for (const file of walk(root)) {
    const source = readFileSync(file, "utf8");
    const relativeFile = path.relative(repoRoot, file);

    for (const specifier of readImportSpecifiers(source)) {
      const violation = validateImport(layer, file, specifier);

      if (violation) {
        violations.push(`${relativeFile}: ${violation}`);
      }
    }
  }
}

if (violations.length > 0) {
  console.error("Layer boundary violations found:\n");
  for (const violation of violations) {
    console.error(`- ${violation}`);
  }
  console.error(
    "\nKeep shared contracts in packages/shared and expose package code through its public package export.",
  );
  process.exit(1);
}

console.log("Layer boundaries OK");

function validateImport(layer, file, specifier) {
  if (specifier.startsWith("@glide/")) {
    const packageName = specifier.split("/").slice(0, 2).join("/");

    if (!layer.allowedWorkspacePackages.has(packageName)) {
      return `cannot import ${specifier}; ${layer.name} may only depend on ${formatAllowedPackages(layer)}`;
    }

    if (specifier !== packageName) {
      return `cannot import ${specifier}; use the public ${packageName} package export`;
    }

    return null;
  }

  if (specifier.startsWith("apps/") || specifier.startsWith("packages/")) {
    return `cannot import workspace internals via ${specifier}`;
  }

  if (specifier.startsWith(".") || specifier.startsWith("/")) {
    const resolved = path.resolve(path.dirname(file), specifier);
    const resolvedPosix = toPosix(resolved);
    const currentRoot = toPosix(path.join(repoRoot, layer.root));

    if (!isInside(resolvedPosix, currentRoot)) {
      const targetLayer = findWorkspaceLayer(resolvedPosix);

      if (targetLayer) {
        return `cannot import ${specifier}; it crosses from ${layer.name} into ${targetLayer.name}`;
      }

      return `cannot import ${specifier}; it leaves the ${layer.name} layer root`;
    }
  }

  return null;
}

function* walk(directory) {
  for (const entry of readdirSync(directory)) {
    if (ignoredDirectories.has(entry)) {
      continue;
    }

    const fullPath = path.join(directory, entry);
    const stats = statSync(fullPath);

    if (stats.isDirectory()) {
      yield* walk(fullPath);
      continue;
    }

    if (stats.isFile() && sourceExtensions.has(path.extname(entry))) {
      yield fullPath;
    }
  }
}

function readImportSpecifiers(source) {
  const specifiers = [];
  let match;

  importPattern.lastIndex = 0;
  while ((match = importPattern.exec(source))) {
    specifiers.push(match[1] ?? match[2]);
  }

  return specifiers;
}

function findWorkspaceLayer(resolvedPosix) {
  for (const [root, layer] of workspaceRoots) {
    if (isInside(resolvedPosix, root)) {
      return layer;
    }
  }

  return null;
}

function isInside(candidate, root) {
  return candidate === root || candidate.startsWith(`${root}/`);
}

function toPosix(value) {
  return value.split(path.sep).join("/");
}

function formatAllowedPackages(layer) {
  if (layer.allowedWorkspacePackages.size === 0) {
    return "external packages and local files inside its own layer";
  }

  return [...layer.allowedWorkspacePackages].join(", ");
}
