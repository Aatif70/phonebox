// The widget registry: W[type] = { needs: [data kinds], bare?, create(box, ctx) -> { update(kind), destroy() } }.
// On its own so the widget modules can fill it while main.js is still loading.
export const W = {};
// Optional hooks a look can set (widgets/depth-pages.js): pages(list) -> list rewrites the page list when the layout is
// built; alias maps an old page reference to the page that now stands for it.
export const HOOKS = {};
