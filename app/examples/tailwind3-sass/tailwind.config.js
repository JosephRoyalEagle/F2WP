import defaultTheme from "tailwindcss/defaultTheme";
import colors from "tailwindcss/colors";
/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{vue,ts}"],
  theme: { extend: { colors: { brand: { DEFAULT: "#9333ea", dark: "#581c87" }, ink: colors.slate }, fontFamily: { sans: ["Avenir", ...defaultTheme.fontFamily.sans] } } },
  plugins: [],
};
