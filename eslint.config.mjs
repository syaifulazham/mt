import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Every LLM call goes through src/lib/ai so it lands in ai_usage_logs.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/ai/**"],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [{
          name: "@google/generative-ai",
          message: "Use geminiModel() from @/lib/ai so the call is logged to ai_usage_logs.",
        }],
      }],
      "no-restricted-syntax": ["error",
        { selector: "Literal[value=/\\/v1\\/consensus/]", message: "Call the EPTIM gateway through eptimPost() from @/lib/ai so the call is logged." },
        { selector: "TemplateElement[value.raw=/\\/v1\\/consensus/]", message: "Call the EPTIM gateway through eptimPost() from @/lib/ai so the call is logged." },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
