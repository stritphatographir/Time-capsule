// Тема оформления: сохранённый выбор или системная настройка.
// Скрипт подключается в <head>, чтобы страница не мигала светлым перед тёмной темой.

(function () {
  const KEY = "theme";

  function storedTheme() {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    // Цвет строки браузера на телефоне совпадает с небом.
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      document.head.append(meta);
    }
    meta.content = theme === "dark" ? "#20255A" : "#9FD1DD";
  }

  const saved = storedTheme();
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(saved === "dark" || saved === "light" ? saved : systemDark ? "dark" : "light");

  // Браузер вправе прервать переход между страницами; это не ошибка.
  for (const type of ["pageswap", "pagereveal"]) {
    window.addEventListener(type, ({ viewTransition }) => {
      viewTransition?.ready.catch(() => {});
      viewTransition?.finished.catch(() => {});
    });
  }

  // Кнопка появляется в шапке позже этого скрипта и может перерисоваться, поэтому слушаем весь документ.
  document.addEventListener("click", (event) => {
    if (!event.target.closest("#theme-toggle")) return;
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    // День плавно сменяется ночью там, где браузер это умеет.
    if (document.startViewTransition) {
      document.documentElement.classList.add("is-turning");
      document.startViewTransition(() => applyTheme(next)).finished
        .finally(() => document.documentElement.classList.remove("is-turning"));
    } else applyTheme(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // хранилище недоступно: тема просто не запомнится
    }
  });
})();
