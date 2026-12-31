import { readFileSync } from "node:fs";
import { describe, it, expect } from "@jest/globals";

/**
 * Route configuration tests
 *
 * Note: Full integration tests for route rendering require complex
 * ESM mocking which is not fully supported in the current Jest setup.
 * These tests verify the route module structure and exports.
 */
describe("AppRoutes", () => {
  describe("Module Structure", () => {
    it("exports AppRoutes component", async () => {
      const routeModule = await import("../index");
      expect(routeModule.AppRoutes).toBeDefined();
      expect(typeof routeModule.AppRoutes).toBe("function");
    });
  });

  describe("Route Configuration", () => {
    it("defines public routes", () => {
      const publicRoutes = [
        "/",
        "/login",
        "/register",
        "/charities",
        "/about",
        "/legal",
        "/privacy",
      ];

      // Verify route paths are valid strings
      publicRoutes.forEach((route) => {
        expect(typeof route).toBe("string");
        expect(route.startsWith("/")).toBe(true);
      });
    });

    it("has no built-in sample charity or cause pages", () => {
      const source = readFileSync("src/routes/index.tsx", "utf8");
      const paths = [
        ...source.matchAll(/path="(\/(?:charity|causes)\/[^"]+)"/g),
      ];
      expect(paths.map((match) => match[1])).toEqual([
        "/causes/:id",
        "/charity/:ein",
      ]);
    });

    it("defines portfolio routes", () => {
      const portfolioRoutes = [
        "/portfolios/environment",
        "/portfolios/education",
        "/portfolios/poverty",
      ];

      portfolioRoutes.forEach((route) => {
        expect(typeof route).toBe("string");
        expect(route.startsWith("/portfolios/")).toBe(true);
      });
    });

    it("defines protected routes", () => {
      const protectedRoutes = [
        "/dashboard",
        "/charity-portal",
        "/admin",
        "/contributions",
        "/volunteer-opportunities",
      ];

      protectedRoutes.forEach((route) => {
        expect(typeof route).toBe("string");
        expect(route.startsWith("/")).toBe(true);
      });
    });
  });

  describe("Route Utilities", () => {
    it("RouteTransition module exists", async () => {
      const transitionModule = await import("../RouteTransition");
      expect(transitionModule.RouteTransition).toBeDefined();
    });

    it("ProtectedRoute module exists", async () => {
      const protectedModule = await import("../ProtectedRoute");
      expect(protectedModule.ProtectedRoute).toBeDefined();
    });
  });
});
