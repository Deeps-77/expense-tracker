/**
 * Design tokens for the app. Light theme only for now — the sync-ready
 * data model is the priority; dark mode is a later milestone.
 */
export const colors = {
  background: '#F6F7FB',
  surface: '#FFFFFF',
  surfaceMuted: '#EEF1F6',
  text: '#0F172A',
  textMuted: '#64748B',
  primary: '#4F46E5',
  primaryMuted: '#A5B4FC',
  primarySoft: '#EEF2FF',
  border: '#E2E8F0',
  danger: '#DC2626',
  warning: '#D97706',
  success: '#059669',
  white: '#FFFFFF',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 20,
  pill: 999,
} as const;

export const typography = {
  title: 28,
  heading: 20,
  body: 16,
  caption: 13,
} as const;
