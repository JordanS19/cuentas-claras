/** Reparte un rectángulo de modo que el área de cada bloque sea proporcional a su valor. */
export interface Block<T> { item: T; /** Porcentajes del contenedor. */ x: number; y: number; w: number; h: number }
interface Weighted<T> { item: T; value: number }

/**
 * Divide la lista en dos mitades de peso parecido y corta por el lado más largo.
 * `ratio` es ancho/alto real del contenedor, para que los bloques no queden como tiras.
 */
export function treemap<T>(items: Weighted<T>[], ratio: number): Block<T>[] {
  const out: Block<T>[] = [];
  const place = (list: Weighted<T>[], x: number, y: number, w: number, h: number) => {
    if (!list.length) return;
    if (list.length === 1) { out.push({ item: list[0]!.item, x, y, w, h }); return; }
    const total = list.reduce((s, i) => s + i.value, 0);
    let cut = 1, first = list[0]!.value;
    while (cut < list.length - 1 && Math.abs(total / 2 - (first + list[cut]!.value)) < Math.abs(total / 2 - first)) first += list[cut++]!.value;
    const share = first / total;
    const [a, b] = [list.slice(0, cut), list.slice(cut)];
    if (w * ratio >= h) { place(a, x, y, w * share, h); place(b, x + w * share, y, w * (1 - share), h); }
    else { place(a, x, y, w, h * share); place(b, x, y + h * share, w, h * (1 - share)); }
  };
  place(items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value), 0, 0, 100, 100);
  return out;
}

/** Mapa de dos niveles: primero los grupos y, dentro de cada uno, sus elementos. */
export function groupedTreemap<T>(groups: Weighted<T>[][], ratio: number): Block<T>[] {
  const weighted = groups.map((g) => ({ item: g, value: g.reduce((s, i) => s + Math.max(0, i.value), 0) }));
  return treemap(weighted, ratio).flatMap((g) =>
    treemap(g.item, ratio * (g.w / g.h)).map((b) => ({ item: b.item, x: g.x + (b.x * g.w) / 100, y: g.y + (b.y * g.h) / 100, w: (b.w * g.w) / 100, h: (b.h * g.h) / 100 })));
}
