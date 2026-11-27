import js from "@eslint/js";
import ts from "typescript-eslint";
export default ts.config(js.configs.recommended, ...ts.configs.recommended, {
  files: ["**/*.{ts,tsx}"],
  languageOptions: {
    globals: {
      window: "readonly",
      document: "readonly",
      console: "readonly",
      process: "readonly",
      Buffer: "readonly",
      setTimeout: "readonly",
      clearTimeout: "readonly",
      URL: "readonly",
      HTMLElement: "readonly",
      requestAnimationFrame: "readonly",
      performance: "readonly",
      crypto: "readonly",
      structuredClone: "readonly",
    },
  },
  rules: {
    "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    "@typescript-eslint/no-explicit-any": "error",
  },
});
