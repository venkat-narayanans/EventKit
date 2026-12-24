import type { Config } from "tailwindcss";

const ramp = (values: string) => {
  const steps = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
  return Object.fromEntries(values.split(" ").map((hex, i) => [steps[i], `#${hex}`]));
};

const neutral = ramp("f4f6f6 ebefef d9e0e1 bcc8ca 84969a 56676a 43555a 314347 213136 132126 0a1518");
const peacock = ramp("eaf5f6 d2e9ec a9d4da 74b7c1 3d95a3 1a7888 0b6070 084e5c 073f4b 06323c 04232b");
const marigold = ramp("fff7e3 ffecbd ffdc88 ffc94d ffb81f f2a100 b56d00 8a5200 6e4108 57340b 341d02");
const leaf = ramp("ecf7ee d2edd7 a8dab2 74c084 43a35a 258643 177036 125a2c 114825 0f3b20 062110");
const brick = ramp("fdf1ed fadcd3 f4b9a8 ea8f77 dc6245 c74526 ab3419 8c2a15 722616 5e2316 330f08");

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  darkMode: "class",
  // Hover styles stay off on touch screens, where they would stick after a tap.
  future: { hoverOnlyWhenSupported: true },
  theme: {
    extend: {
      // Feriapass palette. The familiar Tailwind names are kept so existing classes pick it up:
      //   slate = neutrals, blue/indigo/sky = peacock (interactive), amber = marigold (brand),
      //   emerald = present / verified, rose = destructive / error.
      colors: {
        background: "#ffffff",
        foreground: "#132126",
        popover: { DEFAULT: "#ffffff", foreground: "#132126" },
        accent: { DEFAULT: "#ebefef", foreground: "#132126" },
        muted: { DEFAULT: "#ebefef", foreground: "#56676a" },
        slate: neutral,
        blue: peacock,
        indigo: peacock,
        sky: peacock,
        amber: marigold,
        orange: marigold,
        emerald: leaf,
        rose: brick,
      },
      fontFamily: {
        sans: ['"Geist Variable"', "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      fontSize: {
        xs: ["0.8125rem", { lineHeight: "1.45" }],
        sm: ["0.9375rem", { lineHeight: "1.5" }],
        base: ["1.0625rem", { lineHeight: "1.55" }],
      },
      fontWeight: { semibold: "550", bold: "600", extrabold: "600" },
      // The dashboard sets rounder corners through these variables (.workspace in globals.css).
      borderRadius: {
        md: "var(--r-md, 4px)",
        lg: "var(--r-lg, 5px)",
        xl: "var(--r-xl, 6px)",
        "2xl": "var(--r-2xl, 8px)",
        "3xl": "var(--r-3xl, 10px)",
      },
      boxShadow: {
        xs: "none",
        sm: "none",
        DEFAULT: "0 1px 2px rgb(19 33 38 / 0.08)",
        md: "0 2px 6px rgb(19 33 38 / 0.08)",
        lg: "0 8px 24px -8px rgb(19 33 38 / 0.22)",
        xl: "0 14px 36px -12px rgb(19 33 38 / 0.28)",
        "2xl": "0 24px 60px -16px rgb(19 33 38 / 0.35)",
      },
    },
  },
  plugins: [],
};

export default config;
