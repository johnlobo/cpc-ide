import { useEffect } from 'react'

/** Con el dedo se pinta, así que los lienzos se desplazan arrastrando con dos. */
export function useTwoFingerPan(ref) {
  useEffect(() => {
    const element = ref.current
    if (!element) return
    let last = null
    const middle = ({ touches: [a, b] }) => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 })
    const update = event => { last = event.touches.length === 2 ? middle(event) : null }
    const move = event => {
      if (!last || event.touches.length !== 2) return
      event.preventDefault()
      const next = middle(event)
      element.scrollBy(last.x - next.x, last.y - next.y)
      last = next
    }
    element.addEventListener('touchstart', update)
    element.addEventListener('touchend', update)
    element.addEventListener('touchcancel', update)
    element.addEventListener('touchmove', move, { passive: false })
    return () => {
      element.removeEventListener('touchstart', update)
      element.removeEventListener('touchend', update)
      element.removeEventListener('touchcancel', update)
      element.removeEventListener('touchmove', move)
    }
  }, [ref])
}
