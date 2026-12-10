import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import tseslint from "typescript-eslint";

const config = [
  {
    ignores: ["**/node_modules/**", "**/.next/**", "**/out/**", "next-env.d.ts", "shared/seo/catalog-index.ts"],
  },
  ...nextVitals,
  ...nextTs,
  ...tseslint.configs.strict.map((c) => ({
    ...c,
    files: ["**/*.ts", "**/*.tsx"],
  })),
  {
    rules: {
      "@next/next/no-html-link-for-pages": "off",
      "@next/next/no-img-element": "off",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    // Pre-existing lint issues in the tool code, cleaned up over time.
    files: ["app/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}", "content/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-non-null-assertion": "warn",
      "@typescript-eslint/no-unused-expressions": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/immutability": "warn",
      "react/no-unescaped-entities": "warn",
    },
  },
];

export default config;
