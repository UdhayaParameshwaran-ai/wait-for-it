import type { RouteObject } from "react-router";
import { HowLocksWorkPage } from "./how-locks-work-page";
import { PrivacyPage } from "./privacy-page";
import { TermsPage } from "./terms-page";

/** Open to everyone, signed in or not. */
export const infoRoutes: RouteObject[] = [
  { path: "how-locks-work", element: <HowLocksWorkPage /> },
  { path: "terms", element: <TermsPage /> },
  { path: "privacy", element: <PrivacyPage /> },
];
