import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "react-router";
import { queryClient } from "./query-client";
import { VaultProvider } from "../shared/crypto/vault-context";
import { router } from "./router";

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <VaultProvider>
        <RouterProvider router={router} />
      </VaultProvider>
    </QueryClientProvider>
  );
}
