import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Desplaza una tira horizontal para dejar centrado ese elemento, sin mover la página.
 * Mide con rectángulos y no con `offsetLeft`: ese valor se cuenta desde el ancestro
 * posicionado (no desde la tira) y en pantallas anchas corría la tira de más.
 */
export function centerInScroller(scroller: HTMLElement, element: HTMLElement) {
  const scrollerRect = scroller.getBoundingClientRect()
  const elementRect = element.getBoundingClientRect()

  scroller.scrollTo({
    left: scroller.scrollLeft + elementRect.left - scrollerRect.left - (scroller.clientWidth - elementRect.width) / 2,
    behavior: "smooth",
  })
}
