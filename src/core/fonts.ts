// Bundled open fonts (SIL OFL): Inter for text, Fraunces for display, JetBrains Mono for code. Pure data; the Node
// side registers files with skia, the web target embeds them as @font-face.
export const FONT_FILES: { family: string; weight: number; style: 'normal' | 'italic'; pkg: string; file: string }[] = [
  { family: 'Inter', weight: 400, style: 'normal', pkg: '@fontsource/inter', file: 'inter-latin-400-normal.woff2' },
  { family: 'Inter', weight: 500, style: 'normal', pkg: '@fontsource/inter', file: 'inter-latin-500-normal.woff2' },
  { family: 'Inter', weight: 600, style: 'normal', pkg: '@fontsource/inter', file: 'inter-latin-600-normal.woff2' },
  { family: 'Inter', weight: 700, style: 'normal', pkg: '@fontsource/inter', file: 'inter-latin-700-normal.woff2' },
  { family: 'Inter', weight: 800, style: 'normal', pkg: '@fontsource/inter', file: 'inter-latin-800-normal.woff2' },
  { family: 'Fraunces', weight: 400, style: 'normal', pkg: '@fontsource/fraunces', file: 'fraunces-latin-400-normal.woff2' },
  { family: 'Fraunces', weight: 400, style: 'italic', pkg: '@fontsource/fraunces', file: 'fraunces-latin-400-italic.woff2' },
  { family: 'Fraunces', weight: 600, style: 'normal', pkg: '@fontsource/fraunces', file: 'fraunces-latin-600-normal.woff2' },
  { family: 'Fraunces', weight: 700, style: 'normal', pkg: '@fontsource/fraunces', file: 'fraunces-latin-700-normal.woff2' },
  { family: 'JetBrains Mono', weight: 400, style: 'normal', pkg: '@fontsource/jetbrains-mono', file: 'jetbrains-mono-latin-400-normal.woff2' },
  { family: 'JetBrains Mono', weight: 600, style: 'normal', pkg: '@fontsource/jetbrains-mono', file: 'jetbrains-mono-latin-600-normal.woff2' },
]
export const SANS_STACK = 'Inter, "Helvetica Neue", Helvetica, Arial, sans-serif'
export const DISPLAY_STACK = 'Fraunces, "Iowan Old Style", Georgia, serif'
export const MONO_STACK = '"JetBrains Mono", Menlo, "SF Mono", monospace'

/**
 * Type roles: one scale, one voice. Sizes in px at 1080p; the solver shrinks from `pref` toward `min`.
 * Tracking is in em (negative tightens). Headline roles give way last when space is short.
 */
export interface TypeRole { family: string; weight: string; pref: number; min: number; tracking: number; heading: boolean; lineHeight: number }
export const ROLES = {
  display: { family: DISPLAY_STACK, weight: '700', pref: 168, min: 56, tracking: -0.02, heading: true, lineHeight: 1.02 },
  headline: { family: SANS_STACK, weight: '700', pref: 84, min: 34, tracking: -0.025, heading: true, lineHeight: 1.08 },
  title: { family: SANS_STACK, weight: '700', pref: 56, min: 26, tracking: -0.02, heading: true, lineHeight: 1.12 },
  subtitle: { family: SANS_STACK, weight: '500', pref: 40, min: 20, tracking: -0.005, heading: false, lineHeight: 1.25 },
  body: { family: SANS_STACK, weight: '400', pref: 38, min: 19, tracking: 0, heading: false, lineHeight: 1.3 },
  strong: { family: SANS_STACK, weight: '600', pref: 40, min: 20, tracking: -0.01, heading: false, lineHeight: 1.25 },
  label: { family: SANS_STACK, weight: '600', pref: 26, min: 14, tracking: 0.08, heading: false, lineHeight: 1.2 },
  caption: { family: SANS_STACK, weight: '400', pref: 30, min: 16, tracking: 0, heading: false, lineHeight: 1.3 },
  mono: { family: MONO_STACK, weight: '400', pref: 32, min: 14, tracking: 0, heading: false, lineHeight: 1.45 },
  quote: { family: DISPLAY_STACK, weight: '400', pref: 64, min: 26, tracking: -0.01, heading: false, lineHeight: 1.2 },
} as const satisfies Record<string, TypeRole>
export type RoleName = keyof typeof ROLES
