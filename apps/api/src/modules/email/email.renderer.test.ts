import { describe, expect, it } from "vitest";
import { escapeHtml, shellHtml } from "./email.renderer.js";

describe("escapeHtml", () => {
  it("escapes ampersands", () => {
    expect(escapeHtml("a & b")).toBe("a &amp; b");
  });

  it("escapes angle brackets", () => {
    expect(escapeHtml("<script>")).toBe("&lt;script&gt;");
  });

  it("escapes double quotes", () => {
    expect(escapeHtml('"hello"')).toBe("&quot;hello&quot;");
  });

  it("escapes single quotes", () => {
    expect(escapeHtml("'hello'")).toBe("&#39;hello&#39;");
  });

  it("escapes all special characters together", () => {
    expect(escapeHtml(`<a href="x&y">'z'</a>`)).toBe(
      "&lt;a href=&quot;x&amp;y&quot;&gt;&#39;z&#39;&lt;/a&gt;",
    );
  });

  it("returns plain text unchanged", () => {
    expect(escapeHtml("hello world")).toBe("hello world");
  });
});

describe("shellHtml", () => {
  it("wraps title and body in an HTML shell", () => {
    const result = shellHtml("Test Title", "<p>Body</p>");

    expect(result).toContain("<!doctype html>");
    expect(result).toContain("Test Title");
    expect(result).toContain("<p>Body</p>");
  });

  it("escapes the title", () => {
    const result = shellHtml("<script>alert(1)</script>", "<p>Body</p>");

    expect(result).toContain("&lt;script&gt;");
    expect(result).not.toContain("<script>");
  });
});
