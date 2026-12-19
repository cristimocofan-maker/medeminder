import type { Config } from "tailwindcss";

/* Paleta este preluata din limbajul vizual al site-ului de prezentare
   (bone / paper / teal / amber), ca aplicatia clinicii sa arate ca o
   continuare a lui. Numele cheilor au ramas aceleasi (ink, mist, line,
   primary, primarySoft, accent...), deci componentele nu au nevoie de nicio
   modificare: se schimba doar valorile. */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#14130F",          // Charcoal (text principal)
        mist: "#F8F6F2",         // Warm Ivory (fundal aplicatie)
        line: "#E3E5DE",         // linii fine
        primary: "#163E4A",      // Deep Teal
        primarySoft: "#DCE6E6",  // Cloud
        accent: "#008F91",       // teal operational derivat
        danger: "#B23A2E",
        success: "#19D6A1",      // Veren Teal
        bark: "#2C363A",         // Gunmetal (text secundar)
        // MED-UI-010: tokenii din specificatia premium iOS.
        ivory: "#F8F6F2",
        cloud: "#DCE6E6",
        gunmetal: "#2C363A",
        steel: "#17191C",
        vcyan: "#03F6EB",
        app: "#F4F8F7",          // fundalul ecranelor mobile
        vteal: {
          900: "#163E4A",
          800: "#0B4F58",
          700: "#087F8D",
          600: "#008F91",
          500: "#0FA79B",
          400: "#19D6A1",
          300: "#7FE4CB",
          200: "#CFEDE8",
          100: "#EAF4F4",
        },
        ok: "#19D6A1",
        warn: "#E39B2E",
        bad: "#D9534F",
        // MED-UX-067: textul secundar era prea sters pe alb (#6E8189 ≈ 3.8:1); acum ≈ 7:1.
        subdued: "#47585E",
      },
      boxShadow: {
        panel: "0 18px 50px rgba(11, 58, 72, 0.10)",
        lift: "0 24px 60px rgba(11, 58, 72, 0.16)",
        glass: "0 6px 24px rgba(9, 64, 75, 0.08)",
        float: "0 12px 34px -14px rgba(9, 64, 75, 0.30)",
      },
      borderRadius: {
        shell: "24px",
      },
      fontFamily: {
        // MED-UI-010: SF Pro pe iOS (stack de sistem), fara fisiere de font redistribuite.
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          "SF Pro Text",
          "SF Pro Display",
          "Segoe UI Variable Text",
          "Segoe UI",
          "system-ui",
          "sans-serif",
        ],
        serif: ["Instrument Serif", "Georgia", "serif"],
        mono: ["SF Mono", "JetBrains Mono", "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [],
} satisfies Config;