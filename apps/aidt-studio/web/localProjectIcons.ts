// Stroke icons for the standalone Studio, which does not load the React shell.
const paths = {
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 20v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1m0-16a4 4 0 0 1 0 8m2 2a6 6 0 0 1 4 6"/>',
  link: '<path d="M10 13a5 5 0 0 0 7 .5l3-3a5 5 0 0 0-7-7l-1.5 1.4M14 11a5 5 0 0 0-7-.5l-3 3a5 5 0 0 0 7 7l1.5-1.4"/>',
  refresh: '<path d="M3 10a9 9 0 0 1 15-5l3 3m0-5v5h-5m5 6a9 9 0 0 1-15 5l-3-3m0 5v-5h5"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  addMember: '<circle cx="9" cy="7" r="4"/><path d="M2 21a7 7 0 0 1 12-5m1 2h7m-3.5-3.5v7"/>',
  back: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  enter: '<path d="M6 18 18 6M7 6h11v11"/>',
  edit: '<path d="M16 4a2.8 2.8 0 0 1 4 4L8 20l-6 2 2-6zM14 6l4 4"/>',
  book: '<path d="M12 6C9 3 5 4 2 4v15c3 0 7-1 10 2 3-3 7-2 10-2V4c-3 0-7-1-10 2v15"/>',
  folder: '<path d="M3 18V6a2 2 0 0 1 2-2h4l3 3h7a2 2 0 0 1 2 2v2M3 18l3-7h16l-3 8a2 2 0 0 1-2 1H5a2 2 0 0 1-2-2Z"/>',
  groups: '<path d="M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5"/>',
};

export function icon(name: keyof typeof paths, size = 16) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
}
