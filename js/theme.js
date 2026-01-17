window.addEventListener("DOMContentLoaded", () => {
  const btn = document.getElementById("themeToggle");

  updateIcon();

  btn.addEventListener("click", () => {
    document.documentElement.classList.toggle("dark");

    const isDark = document.documentElement.classList.contains("dark");
    localStorage.setItem("theme", isDark ? "dark" : "light");

    updateIcon();
  });
});

function updateIcon() {
  const btn = document.getElementById("themeToggle");
  const isDark = document.documentElement.classList.contains("dark");
  btn.textContent = isDark ? "🌞" : "🌙";
  if (window.updateAllChartsTheme) {
    window.updateAllChartsTheme();
  }
}
