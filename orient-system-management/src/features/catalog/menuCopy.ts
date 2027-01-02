export const menuCopy = {
  start: "Ordenar menú",
  finish: "Finalizar ordenación",
  success: "Orden del menú actualizado.",
  leave: "¿Salir y descartar los cambios de orden del menú?",
  error: "No se pudo cargar el menú.",
  empty: "Todavía no hay productos ni categorías en el menú.",
  emptyGroup: "Categoría sin productos asignados",
  count: (n: number) => (n === 1 ? "1 producto" : n + " productos"),
  up: "Subir",
  down: "Bajar",
  grip: "Reordenar",
  position: (name: string, index: number, total: number) =>
    name + ", posición " + index + " de " + total,
  capacity: "Capacidad máxima del menú",
  categoryLimit:
    "El menú alcanzó su capacidad máxima. Eliminá una categoría o quitá un producto del menú para liberar espacio.",
  productLimit:
    "El menú alcanzó su capacidad máxima. Liberá espacio o guardá este producto fuera del menú.",
  ok: "OK",
};
