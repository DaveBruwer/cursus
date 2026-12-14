// Excel-style 10-column x 6-row Theme Colors + 10 Standard Colors (tuned for crisp Gantt bars)
export const THEME_COLOR_ROWS = [
  ['#ffffff', '#1f2328', '#e6e9ed', '#3b4a5a', '#365f91', '#4f6228', '#5f497a', '#31859b', '#974806', '#7f6000'],
  ['#f2f2f2', '#4a5058', '#d0d5dd', '#506173', '#4f81bd', '#76933c', '#8064a2', '#4bacc6', '#c0504d', '#bf9000'],
  ['#d9d9d9', '#666d77', '#b4bcc6', '#697b8f', '#6b97cc', '#9bbb59', '#9b82ba', '#6bc0d6', '#d17b49', '#d6a83a'],
  ['#bfbfbf', '#858c96', '#98a2b0', '#8495a8', '#8eb4e3', '#b3cc7d', '#b7a3cf', '#92d0e0', '#e49d68', '#e6c366'],
  ['#a6a6a6', '#a3aab3', '#7a8696', '#334150', '#2b4c75', '#3d5021', '#4a3861', '#236273', '#753706', '#644b00'],
  ['#808080', '#23262b', '#475467', '#242f3b', '#1f3654', '#2b3917', '#352747', '#184653', '#522503', '#463400'],
];

export const STANDARD_COLORS = [
  '#9e1b1b',
  '#c0392b',
  '#d97706',
  '#ca8a04',
  '#4d7c0f',
  '#15803d',
  '#0f766e',
  '#1d4ed8',
  '#3730a3',
  '#581c87',
];

export const DEFAULT_BAR_COLOR = '#3b4a5a';

/**
 * Determine whether white or dark charcoal text gives higher contrast on `hex`.
 */
export function getContrastTextColor(hex) {
  if (!hex || !hex.startsWith('#') || (hex.length !== 7 && hex.length !== 4)) {
    return '#ffffff';
  }
  let r, g, b;
  if (hex.length === 4) {
    r = parseInt(hex[1] + hex[1], 16);
    g = parseInt(hex[2] + hex[2], 16);
    b = parseInt(hex[3] + hex[3], 16);
  } else {
    r = parseInt(hex.slice(1, 3), 16);
    g = parseInt(hex.slice(3, 5), 16);
    b = parseInt(hex.slice(5, 7), 16);
  }
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#16181b' : '#ffffff';
}
