import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import prettier from "eslint-config-prettier";

const appPackages = [
  "@wfi/api",
  "@wfi/api/*",
  "@wfi/web",
  "@wfi/web/*",
  "@wfi/worker",
  "@wfi/worker/*",
];

export default tseslint.config(
  { ignores: ["**/dist/**", "**/coverage/**", "**/node_modules/**", "docs/**", "**/*.gen.*"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": "error",
      "no-console": "error",
    },
  },
  {
    // Shared packages never depend on apps.
    files: ["packages/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: appPackages, message: "Packages must not import apps." }] },
      ],
    },
  },
  {
    // The crypto package stays free of frameworks, databases and network code,
    // so the browser, the opener CLI and tests all share it.
    files: ["packages/crypto/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: appPackages, message: "Packages must not import apps." },
            {
              group: [
                "react",
                "react-dom",
                "fastify",
                "pg",
                "drizzle-orm",
                "@wfi/server",
                "node:http",
                "node:https",
                "node:net",
              ],
              message: "packages/crypto must stay framework- and network-free.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["apps/web/**"],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: "dangerouslySetInnerHTML is not allowed.",
        },
      ],
    },
  },
  {
    // CLI tools may print to the console.
    files: ["tools/**", "**/scripts/**"],
    rules: { "no-console": "off" },
  },
  prettier,
);
