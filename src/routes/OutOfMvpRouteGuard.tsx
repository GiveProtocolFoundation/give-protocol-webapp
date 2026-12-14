import React from "react";
import { Navigate, useLocation } from "react-router-dom";
import { hidesOutOfMvpRoutes, isOutOfMvpPath } from "@/lib/outOfMvpRoutes";

interface OutOfMvpRouteGuardProps {
  children: React.ReactNode;
  /** Whether to hide out-of-MVP routes (defaults to the build and platform) */
  hide?: boolean;
}

/**
 * In the Android app, sends out-of-MVP routes (/portfolio/*, /governance,
 * /scheduled-donations, /admin/*) to the home page. On the website it renders
 * its children unchanged.
 * @param props - Routes to guard, and the test seam
 * @returns The routes, or a redirect to "/"
 */
export function OutOfMvpRouteGuard({
  children,
  hide = hidesOutOfMvpRoutes(),
}: OutOfMvpRouteGuardProps): React.ReactElement {
  const { pathname } = useLocation();
  if (hide && isOutOfMvpPath(pathname)) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}
