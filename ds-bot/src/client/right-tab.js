// The Bot panel as a page type of DSH's right Sidebar.
//
// The shell's right column is a tab host: a plugin declares a page type in
// `sidebarRightTabs` and renders its body into the keyed `sidebar.right.pane.tab`
// seat. Living there instead of in our own fixed aside means the column and its
// divider keep owning the geometry, links open beside us, and neither side has to
// fold the other away.
import { Component, createElement as h, useSyncExternalStore } from 'react'
import { BotPanel } from './browser-pane.js'

/** Registration id of our page type; also the keyed seat key. */
export const BOT_TAB_ID = '@ds-bot/panel'
/** Page type kind the shell dispatches on. */
export const BOT_TAB_KIND = 'botpanel'

/** Turn one of our stores into the selector hook the panel's children expect. */
const hookFor = (source) => (selector) => useSyncExternalStore(source.subscribe, () => selector(source.getSnapshot()))

/**
 * Keep a failing panel from blanking the whole column: say what broke, in place.
 */
class TabBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error) {
    console.error('[ds-bot] the right-column panel failed:', error)
  }

  render() {
    if (this.state.error === null) return this.props.children
    return h('div', { className: 'bt-tab-error', role: 'alert' },
      h('strong', null, 'Bot 面板渲染失败'),
      h('pre', null, String(this.state.error?.stack ?? this.state.error)))
  }
}

/**
 * Declare the page type and its body. The returned handle lets the surface open the
 * tab; `available` stays false on a shell with no right Sidebar, where the surface
 * keeps its own aside.
 */
export function installRightTab(ctx, deps) {
  const handle = { available: false, open: null }
  const useUi = hookFor(deps.ui)
  const useRoster = hookFor(deps.roster)
  const useActivity = hookFor(deps.activity)
  const useWork = hookFor(deps.work)
  const useBrowserTabs = hookFor(deps.browserTabs)
  const useBrowserPages = hookFor(deps.browserPages)
  const useBrowserHolds = deps.browserHolds ? hookFor(deps.browserHolds) : undefined
  const useComputer = deps.computer ? hookFor(deps.computer) : undefined
  const Panel = (props) => {
    const ui = useUi(value => value)
    const roster = useRoster(value => value)
    // The tab outlives a details toggle: with nothing selected it still shows the
    // conversation's own subject, the way the drawer did before it became a tab.
    const subject = ui.details ?? (typeof props.sessionId === 'string' ? props.sessionId : null)
    if (subject === null) return h('div', { className: 'bt-tab-empty' }, deps.t('Nothing is open'))
    return h(BotPanel, {
      pane: { id: subject, view: ui.view ?? 'details', renaming: ui.renaming, tab: ui.tab, side: ui.side },
      leaving: false, room: 0, overlay: false, embedded: true,
      roster, actions: deps.actions,
      useSessions: props.useSessions, useSessionStatus: props.useSessionStatus,
      useActivity, useWork, useBrowserTabs, useBrowserPages, useBrowserHolds,
      useComputer: props.useComputer ?? useComputer,
    })
  }
  const Body = (props) => h(TabBoundary, null, h(Panel, props))
  ctx.inject(['sidebarRight', 'sidebarRightTabs'], (scope) => {
    scope.effect(() => scope.sidebarRightTabs.register({
      id: BOT_TAB_ID,
      kind: BOT_TAB_KIND,
      multiple: false,
      priority: 'extension',
      title: () => deps.t('Bot panel'),
    }), 'ds-bot: right tab type')
    scope.effect(() => scope.slots.inject('sidebar.right.pane.tab', () => scope.slots.register({
      name: 'sidebar.right.pane.tab',
      key: BOT_TAB_ID,
    }, Body)), 'ds-bot: right tab body')
    handle.available = true
    handle.open = () => {
      try {
        scope.sidebarRight.openTab(BOT_TAB_KIND, { params: {} })
      } catch (error) {
        console.error('[ds-bot] opening the Bot panel tab failed:', error)
      }
    }
  })
  return handle
}
