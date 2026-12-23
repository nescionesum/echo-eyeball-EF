const PATHS = {
  book: 'M12 6Q8 3 2 5V19Q8 17 12 20Q16 17 22 19V5Q16 3 12 6V20',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 5 2q-2 1-2 3M12 17v.2',
  sliders: 'M3 7H8M12 7H21M3 17H13M17 17H21M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  target: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0M12 11v2',
  apex: 'M11 3Q6 6 2 18Q12 24 22 18Q19 9 13 3ZM12 5C9 8 10 12 10 20M5 14L10 13L18 14M12 5Q17 7 17 14',
  long: 'M11 3Q6 6 2 18Q12 24 22 18Q19 9 13 3ZM6 12L17 9M4 17L14 15L19 12M14 15L15 20',
  short: 'M11 3Q6 6 2 18Q12 24 22 18Q19 9 13 3ZM16 14a4 4 0 1 1-8 0 4 4 0 0 1 8 0M6 15Q5 9 12 8',
  play: 'M6 4L20 12 6 20Z',
  pause: 'M7 5H9V19H7ZM15 5H17V19H15Z',
  slow: 'M3 18a10 10 0 1 1 18 0H3ZM12 14L7 9',
  ed: 'M4 10V4H10M14 20H20V14M4 4L10 10M20 20L14 14',
  es: 'M10 4V10H4M20 14H14V20M4 4L10 10M20 20L14 14',
  replay: 'M3 4V10H9M4 9A9 9 0 1 1 5 18',
  zoom: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15L21 21M10 7V13M7 10H13',
  full: 'M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15',
  chart: 'M4 20V10M10 20V4M16 20V13M21 20H3',
  wall: 'M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5M12 3V7M21 12H17',
  offline: 'M12 3V15M7 10L12 15 17 10M4 20H20',
  folder: 'M3 6H10L12 9H21V19H3Z',
  prev: 'M15 5L8 12 15 19M5 5V19', next: 'M9 5L16 12 9 19M19 5V19',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name }: { name: IconName }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d={PATHS[name]} /></svg>
);
