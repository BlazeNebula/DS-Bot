// The shell lets the user drag the transcript column wider, and remembers it under
// `dsh.conversation.contentWidth`. The Bot surface pins that column to a fixed 960px
// instead, so the same drag has no effect here. This module reads that same stored
// preference with the shell's own floor and edge budget and republishes the width as
// `--bt-chat-content-width`, then puts the two drag handles back so the width can be
// changed from the Bot surface too. A width dragged on either surface therefore
// applies to both.

/** localStorage key the shell uses for the dragged transcript width, in px. */
const WIDTH_PREF_KEY = 'dsh.conversation.contentWidth'

/** The shell's floor for a dragged content width. */
const CONTENT_MIN = 640

/** Horizontal room the shell keeps for both handles and their safe edge zones. */
const CONTENT_EDGE_BUDGET = 176

/** Width the Bot surface used before this was adjustable. */
const DEFAULT_WIDTH = 960

/** The conversation body the shell measures for its own width handles. */
const COLUMN = '[data-conversation-content]'

/** Read the persisted width preference, or null when absent or corrupt. */
export function readContentWidthPreference() {
  try {
    const raw = localStorage.getItem(WIDTH_PREF_KEY)
    if (raw === null) return null
    const value = Number(raw)
    return Number.isFinite(value) && value > 0 ? value : null
  } catch {
    return null
  }
}

/**
 * Resolve the width to show for a column of `columnWidth` px: the shell's own clamp
 * once a preference exists, and the Bot surface's previous fixed width until then.
 */
export function resolveContentWidth(columnWidth, preference) {
  if (preference === null) return Math.max(0, Math.min(DEFAULT_WIDTH, columnWidth))
  const max = Math.max(CONTENT_MIN, columnWidth - CONTENT_EDGE_BUDGET)
  return Math.min(Math.max(preference, CONTENT_MIN), max)
}

/**
 * Publish `--bt-chat-content-width` from the stored preference and mount the two
 * draggable edges. Returns a disposer.
 */
export function installContentWidth() {
  const root = document.documentElement
  const grips = new Map()
  let frame = null
  let disposed = false

  const column = () => document.querySelector(COLUMN)

  // The shell derives its column width from its own variable, and a shell update began
  // defining that on the conversation element itself, so a stylesheet override of ours
  // no longer reaches the column. Writing the width inline on that element wins whatever
  // the stylesheet says, and answering the shell's own variable keeps our drag and the
  // shell's bookkeeping in step.
  let written = null
  const apply = (node, width) => {
    root.style.setProperty('--bt-chat-content-width', `${width}px`)
    node.style.setProperty('--dsh-chat-content-width', `${width}px`)
    node.style.setProperty('--dsh-chat-user-width', `${width}px`)
    written = node
  }
  const release = () => {
    if (written === null) return
    written.style.removeProperty('--dsh-chat-content-width')
    written.style.removeProperty('--dsh-chat-user-width')
    written = null
  }

  const place = (node, width) => {
    const box = node.getBoundingClientRect()
    const left = box.left + Math.max(0, (box.width - width) / 2)
    // The strip sits wholly in the gutter and the rule is centred in it, so the rule
    // stands half a strip clear of the text instead of merging with its edge. Another
    // half strip of clearance keeps the pointer target off the last character of a
    // line: a strip flush with the column edge swallows a selection drag that starts
    // at the end of the text and turns it into a width drag.
    for (const [side, grip] of grips) {
      const strip = grip.offsetWidth || 24
      const clear = Math.round(strip / 2)
      grip.style.top = `${box.top}px`
      grip.style.height = `${box.height}px`
      grip.style.left = side === 'left' ? `${left - strip - clear}px` : `${left + width + clear}px`
    }
  }

  const publish = () => {
    if (disposed) return
    const node = column()
    if (node === null) return
    const width = resolveContentWidth(node.offsetWidth, readContentWidthPreference())
    apply(node, width)
    place(node, width)
  }

  const schedule = () => {
    if (frame !== null || disposed) return
    frame = requestAnimationFrame(() => {
      frame = null
      publish()
    })
  }

  const persist = (width) => {
    try {
      localStorage.setItem(WIDTH_PREF_KEY, `${Math.round(width)}`)
    } catch {
      // A blocked storage area only costs the preference, not the drag.
    }
  }

  const onPointerDown = (side, event) => {
    if (event.button !== 0) return
    const node = column()
    if (node === null) return
    const grip = event.currentTarget
    event.preventDefault()
    grip.setPointerCapture(event.pointerId)
    grip.toggleAttribute('data-dragging', true)
    const origin = event.clientX
    const box = node.getBoundingClientRect()
    const base = resolveContentWidth(node.offsetWidth, readContentWidthPreference())
    let latest = base
    const move = (moveEvent) => {
      const dx = moveEvent.clientX - origin
      const outward = side === 'right' ? dx : -dx
      latest = resolveContentWidth(box.width, base + outward * 2)
      apply(node, latest)
      place(node, latest)
    }
    const finish = (commit) => {
      grip.removeEventListener('pointermove', move)
      grip.removeEventListener('pointerup', up)
      grip.removeEventListener('pointercancel', cancel)
      grip.removeEventListener('lostpointercapture', cancel)
      grip.removeAttribute('data-dragging')
      if (commit) persist(latest)
      publish()
    }
    const up = () => finish(true)
    const cancel = () => finish(false)
    grip.addEventListener('pointermove', move)
    grip.addEventListener('pointerup', up)
    grip.addEventListener('pointercancel', cancel)
    grip.addEventListener('lostpointercapture', cancel)
  }

  // The visible rule is a 72px window centred on the pointer, the way the shell's own
  // handle fades in and out along the transcript instead of showing a fixed stub.
  const track = (event) => {
    const grip = event.currentTarget
    const box = grip.getBoundingClientRect()
    grip.style.setProperty('--bt-wgrip-y', `${Math.round(event.clientY - box.top)}px`)
  }

  // Dragging must not be the only way to change the width, so each handle also answers
  // to the arrow keys: right widens, left narrows, Shift takes a longer step.
  const nudge = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    const node = column()
    if (node === null) return
    event.preventDefault()
    const step = event.shiftKey ? 64 : 16
    const outward = event.key === 'ArrowRight' ? step : -step
    const base = resolveContentWidth(node.offsetWidth, readContentWidthPreference())
    const next = resolveContentWidth(node.offsetWidth, base + outward * 2)
    apply(node, next)
    persist(next)
    place(node, next)
  }

  for (const side of ['left', 'right']) {
    const grip = document.createElement('div')
    grip.className = 'bt-wgrip'
    grip.dataset.side = side
    grip.tabIndex = 0
    grip.setAttribute('role', 'separator')
    grip.setAttribute('aria-orientation', 'vertical')
    grip.setAttribute('aria-label', 'Resize the conversation column')
    grip.addEventListener('pointerenter', track)
    grip.addEventListener('pointermove', track)
    grip.addEventListener('pointerdown', (event) => onPointerDown(side, event))
    grip.addEventListener('keydown', nudge)
    document.body.appendChild(grip)
    grips.set(side, grip)
  }

  publish()
  // The conversation mounts, remounts and resizes under us. A mutation observer would
  // republish on every streamed token, so the mount is caught by the slow poll instead
  // and real size changes by the resize listeners.
  window.addEventListener('resize', schedule)
  window.addEventListener('storage', schedule)
  const poll = setInterval(schedule, 1000)

  return () => {
    disposed = true
    window.removeEventListener('resize', schedule)
    window.removeEventListener('storage', schedule)
    clearInterval(poll)
    if (frame !== null) cancelAnimationFrame(frame)
    for (const grip of grips.values()) grip.remove()
    grips.clear()
    release()
    root.style.removeProperty('--bt-chat-content-width')
  }
}
