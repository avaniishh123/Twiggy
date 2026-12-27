export function applyTheme(theme: "system" | "light" | "dark") {
  localStorage.setItem("genie-theme", theme);
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}
