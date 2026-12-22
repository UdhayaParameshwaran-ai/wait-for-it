import { createBrowserRouter } from "react-router";
import { AccountPage } from "../features/account/account-page";
import { CheckEmailPage } from "../features/auth/check-email-page";
import { LinkPage } from "../features/auth/link-page";
import { SignInPage } from "../features/auth/sign-in-page";
import { infoRoutes } from "../features/info/info-routes";
import { HomePage } from "../features/home/home-page";
import { CreateNotePage } from "../features/notes/create-note-page";
import { DeleteNotePage } from "../features/notes/delete-note-page";
import { NotePage } from "../features/notes/note-page";
import { ReviewDetailPage } from "../features/review/review-detail-page";
import { ReviewPage } from "../features/review/review-page";
import { ItemPage } from "../features/vault/item-page";
import { LockItemPage } from "../features/vault/lock-item-page";
import { VaultPage } from "../features/vault/vault-page";
import { VaultSetupPage } from "../features/vault/vault-setup-page";
import { RequireAuth } from "./require-auth";
import { RouteError } from "./route-error";

export const router = createBrowserRouter([
  {
    path: "/",
    errorElement: <RouteError />,
    children: [
      { index: true, element: <HomePage /> },
      ...infoRoutes,
      { path: "sign-in", element: <SignInPage /> },
      { path: "sign-in/check-email", element: <CheckEmailPage /> },
      { path: "auth/link", element: <LinkPage /> },
      // Notes need no account.
      { path: "notes/new", element: <CreateNotePage /> },
      { path: "n/:id", element: <NotePage /> },
      { path: "notes/:id/delete", element: <DeleteNotePage /> },
      {
        path: "vault",
        element: (
          <RequireAuth>
            <VaultPage />
          </RequireAuth>
        ),
      },
      {
        path: "vault/new",
        element: (
          <RequireAuth>
            <LockItemPage />
          </RequireAuth>
        ),
      },
      {
        path: "vault/items/:id",
        element: (
          <RequireAuth>
            <ItemPage />
          </RequireAuth>
        ),
      },
      {
        path: "vault/setup",
        element: (
          <RequireAuth>
            <VaultSetupPage />
          </RequireAuth>
        ),
      },
      {
        path: "review",
        element: (
          <RequireAuth>
            <ReviewPage />
          </RequireAuth>
        ),
      },
      {
        path: "review/:id",
        element: (
          <RequireAuth>
            <ReviewDetailPage />
          </RequireAuth>
        ),
      },
      {
        path: "account",
        element: (
          <RequireAuth>
            <AccountPage />
          </RequireAuth>
        ),
      },
    ],
  },
]);
