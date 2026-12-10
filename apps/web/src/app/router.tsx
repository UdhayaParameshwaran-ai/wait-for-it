import { createBrowserRouter } from "react-router";
import { AccountPage } from "../features/account/account-page";
import { CheckEmailPage } from "../features/auth/check-email-page";
import { LinkPage } from "../features/auth/link-page";
import { SignInPage } from "../features/auth/sign-in-page";
import { HomePage } from "../features/home/home-page";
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
      { path: "sign-in", element: <SignInPage /> },
      { path: "sign-in/check-email", element: <CheckEmailPage /> },
      { path: "auth/link", element: <LinkPage /> },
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
