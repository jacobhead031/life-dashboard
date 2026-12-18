"use client";

// Light / dark switch. The cookie is read in app/layout.tsx; which button looks
// pressed is pure CSS off <html data-theme>, so there is no state here.
function setTheme(v: "light" | "dark") {
  document.documentElement.dataset.theme = v;
  document.cookie = `theme=${v}; path=/; max-age=31536000; samesite=lax`;
}

export function ThemeToggle() {
  return (
    <div className="theme-toggle" role="group" aria-label="Appearance">
      <button type="button" data-v="light" onClick={() => setTheme("light")}>Light</button>
      <button type="button" data-v="dark" onClick={() => setTheme("dark")}>Dark</button>
    </div>
  );
}
