(function () {
  try {
    var saved = window.localStorage.getItem('epistemic-atlas-theme');
    var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (saved === 'dark' || (!saved && prefersDark)) {
      document.documentElement.classList.add('dark');
    }
  } catch (_) {
    // Ignore storage access errors in restricted browsing contexts
  }
})();
