// AscendSME v3 colour tokens, copied from CLAUDE.md (design approved
// 18 November 2026). Every text and background pair must reach 4.5:1.
// The brand teal never sits behind white text: buttons use action teal.

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{ts,tsx}"],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        brand: "#00A99D", // logo, score ring, icons, tints, large figures
        action: {
          DEFAULT: "#007A6F", // buttons, links, teal text
          hover: "#006B62", // hover and pressed, darker never lighter
        },
        teal: {
          deep: "#005F57", // active nav text, labels on teal tints
          tint: "#EEFCF9", // teal card and chip surfaces
          tint2: "#E7FBF7", // hover on teal tints
        },
        mint: "#7CF2C9", // teal accent on navy grounds
        gold: {
          DEFAULT: "#E8A020", // upgrades, premium, warning marks (not text)
          light: "#FEF3E2",
          dark: "#633806", // gold text on light backgrounds
        },
        info: {
          DEFAULT: "#185FA5",
          light: "#E6F1FB",
        },
        error: {
          DEFAULT: "#DC2626",
          tint: "#FEECEC",
          text: "#B91C1C", // text on the error tint
        },
        navy: "#0A0E1A", // dark grounds
        ink: {
          heading: "#121212",
          body: "#111827",
          secondary: "#4B5563",
          muted: "#646E7C", // smallest text allowed on white or the ground
          placeholder: "#9CA3AF", // decorative and placeholder only
        },
        line: "#E5E7EB",
        sunken: "#F3F4F6",
        ground: "#F4F5F7",
        card: "#FFFFFF",
      },
      // Families are the Android xml font families declared in app.json, so
      // font-semibold, font-bold and so on pick the matching embedded file.
      fontFamily: {
        display: ["Outfit"],
        sans: ["Inter"],
        mono: ["IBMPlexMono"],
      },
      borderRadius: {
        card: "16px",
      },
    },
  },
  plugins: [],
};
