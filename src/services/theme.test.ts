import { beforeEach, describe, expect, it } from 'vitest';
import { applyTheme, getInitialTheme, nextTheme, THEME_STORAGE_KEY } from './theme';

describe('theme service', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove('dark');
  });

  it('defaults to light when no preference is stored and matchMedia is unavailable', () => {
    expect(getInitialTheme()).toBe('light');
  });

  it('persists and applies dark and light themes to documentElement', () => {
    applyTheme('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(getInitialTheme()).toBe('dark');

    applyTheme('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(getInitialTheme()).toBe('light');
  });

  it('toggles between light and dark', () => {
    expect(nextTheme('light')).toBe('dark');
    expect(nextTheme('dark')).toBe('light');
  });
});
