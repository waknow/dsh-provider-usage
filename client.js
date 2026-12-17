/**
 * Browser half of `@local/dsh-provider-usage` (dsh.client bundle,
 * ModuleLoader factory format — hand-written, no build step).
 *
 * Registers one entry in `conversation.input.right`: a ring that sits
 * directly left of the composer's model selector, behind that provider's
 * brand mark, and shows the highest used subscription window of the provider
 * the Session's current model runs on. Clicking it opens a panel with every
 * window, the dollar allowance, the end-of-period projection, and the tokens
 * used so far.
 *
 * The bundle only reads `/provider-usage/state` (Host half owns discovery,
 * credentials, and upstream calls), so no secret ever reaches the page.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-provider-usage',
  factory: function (require) {
    var React = require('react')
    var ReactDOM = require('react-dom')
    var h = React.createElement
    var Fragment = React.Fragment
    var useState = React.useState
    var useEffect = React.useEffect
    var useMemo = React.useMemo
    var useRef = React.useRef
    var useSyncExternalStore = React.useSyncExternalStore

    /** Locale namespace owned by this bundle. */
    var NS = 'provider-usage'
    /** The Host route this bundle reads (document-relative: the GUI uses <base href="./">). */
    var ROUTE = 'provider-usage/state'
    /** Explicit Control Key configuration route (same document-relative base). */
    var KEY_ROUTE = 'provider-usage/opendesign-key'
    /** Poll cadence; the Host reuses a snapshot for the same interval. */
    var POLL_MS = 60000
    /** Client-side guard in case a probe hangs. */
    var FETCH_TIMEOUT_MS = 9000
    /** Injected stylesheet id, so a reload never stacks copies. */
    var STYLE_ID = 'dsh-provider-usage-style'

    /**
     * Provider brand marks, embedded because the browser half is one file with
     * no asset route. Both are alpha masks, so the glyph follows the trigger
     * color in either theme rather than hard-coding a brand color.
     */
    var LOGO_OPENDESIGN = 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iODIiIGhlaWdodD0iODIiIHZpZXdCb3g9IjAgMC43MjY1NjIgODIgODIiIGZpbGw9Im5vbmUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+CjxwYXRoIGQ9Ik00MSAwLjcyNjU2MkM3Ni41NzUzIDAuNzI2NTYyIDgyIDYuMTUxMjEgODIgNDEuNzI2NkM4MiA3Ny4zMDE5IDc2LjU3NTMgODIuNzI2NiA0MSA4Mi43MjY2QzUuNDI0NjUgODIuNzI2NiAwIDc3LjMwMTkgMCA0MS43MjY2QzAgNi4xNTEyMSA1LjQyNDY1IDAuNzI2NTYyIDQxIDAuNzI2NTYyWk00MC44OTA2IDE2LjQyNThDMjYuOTE2NCAxNi40MjU4IDE1LjU4NzkgMjcuNzU0MyAxNS41ODc5IDQxLjcyODVDMTUuNTg3OSA0Ni43NzU3IDE1LjU4NzkgNTguMDIxOSAxNS41ODc5IDYzLjY2NUMxNS41ODggNjUuNTI4MSAxNy4wOTEgNjcuMDMxMiAxOC45NTQxIDY3LjAzMTJINDAuODkwNkM1NC44NjQ3IDY3LjAzMTEgNjYuMTkzMiA1NS43MDI2IDY2LjE5MzQgNDEuNzI4NUM2Ni4xOTM0IDI3Ljc1NDQgNTQuODY0NyAxNi40MjU5IDQwLjg5MDYgMTYuNDI1OFpNNDAuODkwNiAyMS40ODYzQzUyLjA2OTkgMjEuNDg2NCA2MS4xMzI4IDMwLjU0OTIgNjEuMTMyOCA0MS43Mjg1QzYxLjEzMjcgNTIuOTA3OCA1Mi4wNjk5IDYxLjk3MDYgNDAuODkwNiA2MS45NzA3QzI5LjcxMTMgNjEuOTcwNyAyMC42NDg1IDUyLjkwNzggMjAuNjQ4NCA0MS43Mjg1QzIwLjY0ODQgMzAuNTQ5MSAyOS43MTEzIDIxLjQ4NjMgNDAuODkwNiAyMS40ODYzWk0zMi42NDQ1IDMyLjI1NDlDMzEuOTkyMSAzMi4wMDI3IDMxLjM1MDMgMzIuNjQ2OSAzMS41OTk2IDMzLjMwMzdMMzkuMzE0NSA1My42MDQ1QzM5LjYzNDUgNTQuNDQ2OCA0MC44NzcgNTQuMjE2MiA0MC44NzcgNTMuMzE0NVY0MS42ODM2SDUyLjY2NUM1My41NjA1IDQxLjY4MzYgNTMuNzkwOCA0MC40MzY4IDUyLjk1NTEgNDAuMTEzM0wzMi42NDQ1IDMyLjI1NDlaIiBmaWxsPSIjMDAwIi8+Cjwvc3ZnPgo='
    var LOGO_OPENCODE = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCA1MTIgNTEyJz48cGF0aCBmaWxsPScjMDAwJyBmaWxsLXJ1bGU9J2V2ZW5vZGQnIGQ9J00zODQgNDE2SDEyOFY5NkgzODRWNDE2Wk0zMjAgMTYwSDE5MlYzNTJIMzIwVjE2MFonLz48cGF0aCBmaWxsPScjMDAwJyBmaWxsLW9wYWNpdHk9Jy41JyBkPSdNMzIwIDIyNFYzNTJIMTkyVjIyNEgzMjBaJy8+PC9zdmc+'
    var LOGO_OLLAMA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACsAAAA4CAYAAABkHwH1AAAHGElEQVR42s2ZW4hVZRTHf2ef44yjjdlohIllZYVZEBmkFpFdXooa60HtAgUWVNBL0O1FKCioXhKjlyC7gCWkD2FqQlKSJpIaTZpamV2MmrDMaUady9m9/Ff8+9jnzJlpzPlg2Me91/qv9a1vfesmFK+Snq3AcuAgcAB4HmhOaIa6gq9ZeAeEv1zyhoRdAjJgPLAZyJO/dRKUDUPhwG4WToq9WXIbxi7ruUwAJwwsfj+X0Da6gv65OtjLGsXO9JwOHAf6BLDGLNEL9ADTEp5GsaeJv9dOao1+90nu9EawK3o+IeYB4Ih8aTJwFOjXtycTHj/qUsExBt2T4u8X3mThH5G8XPKLsAt3vwmoivF1+75C76rAFuMpCzgrwKvoe3zbYtgrjPZ1w940mGXDEhOATvOlxWapBfb+KHB2DQuOLfC5DJgivsBYYNiL7X2n9PhXZKgkyubyqUl6lwMdegLskk+N1dGdBfwMXA3cAswV/1igWyHpE/nlDikb4em48AI75JQkfxqw2/QqvKnzbYe/y6dijVFcjON6GdhQEIKK/t4FXjQXOAA0GfZkyQv6+fWiQrxsN4aDQEviP9vsguQFv4v+BgpotyW4LZIXdO2pspU6vovCy4AYyrLKUfveJ2uXgT067s+AP3WUc4CbgfNF32/4R+1SDuivt4YeDVs23dC6JIjvBxZJ6aI1DngAOJTwrSu4mEO2rFuuFbhQz/OAqbpEVfnbe8B9wB8JXm6W6QFeBdYD7+gyVoXzqDbxnU6jtYYehTG2BMw0v+pPQo3731ZTrjJIPRBWPx3YJ4xqgvtHInem1RI13eAM3cpqcjFShWcOsT4Iha8b5CJWgcPSoxA/jmy8QlHVcneumNkha36jEDScQiazbPW1stmepKDplfwN0udfly1MPQ74yBhyKfYwcK4JGjNC9ewY2/AM4DElGJf/kfT6p2QM66wUwTE935SPFQkarqKD4UwB3k/0WJmeYoSr4wUFRiWpov6rokUKZ4ml1yX63O7K7LQL1aGwlA2hVh2pFdZrA35SVKiqvgDghiQk3dxILXkSV8h9wPQ6BsxCxUjcxN1J7VkUh+vd9KhrKwV1bL2erKh4bwV+Md2eyICrjPAD7SQrYI4gXlRgZ+ZG/fYXcTOrwRfVm9+JkNEFfGz0cytKoVhNma7ceqff5PTuYwP6PRW4XP1Ti47uIPC5UmpKX1XdeybwYw3rfgEstL6Qw2bq2ww0GJqAVUoMe4HZeh++NVffj9TISkf0fW4SXWYLr1vfm0xmYD9kOPsBfrUXdxtgMCyxzjMH1tqRPW3vc+BbxcmVen5r3/pEH5Zbm+AuMUPFhh43/i+RqePFswXKvqJvXXqu0vvlxvc+cKOlRyx932iBPhcfwnHcV0x2OWkic6VfVtjl2WG7C1eYZ5VXJ3CB+q0AWdpgSFpqPLcIp9Oaz3kmO5M/f288zwDcmsTZmxK/RcCLbPiwSxt8zfJ8WTXvEuBK4H41lGU7pdckY5ddmkXCD/cIq95nevULk2bF1/iwVzm61rAi6t0TwEU2u/LhSPjhXTaEy0R/QvyX1Ii5JeAcFTVR325ywjtU6fSaD3pJl5nAa0XznXWnIWgi8JaUfUkhzJNJk/hy4Tiuy9tgm+5Rd/EP0AdqKyoimpjE2Krl6R4r0ieYu5QVpjqE86libWbfJ1hR3ZPgurxW/Q7MnX7CD9pOqsD1BcV1EJ+mIJ4DT9kNbhL9fN3iy/XvJvPZp8T3o3DSKq5s9UrV3OkhV2JrMn+tNWcqJ8O1Hl2kRtb9ovehXrlON+Hz262xqYut0PX5U7lO4THGgnoObJQyV+riXKZnRIWNRrtW/LUKo3LBXO2Y9OTeZFzUNkiRHRGiWQG+r8HxUZ/om2tEmdTd2pJx0r0V4FIj/EoEhcOwZCZwAngEeAO4E7hGIacpmej8oOL5bU1raBD/d+kTyeLSimJqrB/Mbwbq+F9u1vnMlGhNJjN9SqdpWZg30AUPSJ9QdkpF3WOsriH0WbnVnplCUFed6r9qIarR/szxxlXkvF540MDOfbkSpRqb6h9ia5Mn+gAcq6h1iHWuKTCclTMyq5roA/BLlnQHs2zqPVIt93Bb9EnRJHoXM8NSXw7cM0q623usR+uRngB8aL7XoRtdOgXWLdnUscN0+tCJ2pMZ0wvDHLyN1JDjhUSf9jQXrzez/9VAJjtZvtom+eGW60PPCNJNGsLFbf5efnIq3KBH8iO6nC798lpusPAUu8HCWm6A8nuYfXudEvH/WCF3u7nlG/GhAlxhR756lCi72lzjCqCSaXzjI6SdI5yNhpsFd9q7qcCZmW7feEtzh0aJsocs7Y4H2jLrQLFucjSsbukTrtGS2f+OxLCieZQoO9ZSbxXozTTC6bYdzBolhcwsC2XdQGcou8+I54wSZefYu31A59/8mp+OtNHvZAAAAABJRU5ErkJggg=='

    var CSS = [
      '.dsh-pu-root{position:relative;display:inline-flex;align-items:center;flex:none}',
      '.dsh-pu-trigger{display:inline-flex;align-items:center;gap:5px;flex:none;height:28px;padding:0 6px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-tertiary);font-family:inherit;font-size:var(--dsh-content-font-size-secondary,13px);font-variant-numeric:tabular-nums;line-height:20px;white-space:nowrap;cursor:pointer;transition:background .12s ease,color .12s ease}',
      '.dsh-pu-trigger:hover,.dsh-pu-trigger[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}',
      '.dsh-pu-trigger:focus-visible{outline:2px solid var(--dsw-alias-border-selected);outline-offset:1px}',
      '.dsh-pu-glyph{display:block;flex:none;overflow:visible}',
      '.dsh-pu-logo{display:block;flex:none;width:14px;height:14px;background-color:currentColor;opacity:.9;-webkit-mask-position:center;mask-position:center;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat;-webkit-mask-size:contain;mask-size:contain}',
      '.dsh-pu-logo--opencode{-webkit-mask-image:url("' + LOGO_OPENCODE + '");mask-image:url("' + LOGO_OPENCODE + '")}',
      '.dsh-pu-logo--ollama{-webkit-mask-image:url("' + LOGO_OLLAMA + '");mask-image:url("' + LOGO_OLLAMA + '")}',
      '.dsh-pu-logo--opendesign{-webkit-mask-image:url("' + LOGO_OPENDESIGN + '");mask-image:url("' + LOGO_OPENDESIGN + '")}',
      '.dsh-pu-logo--generic{display:grid;place-items:center;background-color:var(--dsw-alias-bg-layer-2,#fff);color:var(--dsw-alias-label-secondary);border-radius:4px;font-size:9px;font-weight:600;line-height:1;text-transform:uppercase}',
      '.dsh-pu-track{fill:none;stroke:var(--dsw-alias-border-l3);stroke-width:2}',
      '.dsh-pu-fill{fill:none;stroke-width:2;stroke-linecap:round;transition:stroke-dasharray .2s ease}',
      '.dsh-pu-tip{position:absolute;left:50%;bottom:calc(100% + 8px);transform:translateX(-50%);padding:5px 9px;border-radius:8px;background:var(--dsw-alias-tooltip-bg,#1c1f24);color:var(--dsw-alias-tooltip-label,#fff);font-size:12px;line-height:18px;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .12s ease;z-index:1200;box-shadow:0 4px 16px rgba(0,0,0,.18)}',
      '.dsh-pu-root:hover .dsh-pu-tip,.dsh-pu-trigger:focus-visible + .dsh-pu-tip{opacity:1}',
      '.dsh-pu-root[data-open="true"] .dsh-pu-tip{opacity:0}',
      '.dsh-pu-panel{position:fixed;z-index:1250;box-sizing:border-box;padding:12px 12px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-2,#fff));backdrop-filter:var(--dsw-menu-backdrop-filter,blur(12px));box-shadow:var(--dsw-elevation-prominent,0 8px 32px rgba(0,0,0,.22));font-size:12px;line-height:20px;color:var(--dsw-alias-label-secondary);overflow-y:auto;overscroll-behavior:contain}',
      '.dsh-pu-head{display:flex;align-items:center;gap:6px;margin-bottom:2px}',
      '.dsh-pu-title{font-weight:600;color:var(--dsw-alias-label-primary);font-size:13px}',
      '.dsh-pu-updated{margin-left:auto;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}',
      '.dsh-pu-refresh{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;padding:0;border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer}',
      '.dsh-pu-refresh:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}',
      '.dsh-pu-refresh[disabled]{cursor:default;opacity:.55}',
      '.dsh-pu-refresh.is-spinning svg{animation:dsh-pu-spin .9s linear infinite}',
      '@keyframes dsh-pu-spin{to{transform:rotate(360deg)}}',
      '.dsh-pu-provider{padding:8px 0 2px}',
      '.dsh-pu-provider + .dsh-pu-provider{border-top:1px solid var(--dsw-alias-border-l1)}',
      '.dsh-pu-provider-head{display:flex;align-items:center;gap:6px;margin-bottom:2px}',
      '.dsh-pu-provider-name{font-weight:500;color:var(--dsw-alias-label-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.dsh-pu-sub{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:18px;margin:-1px 0 2px}',
      '.dsh-pu-badge{margin-left:auto;padding:0 6px;border-radius:999px;background:var(--dsw-alias-state-error-secondary,rgba(255,77,79,.12));color:var(--dsw-alias-state-error-primary);font-size:11px;line-height:18px;white-space:nowrap}',
      '.dsh-pu-window{padding:4px 0 2px}',
      '.dsh-pu-window-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px}',
      '.dsh-pu-window-label{color:var(--dsw-alias-label-secondary)}',
      '.dsh-pu-window-pct{font-weight:600;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}',
      '.dsh-pu-bar{margin:5px 0 3px;height:5px;border-radius:999px;background:var(--dsw-alias-border-l3);overflow:hidden}',
      '.dsh-pu-bar-fill{height:100%;min-width:2px;border-radius:999px;transition:width .25s ease}',
      '.dsh-pu-meta{display:flex;justify-content:space-between;gap:12px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:18px;font-variant-numeric:tabular-nums}',
      '.dsh-pu-proj{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:18px}',
      '.dsh-pu-tokens{margin-top:2px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:18px}',
      '.dsh-pu-error{color:var(--dsw-alias-state-error-primary);font-size:11px;line-height:18px;word-break:break-word}',
      '.dsh-pu-mismatch{margin-top:6px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}',
      '.dsh-pu-key{margin-top:8px;padding:10px 0 0;border-top:1px solid var(--dsw-alias-border-l1)}',
      '.dsh-pu-key-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px}',
      '.dsh-pu-key-title{font-weight:500;color:var(--dsw-alias-label-primary)}',
      '.dsh-pu-key-status{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;white-space:nowrap}',
      '.dsh-pu-key-status.is-ok{color:var(--dsw-alias-label-secondary)}',
      '.dsh-pu-key-actions{display:flex;align-items:center;gap:6px;margin-top:4px}',
      '.dsh-pu-key-form{display:flex;align-items:center;gap:6px}',
      '.dsh-pu-key-input{min-width:0;flex:1;height:28px;box-sizing:border-box;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px;line-height:20px}',
      '.dsh-pu-key-input:focus-visible{outline:2px solid var(--dsw-alias-border-selected);outline-offset:1px}',
      '.dsh-pu-key-input[disabled]{opacity:.55}',
      '.dsh-pu-key-btn{flex:none;height:28px;padding:0 10px;border:0;border-radius:8px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px;line-height:20px;cursor:pointer}',
      '.dsh-pu-key-btn:hover{background:var(--dsw-alias-interactive-bg-active,var(--dsw-alias-interactive-bg-hover))}',
      '.dsh-pu-key-btn[disabled]{cursor:default;opacity:.55}',
      '.dsh-pu-key-btn--quiet{background:transparent;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-pu-key-hint{margin-top:4px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}',
      '.dsh-pu-key-msg{margin-top:3px;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}',
      '.dsh-pu-key-msg.is-error{color:var(--dsw-alias-state-error-primary)}',
      '.dsh-pu-more{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;margin-top:8px;padding:8px 0 0;border:0;border-top:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:12px;line-height:18px;text-align:left;cursor:pointer}',
      '.dsh-pu-more:hover{color:var(--dsw-alias-label-primary)}',
      '.dsh-pu-more svg{flex:none;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-pu-sheet{position:fixed;inset:0;z-index:1300;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--dsw-alias-bg-mask-2,rgba(15,17,21,.32));backdrop-filter:blur(2px);animation:dsh-pu-fade .12s ease}',
      '.dsh-pu-dialog{display:flex;flex-direction:column;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);width:min(940px,calc(100vw - 32px));max-height:min(760px,calc(100vh - 48px));border:1px solid var(--dsw-alias-border-l2);border-radius:16px;background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-1));backdrop-filter:var(--dsw-menu-backdrop-filter,blur(24px));box-shadow:var(--dsw-elevation-prominent,0 12px 48px rgba(0,0,0,.28));overflow:hidden}',
      '.dsh-pu-dialog-head{display:flex;align-items:flex-start;gap:12px;padding:18px 20px 12px;border-bottom:1px solid var(--dsw-alias-border-l1)}',
      '.dsh-pu-dialog-title{font-size:15px;font-weight:600;line-height:22px;color:var(--dsw-alias-label-primary)}',
      '.dsh-pu-dialog-sub{margin-top:2px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;font-variant-numeric:tabular-nums}',
      '.dsh-pu-dialog-actions{margin-left:auto;display:flex;align-items:center;gap:6px}',
      '.dsh-pu-dialog-icon{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer}',
      '.dsh-pu-dialog-icon:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}',
      '.dsh-pu-dialog-icon[disabled]{cursor:default;opacity:.55}',
      '.dsh-pu-dialog-icon.is-spinning svg{animation:dsh-pu-spin .9s linear infinite}',
      '.dsh-pu-dialog-body{display:flex;flex-direction:column;gap:14px;padding:16px 20px 20px;overflow-y:auto;overscroll-behavior:contain}',
      '.dsh-pu-overview{display:flex;align-items:center;gap:18px;padding:16px 18px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-2,#fff)}',
      '.dsh-pu-gauge{position:relative;display:grid;place-items:center;flex:none;width:84px;height:84px}',
      '.dsh-pu-gauge svg{position:absolute;inset:0}',
      '.dsh-pu-gauge-value{position:relative;font-size:18px;font-weight:600;font-variant-numeric:tabular-nums;letter-spacing:-.02em;color:var(--dsw-alias-label-primary)}',
      '.dsh-pu-overview-body{min-width:0;flex:1}',
      '.dsh-pu-overview-title{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-pu-overview-amounts{font-size:17px;font-weight:600;line-height:24px;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}',
      '.dsh-pu-overview-note{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}',
      '.dsh-pu-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}',
      '.dsh-pu-chip{display:inline-flex;align-items:center;gap:6px;padding:1px 9px 1px 7px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;font-size:12px;line-height:20px;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-pu-chip b{color:var(--dsw-alias-label-primary);font-weight:600;font-variant-numeric:tabular-nums}',
      '.dsh-pu-chip-dot{width:7px;height:7px;border-radius:50%;flex:none}',
      '.dsh-pu-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px}',
      '.dsh-pu-card{padding:14px 16px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-2,#fff)}',
      '.dsh-pu-card .dsh-pu-provider{padding:0}',
      '.dsh-pu-dialog-foot{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:17px}',
      '@keyframes dsh-pu-fade{from{opacity:0}to{opacity:1}}',
      '@media (max-width:640px){.dsh-pu-sheet{padding:10px}.dsh-pu-dialog{max-height:calc(100vh - 20px)}.dsh-pu-overview{flex-direction:column;align-items:flex-start;gap:12px}}',
      '.dsh-pu-foot{margin-top:4px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}',
    ].join('\n')

    /** English copy. */
    var EN = {
      title: 'Model usage',
      refresh: 'Refresh usage',
      loading: 'Refreshing…',
      updated: '{time}',
      unavailable: 'Unavailable',
      'window.rolling': '5 hours',
      'window.weekly': 'Weekly',
      'window.monthly': 'Monthly',
      'window.allowance': 'Billing period',
      'ringLabel': '{provider} · {window} {percent}% used',
      'resetsIn': 'resets in {time}',
      'reset.days': '{days}d {hours}h',
      'reset.hours': '{hours}h {minutes}m',
      'reset.minutes': '{minutes}m',
      'reset.soon': 'resetting now',
      'projected': 'Projected by reset: {percent}%',
      'projectedAmount': 'Projected by reset: {percent}% ({amount})',
      'tokenTotal': 'Tokens this period: {total} ({input} in · {cached} cached · {output} out)',
      'tokenTotalOnly': 'Tokens this period: {total} (server-side, all clients)',
      'tokenTotalOnlyRequests': 'Tokens this period: {total} · {requests} requests (server-side, all clients)',
      'tokenUnavailable': 'Tokens this period: not published by the provider',
      'costPerMillion': 'Cost per million tokens: {amount}',
      'costUnavailable': 'Cost per million tokens: —',
      'openOverview': 'All providers & overview',
      'overviewTitle': 'Combined usage',
      'overviewNote': "Money-weighted over each provider's primary window · {providers} providers · {windows} windows",
      'overviewProjected': 'projected {amount}',
      'dialogFoot': 'Refreshes every 60 s · keys stay in the Host process; this view only reads the summary.',
      'close': 'Close',
      'subscription': 'Subscription {from} – {to}',
      'periodLabel': 'Billing period {from} – {to}',
      'mismatch': '{provider} publishes no usage API — showing the highest used provider',
      'mismatchError': '{provider}: {reason} — showing the highest used provider',
      'key.title': 'Open Design Control Key',
      'key.configured': 'Configured · {source}',
      'key.notConfigured': 'Not configured',
      'key.source.stored': 'DSH credential store',
      'key.source.env': 'environment variable',
      'key.source.cli': 'local Open Design sign-in',
      'key.source.none': 'not configured',
      'key.inputLabel': 'Open Design Control Key',
      'key.placeholder': 'vela_ctrl_…',
      'key.save': 'Save',
      'key.saving': 'Saving…',
      'key.change': 'Change',
      'key.cancel': 'Cancel',
      'key.clear': 'Clear',
      'key.hint': 'Stored in the DSH credential store; the inference API key is not used for quota.',
      'key.unavailable': 'The credential store is unavailable in this profile.',
      'key.saved': 'Control Key saved',
      'key.cleared': 'Control Key cleared',
      'key.invalid': 'Enter a Control Key (vela_ctrl_…), not an inference key.',
      'key.failed': 'Could not update the Control Key',
      'foot': 'Read from each provider usage API · refreshes every 60 s',
      'error.unauthorized': 'API key rejected or expired',
      'error.forbidden': 'No active subscription for this key',
      'error.rate-limited': 'Provider is rate-limiting the usage API',
      'error.timeout': 'Provider did not answer in time',
      'error.network': 'Network unreachable',
      'error.no-credential': 'No API key configured for this provider',
      'error.control-key-required': 'Open Design needs a Control Key (sign in with the vela CLI or configure one)',
      'error.no-subscription': 'No active subscription for this workspace',
      'error.invalid-key': 'Enter a Control Key (vela_ctrl_…), not an inference key.',
      'error.credentials-unavailable': 'The credential store is unavailable in this profile.',
      'error.write-failed': 'Could not update the Control Key',
      'error.invalid-response': 'Unrecognized usage response',
      'error.not-found': 'Usage endpoint not found',
      'error.upstream': 'Provider is failing right now',
      'error.unknown': 'Usage could not be read',
    }

    /** Chinese copy. */
    var ZH = {
      title: '模型用量',
      refresh: '刷新用量',
      loading: '刷新中…',
      updated: '{time}',
      unavailable: '不可用',
      'window.rolling': '5 小时',
      'window.weekly': '每周',
      'window.monthly': '每月',
      'window.allowance': '本期额度',
      'ringLabel': '{provider} · {window} 已用 {percent}%',
      'resetsIn': '{time}后重置',
      'reset.days': '{days} 天 {hours} 小时',
      'reset.hours': '{hours} 小时 {minutes} 分',
      'reset.minutes': '{minutes} 分钟',
      'reset.soon': '即将重置',
      'projected': '预计到期 {percent}%',
      'projectedAmount': '预计到期 {percent}%（{amount}）',
      'tokenTotal': '本期 token：合计 {total}（输入 {input} · 缓存 {cached} · 输出 {output}）',
      'tokenTotalOnly': '本期 token：合计 {total}（服务端口径，含所有客户端）',
      'tokenTotalOnlyRequests': '本期 token：合计 {total} · {requests} 次请求（服务端口径，含所有客户端）',
      'tokenUnavailable': '本期 token：该服务不提供 token 明细',
      'costPerMillion': '每百万 token：{amount}',
      'costUnavailable': '每百万 token：—',
      'openOverview': '全部服务与总览',
      'overviewTitle': '综合占用',
      'overviewNote': '按各服务主额度金额加权 · {providers} 个服务 · {windows} 个额度窗口',
      'overviewProjected': '预计到期 {amount}',
      'dialogFoot': '每 60 秒刷新 · 密钥只在 Host 进程内使用，这里只读取汇总结果。',
      'close': '关闭',
      'subscription': '订阅 {from} – {to}',
      'periodLabel': '本期 {from} – {to}',
      'mismatch': '当前模型服务（{provider}）没有用量接口，这里显示占用最高的服务',
      'mismatchError': '{provider}：{reason}，这里显示占用最高的服务',
      'key.title': 'Open Design 控制面密钥',
      'key.configured': '已配置 · {source}',
      'key.notConfigured': '未配置',
      'key.source.stored': 'DSH 凭据库',
      'key.source.env': '环境变量',
      'key.source.cli': '本机 Open Design 登录态',
      'key.source.none': '未配置',
      'key.inputLabel': 'Open Design Control Key',
      'key.placeholder': 'vela_ctrl_…',
      'key.save': '保存',
      'key.saving': '保存中…',
      'key.change': '更换',
      'key.cancel': '取消',
      'key.clear': '清除',
      'key.hint': '只写入 DSH 凭据库，不会回显；额度查询不使用推理 API key。',
      'key.unavailable': '当前 profile 没有可用的凭据服务。',
      'key.saved': '控制面密钥已保存',
      'key.cleared': '控制面密钥已清除',
      'key.invalid': '请填写控制面密钥（vela_ctrl_…），不是推理 API key。',
      'key.failed': '控制面密钥更新失败',
      'foot': '数据来自各服务用量接口，每 60 秒刷新',
      'error.unauthorized': 'API key 无效或已过期',
      'error.forbidden': '该 key 没有生效中的订阅',
      'error.rate-limited': '供应商正在限流用量接口',
      'error.timeout': '供应商响应超时',
      'error.network': '网络不可达',
      'error.no-credential': '该服务未配置 API key',
      'error.control-key-required': 'Open Design 需要控制面 Control Key（请先登录 vela CLI 或配置）',
      'error.no-subscription': '该工作区没有生效中的订阅',
      'error.invalid-key': '请填写控制面密钥（vela_ctrl_…），不是推理 API key。',
      'error.credentials-unavailable': '当前 profile 没有可用的凭据服务。',
      'error.write-failed': '控制面密钥更新失败',
      'error.invalid-response': '无法识别的用量响应',
      'error.not-found': '找不到用量接口',
      'error.upstream': '供应商服务暂时异常',
      'error.unknown': '无法读取用量',
    }

    /**
     * Pick a dictionary from the document language.
     * @returns {Record<string, string>} the dictionary.
     */
    function fallbackDictionary() {
      var lang = ''
      try {
        lang = String(document.documentElement.getAttribute('lang') || navigator.language || '')
      } catch (error) {
        lang = ''
      }
      return lang.toLowerCase().indexOf('zh') === 0 ? ZH : EN
    }

    /**
     * Fill one template's named placeholders.
     * @param {string} template - text with {name} slots.
     * @param {Record<string, unknown>} [vars] - slot values.
     * @returns {string} filled text.
     */
    function interpolate(template, vars) {
      if (vars === undefined || vars === null) return String(template)
      return String(template).replace(/\{(\w+)\}/g, function (match, name) {
        return Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
      })
    }

    /**
     * Build the translator for one registration: the locale seat wins when it
     * answers, otherwise the bundled dictionary covers the copy.
     * @param {{ t?: (key: string, vars?: Record<string, unknown>) => string }} props - slot props.
     * @returns {(key: string, vars?: Record<string, unknown>) => string} translator.
     */
    function translatorFor(props) {
      var dict = fallbackDictionary()
      var seat = props !== null && props !== undefined && typeof props.t === 'function' ? props.t : null
      return function (key, vars) {
        if (seat !== null) {
          var answered = seat(key, vars)
          if (typeof answered === 'string' && answered !== '' && answered !== key) return answered
        }
        var local = dict[key]
        return interpolate(local === undefined ? key : local, vars)
      }
    }

    /* ------------------------------------------------------------------ *
     * Shared snapshot store: one poller serves every mounted occurrence.
     * ------------------------------------------------------------------ */

    var view = { state: null, failure: null, loading: false, fetchedAt: 0 }
    var listeners = []
    var pending = null
    var bootProbed = false

    /** Notify every subscriber. */
    function emit() {
      var current = listeners.slice()
      for (var index = 0; index < current.length; index += 1) {
        try {
          current[index]()
        } catch (error) {
          // A listener must not break the others.
        }
      }
    }

    /**
     * Replace the view and notify.
     * @param {Record<string, unknown>} patch - changed fields.
     */
    function setView(patch) {
      view = Object.assign({}, view, patch)
      emit()
    }

    /**
     * Subscribe to view changes.
     * @param {() => void} listener - subscriber.
     * @returns {() => void} unsubscriber.
     */
    function subscribe(listener) {
      listeners.push(listener)
      return function () {
        var index = listeners.indexOf(listener)
        if (index >= 0) listeners.splice(index, 1)
      }
    }

    /** @returns {Record<string, unknown>} the current view. */
    function readView() {
      return view
    }

    /**
     * Read the Host snapshot once, deduplicating concurrent callers.
     * @param {boolean} [force] - bypass the Host cache.
     * @returns {Promise<void>} completion.
     */
    function probe(force) {
      if (pending !== null) return pending
      var controller = typeof AbortController === 'function' ? new AbortController() : null
      var timer = setTimeout(function () {
        if (controller !== null) controller.abort()
      }, FETCH_TIMEOUT_MS)
      setView({ loading: true })
      pending = fetch(ROUTE + (force === true ? '?refresh=1' : ''), {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
        signal: controller === null ? undefined : controller.signal,
      })
        .then(function (response) {
          if (!response.ok) throw new Error('HTTP ' + response.status)
          return response.json()
        })
        .then(function (payload) {
          if (payload === null || typeof payload !== 'object' || payload.ok !== true) {
            var message = payload !== null && payload !== undefined && payload.error && payload.error.message
              ? String(payload.error.message)
              : 'unreadable response'
            throw new Error(message)
          }
          setView({ state: payload.value, failure: null, loading: false, fetchedAt: Date.now() })
        })
        .catch(function (error) {
          setView({ failure: error !== null && error !== undefined && error.message ? String(error.message) : 'request failed', loading: false })
        })
        .then(function () {
          clearTimeout(timer)
          pending = null
        })
      return pending
    }

    /**
     * Keep one occurrence polling while it is mounted.
     * @returns {void}
     */
    function usePolling() {
      useEffect(function () {
        if (!bootProbed) {
          bootProbed = true
          probe(false)
        } else if (Date.now() - view.fetchedAt > POLL_MS) {
          probe(false)
        }
        var timer = setInterval(function () {
          if (!document.hidden) probe(false)
        }, POLL_MS)
        function onVisible() {
          if (!document.hidden && Date.now() - view.fetchedAt > 1000) probe(false)
        }
        document.addEventListener('visibilitychange', onVisible)
        return function () {
          clearInterval(timer)
          document.removeEventListener('visibilitychange', onVisible)
        }
      }, [])
    }

    /* ------------------------------------------------------------------ *
     * The composer's model selection
     *
     * A Session with no message yet records no durable model selection while
     * the composer already shows the shared catalog's default. Both model
     * entries resolve that through the per-Session model directory, so the
     * ring reads the same directory instead of guessing from the global
     * snapshot the Host keeps for the highest used provider.
     * ------------------------------------------------------------------ */

    /** Client root context captured at apply, for the optional directory service. */
    var clientCtx = null

    /** Session id -> shared model directory store. */
    var directoryStores = new Map()

    /**
     * The optional `modelDirectories` service the composer model seat owns.
     * @returns {{ directoryFor: (sessionId: unknown) => unknown } | null} the service.
     */
    function sharedModelDirectories() {
      if (clientCtx === null || typeof clientCtx.get !== 'function') return null
      try {
        var service = clientCtx.get('modelDirectories')
        if (service === null || service === undefined || typeof service.directoryFor !== 'function') return null
        return service
      } catch (error) {
        // The service is optional: without it the ring keeps the Host fallback.
        return null
      }
    }

    /**
     * The model directory store both selectors share for one Session.
     * @param {unknown} sessionId - the slot's Session id.
     * @returns {Record<string, unknown> | null} the store, or null when unavailable.
     */
    function directoryStoreOf(sessionId) {
      if (sessionId === null || sessionId === undefined) return null
      var known = directoryStores.get(sessionId)
      if (known !== undefined) return known
      var service = sharedModelDirectories()
      if (service === null) return null
      try {
        var directory = service.directoryFor(sessionId)
        var store = directory === null || directory === undefined ? null : directory.store
        if (store !== null && store !== undefined && typeof store.subscribe === 'function' && typeof store.getSnapshot === 'function') {
          directoryStores.set(sessionId, store)
          return store
        }
      } catch (error) {
        // An unmounted Session throws; the next render retries.
      }
      return null
    }

    /**
     * Display name of one provider from the shared model directory, even when
     * the provider publishes no usage surface. Used as the monogram fallback
     * for an unrecognized current provider.
     * @param {Record<string, unknown> | null} directory - directory snapshot.
     * @param {string} providerId - current provider route id.
     * @returns {string} display name, or an empty string when unknown.
     */
    function directoryProviderName(directory, providerId) {
      if (directory === null || directory === undefined || typeof directory !== 'object') return ''
      var lists = [directory.groups, directory.failures]
      for (var listIndex = 0; listIndex < lists.length; listIndex += 1) {
        var list = Array.isArray(lists[listIndex]) ? lists[listIndex] : []
        for (var index = 0; index < list.length; index += 1) {
          var entry = list[index]
          if (entry === null || entry === undefined || entry.id !== providerId) continue
          if (typeof entry.name === 'string' && entry.name.trim() !== '') return entry.name.trim()
        }
      }
      return ''
    }

    /**
     * Subscribe to nothing: the fallback pair without a directory store.
     * @returns {() => void} unsubscriber.
     */
    function subscribeNothing() {
      return function () {}
    }

    /** @returns {null} the empty directory snapshot. */
    function readNothing() {
      return null
    }

    /**
     * Follow the composer model seat's directory snapshot.
     * @param {unknown} sessionId - the slot's Session id.
     * @returns {Record<string, unknown> | null} the directory snapshot.
     */
    function useModelDirectory(sessionId) {
      var store = directoryStoreOf(sessionId)
      var pair = useMemo(function () {
        if (store === null) return { subscribe: subscribeNothing, read: readNothing }
        return {
          subscribe: function (listener) { return store.subscribe(listener) },
          read: function () { return store.getSnapshot() },
        }
      }, [store])
      return useSyncExternalStore(pair.subscribe, pair.read)
    }

    /* ------------------------------------------------------------------ *
     * Formatting
     * ------------------------------------------------------------------ */

    /**
     * Coerce a finite number.
     * @param {unknown} value - candidate.
     * @returns {number} the number, or zero.
     */
    function num(value) {
      return typeof value === 'number' && Number.isFinite(value) ? value : 0
    }

    /**
     * Compact token count: 12.3K / 4.56M / 1.29B.
     * @param {number} value - token count.
     * @returns {string} display text.
     */
    function formatTokens(value) {
      var count = Math.max(0, num(value))
      if (count < 1000) return String(Math.round(count))
      var scaled = function (candidate) {
        return candidate >= 100 ? String(Math.round(candidate)) : String(Math.round(candidate * 10) / 10)
      }
      if (count < 1e6) return scaled(count / 1000) + 'K'
      if (count < 1e9) return scaled(count / 1e6) + 'M'
      return scaled(count / 1e9) + 'B'
    }

    /**
     * Dollar amount, cents below a thousand.
     * @param {number} value - amount.
     * @returns {string} display text.
     */
    function formatUSD(value) {
      var amount = Math.max(0, num(value))
      return amount >= 1000 ? '$' + String(Math.round(amount)) : '$' + amount.toFixed(2)
    }

    /**
     * Dollar amount with enough precision for a per-million rate.
     * @param {number} value - amount.
     * @returns {string} display text.
     */
    function formatUSDPrecise(value) {
      var amount = Math.max(0, num(value))
      if (amount >= 100) return '$' + String(Math.round(amount))
      if (amount >= 1) return '$' + amount.toFixed(2)
      return '$' + amount.toFixed(4)
    }

    /**
     * Whole percentage with a percent sign.
     * @param {number} value - percentage.
     * @returns {string} display text.
     */
    function formatPercent(value) {
      return String(Math.round(Math.max(0, num(value)))) + '%'
    }

    /**
     * Local wall clock of one instant.
     * @param {number} value - epoch milliseconds.
     * @returns {string} HH:MM.
     */
    function formatClock(value) {
      if (!Number.isFinite(value) || value <= 0) return '—'
      var date = new Date(value)
      var hours = String(date.getHours()).padStart(2, '0')
      var minutes = String(date.getMinutes()).padStart(2, '0')
      return hours + ':' + minutes
    }

    /**
     * Compact local date (MM/DD) for a subscription bound.
     * @param {string} iso - ISO instant.
     * @returns {string} display text.
     */
    function formatDay(iso) {
      if (typeof iso !== 'string' || iso === '') return ''
      var date = new Date(iso)
      if (!Number.isFinite(date.getTime())) return ''
      return String(date.getMonth() + 1).padStart(2, '0') + '/' + String(date.getDate()).padStart(2, '0')
    }

    /**
     * Countdown to a reset instant.
     * @param {string} iso - reset instant.
     * @param {(key: string, vars?: Record<string, unknown>) => string} t - translator.
     * @returns {string | null} display text, or null without a parseable instant.
     */
    function formatCountdown(iso, t) {
      if (typeof iso !== 'string' || iso === '') return null
      var target = Date.parse(iso)
      if (!Number.isFinite(target)) return null
      var diff = target - Date.now()
      if (diff <= 60000) return t('reset.soon')
      var minutes = Math.floor(diff / 60000)
      var hours = Math.floor(minutes / 60)
      var days = Math.floor(hours / 24)
      if (days >= 1) return t('reset.days', { days: days, hours: hours % 24 })
      if (hours >= 1) return t('reset.hours', { hours: hours, minutes: minutes % 60 })
      return t('reset.minutes', { minutes: minutes })
    }

    /**
     * Bar and ring tint for one used share.
     * @param {number} percent - used percentage.
     * @returns {string} CSS color.
     */
    function tintFor(percent) {
      if (percent >= 95) return 'var(--dsw-alias-state-error-primary)'
      if (percent >= 80) return 'var(--dsw-alias-state-warn-primary)'
      return 'var(--dsw-alias-chart-messages)'
    }

    /**
     * Localized label of one window id.
     * @param {string} id - window id.
     * @param {(key: string, vars?: Record<string, unknown>) => string} t - translator.
     * @returns {string} label.
     */
    function windowLabel(id, t) {
      var key = 'window.' + id
      var text = t(key)
      return text === key ? id : text
    }

    /**
     * Localize one provider failure.
     * @param {unknown} error - wire error.
     * @param {(key: string, vars?: Record<string, unknown>) => string} t - translator.
     * @returns {string} display text.
     */
    function localizeError(error, t) {
      var code = error !== null && error !== undefined && error.code ? String(error.code) : 'unknown'
      var key = 'error.' + code
      var text = t(key)
      if (text !== key) return text
      return error !== null && error !== undefined && error.message ? String(error.message) : t('error.unknown')
    }

    /* ------------------------------------------------------------------ *
     * Components
     * ------------------------------------------------------------------ */

    /**
     * Read the UI-safe Control Key status attached to an Open Design provider.
     * @param {Record<string, unknown> | null | undefined} provider - provider entry.
     * @returns {{ configured: boolean, source: string, writable: boolean }} status.
     */
    function controlStatusOf(provider) {
      var raw = provider !== null && provider !== undefined ? provider.controlKey : null
      if (raw === null || raw === undefined || typeof raw !== 'object') {
        return { configured: false, source: 'none', writable: true }
      }
      var source = raw.source === 'stored' || raw.source === 'env' || raw.source === 'cli' ? raw.source : 'none'
      return {
        configured: raw.configured === true,
        source: source,
        writable: raw.writable !== false,
      }
    }

    /**
     * Send one Control Key mutation to the Host route.
     * @param {'POST' | 'DELETE'} method - mutation method.
     * @param {string} [key] - Control Key for POST.
     * @returns {Promise<Record<string, unknown>>} the fresh status.
     */
    function controlKeyRequest(method, key) {
      var controller = typeof AbortController === 'function' ? new AbortController() : null
      var timer = setTimeout(function () {
        if (controller !== null) controller.abort()
      }, FETCH_TIMEOUT_MS)
      var headers = { accept: 'application/json', 'x-provider-usage-action': 'opendesign-key' }
      var init = {
        method: method,
        cache: 'no-store',
        credentials: 'same-origin',
        headers: headers,
        signal: controller === null ? undefined : controller.signal,
      }
      if (method === 'POST') {
        headers['content-type'] = 'application/json'
        init.body = JSON.stringify({ key: key === undefined ? '' : key })
      }
      return fetch(KEY_ROUTE, init)
        .then(function (response) {
          return response.json().catch(function () { return null }).then(function (payload) {
            if (payload !== null && typeof payload === 'object' && payload.ok === true) return payload.value
            var error = payload !== null && typeof payload === 'object' && payload.error !== null && typeof payload.error === 'object' ? payload.error : null
            throw { code: error !== null && typeof error.code === 'string' ? error.code : 'write-failed' }
          })
        })
        .then(function (value) {
          clearTimeout(timer)
          return value
        }, function (error) {
          clearTimeout(timer)
          throw error
        })
    }

    /**
     * Localized message for one Control Key mutation failure.
     * @param {unknown} error - thrown wire error.
     * @param {(key: string, vars?: Record<string, unknown>) => string} t - translator.
     * @returns {string} message.
     */
    function controlKeyErrorText(error, t) {
      var code = error !== null && typeof error === 'object' && typeof error.code === 'string' ? error.code : 'write-failed'
      if (code === 'invalid-key') return t('key.invalid')
      if (code === 'credentials-unavailable') return t('key.unavailable')
      return t('key.failed')
    }

    /**
     * Inline Control Key configuration for Open Design providers.
     * @param {{ provider: Record<string, unknown>, t: Function, onChanged?: Function }} props - form props.
     * @returns {import('react').ReactElement} the form block.
     */
    function ControlKeyForm(props) {
      var t = props.t
      var status = controlStatusOf(props.provider)
      var [value, setValue] = useState('')
      var [busy, setBusy] = useState(false)
      var [editing, setEditing] = useState(status.configured === false)
      var [message, setMessage] = useState(null)
      function finish(kind, textKey) {
        setBusy(false)
        setEditing(false)
        setMessage({ kind: kind, text: t(textKey) })
        if (kind === 'ok' && typeof props.onChanged === 'function') props.onChanged()
      }
      function fail(error) {
        setBusy(false)
        setMessage({ kind: 'error', text: controlKeyErrorText(error, t) })
      }
      function onSave(event) {
        if (event !== null && event !== undefined && typeof event.preventDefault === 'function') event.preventDefault()
        if (busy || !status.writable) return
        var key = String(value).trim()
        if (key === '') {
          setMessage({ kind: 'error', text: t('key.invalid') })
          return
        }
        setBusy(true)
        setMessage(null)
        controlKeyRequest('POST', key).then(function () {
          setValue('')
          finish('ok', 'key.saved')
        }, fail)
      }
      function onClear() {
        if (busy || !status.writable) return
        setBusy(true)
        setMessage(null)
        controlKeyRequest('DELETE').then(function () {
          setValue('')
          finish('ok', 'key.cleared')
        }, fail)
      }
      function onCancel() {
        if (busy) return
        setValue('')
        setMessage(null)
        setEditing(false)
      }
      var showClear = status.configured && status.source === 'stored' && status.writable
      var showForm = !status.configured || editing
      return h('div', { className: 'dsh-pu-key' },
        h('div', { className: 'dsh-pu-key-head' },
          h('span', { className: 'dsh-pu-key-title' }, t('key.title')),
          h('span', { className: 'dsh-pu-key-status' + (status.configured ? ' is-ok' : '') },
            status.configured ? t('key.configured', { source: t('key.source.' + status.source) }) : t('key.notConfigured')),
        ),
        status.configured && !editing
          ? h('div', { className: 'dsh-pu-key-actions' },
            status.writable ? h('button', {
              type: 'button',
              className: 'dsh-pu-key-btn dsh-pu-key-btn--quiet',
              disabled: busy,
              onClick: function () { setMessage(null); setEditing(true) },
            }, t('key.change')) : null,
            showClear ? h('button', {
              type: 'button',
              className: 'dsh-pu-key-btn dsh-pu-key-btn--quiet',
              disabled: busy,
              onClick: onClear,
            }, t('key.clear')) : null,
          )
          : null,
        showForm
          ? h('form', { className: 'dsh-pu-key-form', onSubmit: onSave },
            h('input', {
              type: 'password',
              className: 'dsh-pu-key-input',
              value: value,
              placeholder: t('key.placeholder'),
              autoComplete: 'off',
              spellCheck: false,
              disabled: busy || !status.writable,
              'aria-label': t('key.inputLabel'),
              onChange: function (event) { setValue(event.target.value) },
            }),
            h('button', {
              type: 'submit',
              className: 'dsh-pu-key-btn',
              disabled: busy || !status.writable || String(value).trim() === '',
            }, busy ? t('key.saving') : t('key.save')),
            status.configured ? h('button', {
              type: 'button',
              className: 'dsh-pu-key-btn dsh-pu-key-btn--quiet',
              disabled: busy,
              onClick: onCancel,
            }, t('key.cancel')) : null,
          )
          : null,
        showForm ? h('div', { className: 'dsh-pu-key-hint' }, status.writable ? t('key.hint') : t('key.unavailable')) : null,
        message === null || message === undefined
          ? null
          : h('div', { className: 'dsh-pu-key-msg' + (message.kind === 'error' ? ' is-error' : '') }, message.text),
      )
    }

    /**
     * The ring glyph: 14px viewBox, 2px stroke, exactly like the shipped
     * context meter so the two readings sit on the same optical line.
     * @param {{ percent: number, tint: string }} props - reading and tint.
     * @returns {import('react').ReactElement} the svg.
     */
    function Glyph(props) {
      var radius = 5.5
      var circumference = 2 * Math.PI * radius
      var percent = Math.max(0, Math.min(100, num(props.percent)))
      return h('svg', { className: 'dsh-pu-glyph', viewBox: '0 0 14 14', width: 14, height: 14, 'aria-hidden': 'true' },
        h('circle', { className: 'dsh-pu-track', cx: 7, cy: 7, r: radius }),
        percent > 0
          ? h('circle', {
            className: 'dsh-pu-fill',
            cx: 7,
            cy: 7,
            r: radius,
            stroke: props.tint,
            strokeDasharray: String(circumference * percent / 100) + ' ' + String(circumference),
            transform: 'rotate(-90 7 7)',
          })
          : null,
      )
    }

    /**
     * The brand mark of the provider whose reading the ring shows. The Host
     * classifies every provider into a `kind`, so the mark needs no per-route
     * table; an unknown kind falls back to a monogram tile.
     * @param {{ kind?: string, name?: string, id?: string }} props - provider identity.
     * @returns {import('react').ReactElement} the mark.
     */
    function ProviderMark(props) {
      var kind = typeof props.kind === 'string' ? props.kind : ''
      if (kind === 'opencode' || kind === 'ollama' || kind === 'opendesign') {
        return h('span', {
          className: 'dsh-pu-logo dsh-pu-logo--' + kind,
          'data-provider-logo': kind,
          'aria-hidden': 'true',
        })
      }
      var initial = String(props.name || props.id || '?').trim().slice(0, 1)
      return h('span', {
        className: 'dsh-pu-logo dsh-pu-logo--generic',
        'data-provider-logo': kind === '' ? 'unknown' : kind,
        'aria-hidden': 'true',
      }, initial)
    }

    /**
     * The refresh glyph.
     * @returns {import('react').ReactElement} the svg.
     */
    function RefreshGlyph() {
      return h('svg', { viewBox: '0 0 16 16', width: 12, height: 12, 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' },
        h('path', { d: 'M13.2 8a5.2 5.2 0 1 1-1.6-3.7' }),
        h('path', { d: 'M13.4 2.4v3.2h-3.2' }),
      )
    }

    /**
     * The window a provider leads with. The Host sends it as `primary`; an
     * older Host is answered by deriving the same value from the windows.
     * @param {Record<string, unknown> | null} provider - provider entry.
     * @returns {{ windowId: string, percent: number } | null} the primary window.
     */
    function primaryOf(provider) {
      if (provider === null || provider === undefined) return null
      var sent = provider.primary
      if (sent !== null && sent !== undefined && typeof sent.percent === 'number') return sent
      var windows = Array.isArray(provider.windows) ? provider.windows : []
      var best = null
      for (var index = 0; index < windows.length; index += 1) {
        var percent = num(windows[index].percent)
        if (best === null || percent > best.percent) {
          best = { windowId: String(windows[index].id), percent: percent }
        }
      }
      return best
    }

    /**
     * One window row: label, used share, allowance, reset, projection.
     * @param {{ window: Record<string, unknown>, t: Function }} props - window and translator.
     * @returns {import('react').ReactElement} the row.
     */
    function WindowRow(props) {
      var reading = props.window
      var t = props.t
      var percent = Math.max(0, Math.min(100, num(reading.percent)))
      var countdown = formatCountdown(reading.resetsAt, t)
      var allowance = null
      if (typeof reading.limitUSD === 'number') {
        allowance = formatUSD(reading.usedUSD) + ' / ' + formatUSD(reading.limitUSD)
      }
      var projection = reading.projection !== null && reading.projection !== undefined ? num(reading.projection.percent) : 0
      return h('div', { className: 'dsh-pu-window' },
        h('div', { className: 'dsh-pu-window-head' },
          h('span', { className: 'dsh-pu-window-label' }, windowLabel(String(reading.id), t)),
          h('span', { className: 'dsh-pu-window-pct' }, formatPercent(percent)),
        ),
        h('div', { className: 'dsh-pu-bar' },
          percent > 0
            ? h('div', { className: 'dsh-pu-bar-fill', style: { width: percent + '%', background: tintFor(percent) } })
            : null,
        ),
        h('div', { className: 'dsh-pu-meta' },
          h('span', null, allowance === null ? '' : allowance),
          countdown === null ? null : h('span', null, t('resetsIn', { time: countdown })),
        ),
        projection > 0
          ? h('div', { className: 'dsh-pu-proj' }, typeof reading.limitUSD === 'number'
            ? t('projectedAmount', { percent: Math.round(projection), amount: formatUSD(projection / 100 * num(reading.limitUSD)) })
            : t('projected', { percent: Math.round(projection) }))
          : null,
      )
    }

    /**
     * The window a provider's primary points at.
     * @param {Record<string, unknown>} provider - provider entry.
     * @returns {Record<string, unknown> | null} the window.
     */
    function primaryReading(provider) {
      var primary = primaryOf(provider)
      if (primary === null) return null
      var windows = Array.isArray(provider.windows) ? provider.windows : []
      for (var index = 0; index < windows.length; index += 1) {
        if (String(windows[index].id) === primary.windowId) return windows[index]
      }
      return null
    }

    /**
     * Token total and cost-per-million for one provider.
     *
     * Every number here comes from the provider's own API: OpenCode Go's
     * Console activity series reports the subscription total (no split), and
     * Ollama Cloud's usage buckets report the split. Nothing is read from this
     * machine's DSH accounting, which would undercount a shared subscription.
     * @param {{ provider: Record<string, unknown>, t: Function }} props - provider and translator.
     * @returns {import('react').ReactElement | null} the block, or null without tokens.
     */
    function TokenStats(props) {
      var provider = props.provider
      var t = props.t
      if (provider.status === 'error') return null
      var tokens = provider.tokens
      if (tokens === null || tokens === undefined || typeof tokens !== 'object') {
        // A provider that publishes neither tokens nor a server-side total says
        // so instead of showing a number this Host cannot know.
        return h('div', { className: 'dsh-pu-tokens' },
          h('div', null, t('tokenUnavailable')),
          h('div', null, t('costUnavailable')),
        )
      }
      var input = num(tokens.input)
      var cached = num(tokens.cachedInput)
      var output = num(tokens.output)
      var requests = num(tokens.requests)
      var split = typeof tokens.input === 'number' || typeof tokens.output === 'number'
      var total = typeof tokens.total === 'number' ? tokens.total : input + output
      var cost = typeof provider.costPerMillion === 'number' ? provider.costPerMillion : undefined
      if (cost === undefined) {
        var reading = primaryReading(provider)
        if (reading !== null && total > 0 && typeof reading.usedUSD === 'number') {
          cost = num(reading.usedUSD) / total * 1000000
        }
      }
      return h('div', { className: 'dsh-pu-tokens' },
        h('div', null, split
          ? t('tokenTotal', {
            total: formatTokens(total),
            input: formatTokens(input),
            cached: formatTokens(cached),
            output: formatTokens(output),
          })
          : requests > 0
            ? t('tokenTotalOnlyRequests', { total: formatTokens(total), requests: formatTokens(requests) })
            : t('tokenTotalOnly', { total: formatTokens(total) })),
        h('div', null, cost === undefined
          ? t('costUnavailable')
          : t('costPerMillion', { amount: formatUSDPrecise(cost) })),
      )
    }

    /**
     * One provider block inside the panel.
     * @param {{ provider: Record<string, unknown>, t: Function }} props - provider and translator.
     * @returns {import('react').ReactElement} the block.
     */
    function ProviderBlock(props) {
      var provider = props.provider
      var t = props.t
      var windows = Array.isArray(provider.windows) ? provider.windows : []
      var failed = provider.status === 'error'
      var subscription = provider.subscription
      return h('div', { className: 'dsh-pu-provider' },
        h('div', { className: 'dsh-pu-provider-head' },
          h('span', { className: 'dsh-pu-provider-name' }, String(provider.name || provider.id || '')),
          failed ? h('span', { className: 'dsh-pu-badge' }, t('unavailable')) : null,
        ),
        subscription !== null && subscription !== undefined && subscription.startsAt
          ? h('div', { className: 'dsh-pu-sub' }, t('subscription', {
            from: formatDay(subscription.startsAt),
            to: formatDay(subscription.endsAt),
          }))
          : provider.period !== null && provider.period !== undefined && provider.period.from
            ? h('div', { className: 'dsh-pu-sub' }, t('periodLabel', {
              from: formatDay(provider.period.from),
              to: formatDay(provider.period.until),
            }))
            : null,
        failed ? h('div', { className: 'dsh-pu-error' }, localizeError(provider.error, t)) : null,
        windows.map(function (item) {
          return h(WindowRow, { key: String(item.id), window: item, t: t })
        }),
        h(TokenStats, { provider: provider, t: t }),
      )
    }

    /**
     * Aggregate the overview: the Host value when present, otherwise derived
     * from the same primary windows (an older Host stays usable).
     * @param {Record<string, unknown> | null} state - snapshot.
     * @returns {Record<string, unknown>} overview.
     */
    function overviewOf(state) {
      if (state === null || state === undefined) {
        return { percent: undefined, usedUSD: 0, limitUSD: 0, providers: 0, windows: 0, parts: [] }
      }
      var sent = state.overview
      if (sent !== null && sent !== undefined && typeof sent === 'object') return sent
      var providers = Array.isArray(state.providers) ? state.providers : []
      var usedUSD = 0
      var limitUSD = 0
      var windows = 0
      var parts = []
      for (var index = 0; index < providers.length; index += 1) {
        var provider = providers[index]
        if (provider.status !== 'ok') continue
        var list = Array.isArray(provider.windows) ? provider.windows : []
        windows += list.length
        var primary = primaryOf(provider)
        if (primary === null) continue
        var reading = null
        for (var item = 0; item < list.length; item += 1) {
          if (String(list[item].id) === primary.windowId) reading = list[item]
        }
        if (reading === null) continue
        if (typeof reading.limitUSD === 'number') {
          usedUSD += num(reading.usedUSD)
          limitUSD += num(reading.limitUSD)
        }
        parts.push({
          providerId: provider.id,
          name: provider.name,
          percent: primary.percent,
          usedUSD: reading.usedUSD,
          limitUSD: reading.limitUSD,
        })
      }
      return {
        percent: limitUSD > 0 ? Math.round(usedUSD / limitUSD * 1000) / 10 : undefined,
        usedUSD: Math.round(usedUSD * 100) / 100,
        limitUSD: Math.round(limitUSD * 100) / 100,
        providers: parts.length,
        windows: windows,
        parts: parts,
      }
    }

    /**
     * Stable partition that puts the active provider first.
     * @param {Array<Record<string, unknown>>} items - items to order.
     * @param {string} property - id field name.
     * @param {string | null} activeId - provider currently in use.
     * @returns {Array<Record<string, unknown>>} ordered copy.
     */
    function activeFirstBy(items, property, activeId) {
      if (!Array.isArray(items) || typeof activeId !== 'string' || activeId === '') return items
      var active = []
      var rest = []
      for (var index = 0; index < items.length; index += 1) {
        var item = items[index]
        if (item !== null && item !== undefined && String(item[property]) === activeId) active.push(item)
        else rest.push(item)
      }
      return active.length === 0 ? items : active.concat(rest)
    }

    /**
     * The overview gauge: one ring with the reading in its centre.
     * @param {{ percent: number, label: string, tint: string }} props - reading.
     * @returns {import('react').ReactElement} the gauge.
     */
    function Gauge(props) {
      var radius = 30
      var circumference = 2 * Math.PI * radius
      var percent = Math.max(0, Math.min(100, num(props.percent)))
      return h('div', { className: 'dsh-pu-gauge' },
        h('svg', { viewBox: '0 0 72 72', width: 84, height: 84, 'aria-hidden': 'true' },
          h('circle', { cx: 36, cy: 36, r: radius, fill: 'none', stroke: 'var(--dsw-alias-border-l3)', strokeWidth: 7 }),
          percent > 0
            ? h('circle', {
              cx: 36,
              cy: 36,
              r: radius,
              fill: 'none',
              stroke: props.tint,
              strokeWidth: 7,
              strokeLinecap: 'round',
              strokeDasharray: String(circumference * percent / 100) + ' ' + String(circumference),
              transform: 'rotate(-90 36 36)',
            })
            : null,
        ),
        h('span', { className: 'dsh-pu-gauge-value' }, props.label),
      )
    }

    /**
     * The in-page overview: composite usage plus one card per provider.
     * Portal-mounted over the Composer, dismissed by Escape, the backdrop, or
     * the close control.
     * @param {Record<string, unknown>} props - dialog props.
     * @returns {import('react').ReactElement} the portal.
     */
    function UsageOverviewDialog(props) {
      var t = props.t
      var state = props.state
      var providers = state !== null && state !== undefined && Array.isArray(state.providers) ? state.providers : []
      var overview = overviewOf(state)
      var closeRef = useRef(null)
      useEffect(function () {
        if (closeRef.current !== null) closeRef.current.focus()
      }, [])
      useEffect(function () {
        function onKeyDown(event) {
          if (event.key === 'Escape') props.onClose()
        }
        document.addEventListener('keydown', onKeyDown)
        return function () { document.removeEventListener('keydown', onKeyDown) }
      }, [props.onClose])
      var percent = typeof overview.percent === 'number' ? overview.percent : 0
      var activeProviderId = typeof props.activeProviderId === 'string' ? props.activeProviderId : null
      var orderedProviders = activeFirstBy(providers, 'id', activeProviderId)
      var parts = activeFirstBy(Array.isArray(overview.parts) ? overview.parts : [], 'providerId', activeProviderId)
      var note = t('overviewNote', {
        providers: num(overview.providers),
        windows: num(overview.windows),
      })
      var projected = num(overview.projectedUSD)
      return ReactDOM.createPortal(
        h('div', {
          className: 'dsh-pu-sheet',
          onClick: function (event) {
            if (event.target === event.currentTarget) props.onClose()
          },
        },
        h('div', {
          className: 'dsh-pu-dialog',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t('title'),
        },
        h('div', { className: 'dsh-pu-dialog-head' },
          h('div', null,
            h('div', { className: 'dsh-pu-dialog-title' }, t('title')),
            h('div', { className: 'dsh-pu-dialog-sub' }, props.loading
              ? t('loading')
              : t('updated', { time: formatClock(num(state.fetchedAt)) })),
          ),
          h('div', { className: 'dsh-pu-dialog-actions' },
            h('button', {
              type: 'button',
              className: 'dsh-pu-dialog-icon' + (props.loading ? ' is-spinning' : ''),
              'aria-label': t('refresh'),
              title: t('refresh'),
              disabled: props.loading,
              onClick: props.onRefresh,
            }, h(RefreshGlyph, null)),
            h('button', {
              type: 'button',
              className: 'dsh-pu-dialog-icon',
              ref: closeRef,
              'aria-label': t('close'),
              title: t('close'),
              onClick: props.onClose,
            }, h('svg', { viewBox: '0 0 16 16', width: 13, height: 13, 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' },
              h('path', { d: 'M4 4l8 8' }),
              h('path', { d: 'M12 4l-8 8' }),
            )),
          ),
        ),
        h('div', { className: 'dsh-pu-dialog-body' },
          h('div', { className: 'dsh-pu-overview' },
            h(Gauge, { percent: percent, label: typeof overview.percent === 'number' ? percent.toFixed(1) + '%' : '—', tint: tintFor(percent) }),
            h('div', { className: 'dsh-pu-overview-body' },
              h('div', { className: 'dsh-pu-overview-title' }, t('overviewTitle')),
              h('div', { className: 'dsh-pu-overview-amounts' }, formatUSD(overview.usedUSD) + ' / ' + formatUSD(overview.limitUSD)),
              h('div', { className: 'dsh-pu-overview-note' },
                note,
                projected > 0 ? ' · ' + t('overviewProjected', { amount: formatUSD(projected) }) : '',
              ),
              h('div', { className: 'dsh-pu-chips' },
                parts.map(function (part) {
                  var value = num(part.percent)
                  return h('span', { className: 'dsh-pu-chip', key: String(part.providerId) },
                    h('span', { className: 'dsh-pu-chip-dot', style: { background: tintFor(value) } }),
                    h('span', null, String(part.name || part.providerId)),
                    h('b', null, formatPercent(value)),
                  )
                }),
              ),
            ),
          ),
          h('div', { className: 'dsh-pu-grid' },
            orderedProviders.map(function (provider) {
              return h('div', { className: 'dsh-pu-card', key: String(provider.id) },
                h(ProviderBlock, { provider: provider, t: t }),
                provider.kind === 'opendesign' && controlStatusOf(provider).configured !== true
                  ? h(ControlKeyForm, { t: t, provider: provider, onChanged: props.onKeyChanged })
                  : null,
              )
            }),
          ),
          h('div', { className: 'dsh-pu-dialog-foot' }, t('dialogFoot')),
        ),
        ),
        ),
        document.body,
      )
    }

    /**
     * The click-open panel, portal-mounted so the composer row cannot clip it.
     * @param {Record<string, unknown>} props - panel props.
     * @returns {import('react').ReactElement} the portal.
     */
    function UsagePanel(props) {
      var state = props.state
      var t = props.t
      var position = props.position
      var controlProvider = props.controlProvider !== undefined && props.controlProvider !== null
        ? props.controlProvider
        : (props.provider !== null && props.provider !== undefined && props.provider.kind === 'opendesign' ? props.provider : null)
      return ReactDOM.createPortal(
        h('div', {
          className: 'dsh-pu-panel',
          role: 'dialog',
          'aria-label': t('title'),
          ref: props.panelRef,
          style: {
            left: String(position.left) + 'px',
            bottom: String(position.bottom) + 'px',
            width: String(position.width) + 'px',
            maxHeight: String(position.maxHeight) + 'px',
          },
        },
        h('div', { className: 'dsh-pu-head' },
          h('span', { className: 'dsh-pu-title' }, t('title')),
          h('span', { className: 'dsh-pu-updated' }, props.loading ? t('loading') : t('updated', { time: formatClock(num(state.fetchedAt)) })),
          h('button', {
            type: 'button',
            className: 'dsh-pu-refresh' + (props.loading ? ' is-spinning' : ''),
            'aria-label': t('refresh'),
            title: t('refresh'),
            disabled: props.loading,
            onClick: props.onRefresh,
          }, h(RefreshGlyph, null)),
        ),
        h(ProviderBlock, { provider: props.provider, t: t }),
        props.notice === null || props.notice === undefined
          ? null
          : h('div', { className: 'dsh-pu-mismatch' }, props.notice),
        controlProvider === null
          ? null
          : h(ControlKeyForm, { t: t, provider: controlProvider, onChanged: props.onKeyChanged }),
        h('button', {
          type: 'button',
          className: 'dsh-pu-more',
          onClick: props.onOpenOverview,
        },
        h('span', null, t('openOverview')),
        h('svg', { viewBox: '0 0 12 12', width: 10, height: 10, 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' },
          h('path', { d: 'M4.2 2.4 8.4 6l-4.2 3.6' }),
        ),
        ),
        h('div', { className: 'dsh-pu-foot' }, t('foot')),
        ) ,
        document.body,
      )
    }

    /**
     * Anchor one panel above its trigger, clamped into the viewport.
     * @param {DOMRect} rect - trigger bounds.
     * @returns {{ left: number, bottom: number, width: number, maxHeight: number }} fixed-position box.
     */
    function positionFor(rect) {
      var viewportWidth = Math.max(240, window.innerWidth)
      var width = Math.min(320, Math.max(220, viewportWidth - 16))
      var left = Math.min(Math.max(8, rect.right - width), Math.max(8, viewportWidth - width - 8))
      var bottom = Math.max(8, window.innerHeight - rect.top + 8)
      var maxHeight = Math.max(180, Math.min(560, window.innerHeight - bottom - 12))
      return { left: left, bottom: bottom, width: width, maxHeight: maxHeight }
    }

    /**
     * The composer tool-row entry: provider mark, ring, tooltip, and the
     * click-open panel. It is seated directly before the model selector.
     * @param {Record<string, unknown>} props - slot props (session scope + locale seat).
     * @returns {import('react').ReactElement | null} the entry, or null without usage data.
     */
    function UsageRing(props) {
      var t = useMemo(function () { return translatorFor(props) }, [props.t])
      var current = useSyncExternalStore(subscribe, readView)
      var [open, setOpen] = useState(false)
      var [overviewOpen, setOverviewOpen] = useState(false)
      var [position, setPosition] = useState(null)
      var rootRef = useRef(null)
      var panelRef = useRef(null)
      // The provider the Session's next model step uses; falls back to the last
      // used one while the Agent's initial options still own the route.
      var model = typeof props.useProjection === 'function' ? props.useProjection('modelSelection') : undefined
      // The composer seat's directory also resolves the catalog default while a
      // blank Session still has no durable selection; the ring follows it.
      var directory = useModelDirectory(props === null || props === undefined ? undefined : props.sessionId)
      usePolling()

      var state = current.state
      var providers = state !== null && state !== undefined && Array.isArray(state.providers) ? state.providers : []
      var currentProviderId = null
      if (model !== null && model !== undefined && typeof model === 'object') {
        var upcoming = model.next
        var lastUsed = model.lastUsed
        if (upcoming !== null && upcoming !== undefined && typeof upcoming.provider === 'string') {
          currentProviderId = upcoming.provider
        } else if (lastUsed !== null && lastUsed !== undefined && typeof lastUsed.provider === 'string') {
          currentProviderId = lastUsed.provider
        }
      }
      // A blank Session records no selection yet: follow the provider the model
      // selector already shows instead of the globally highest used one.
      if (currentProviderId === null && directory !== null && directory !== undefined) {
        var shown = directory.current
        if (shown !== null && shown !== undefined && typeof shown.provider === 'string') currentProviderId = shown.provider
      }
      var currentProvider = null
      var index
      if (currentProviderId !== null) {
        for (index = 0; index < providers.length; index += 1) {
          if (providers[index].id === currentProviderId) currentProvider = providers[index]
        }
      }
      var provider = currentProvider
      // A provider without a usable reading (unknown, unsupported, or failed)
      // leaves the ring's numbers on the highest used provider, so the reading
      // never disappears merely because the current model is unmetered.
      if ((provider === null || primaryOf(provider) === null) && state !== null && state !== undefined && state.selection) {
        for (index = 0; index < providers.length; index += 1) {
          if (providers[index].id === state.selection.providerId) provider = providers[index]
        }
      }
      // The mark always follows the current model's provider, even while the
      // reading above falls back to another provider.
      var mark = provider
      if (currentProviderId !== null) {
        if (currentProvider !== null) {
          mark = currentProvider
        } else {
          var directoryName = directoryProviderName(directory, currentProviderId)
          mark = { id: currentProviderId, name: directoryName === '' ? currentProviderId : directoryName, kind: '' }
        }
      }
      var primary = primaryOf(provider)
      var available = provider !== null && primary !== null
      var percent = available ? Math.max(0, Math.min(100, num(primary.percent))) : 0
      var label = available
        ? t('ringLabel', {
          provider: String(provider.name || provider.id),
          window: windowLabel(String(primary.windowId), t),
          percent: Math.round(percent),
        })
        : ''
      var controlProvider = null
      if (currentProvider !== null && currentProvider.kind === 'opendesign') {
        controlProvider = currentProvider
      } else if (provider !== null && provider.kind === 'opendesign') {
        controlProvider = provider
      }
      var activeProviderId = currentProviderId
      if (activeProviderId === null && state !== null && state !== undefined && state.selection !== null && state.selection !== undefined && typeof state.selection.providerId === 'string') {
        activeProviderId = state.selection.providerId
      }
      var notice = null
      if (currentProviderId !== null && provider !== null && provider.id !== currentProviderId) {
        if (currentProvider !== null && currentProvider.id === currentProviderId && currentProvider.status === 'error') {
          notice = t('mismatchError', {
            provider: String(currentProvider.name || currentProvider.id),
            reason: localizeError(currentProvider.error, t),
          })
        } else {
          notice = t('mismatch', { provider: currentProviderId })
        }
      }

      // A model switch can drop the reading while the entry stays mounted.
      useEffect(function () {
        if (!available && open) setOpen(false)
        if (!available && overviewOpen) setOverviewOpen(false)
      }, [available, open, overviewOpen])

      // Escape and outside-pointer dismissal; the trigger owns click toggling.
      useEffect(function () {
        if (!open) return undefined
        function onPointerDown(event) {
          var target = event.target
          if (target instanceof Node) {
            if (rootRef.current !== null && rootRef.current.contains(target)) return
            if (panelRef.current !== null && panelRef.current.contains(target)) return
          }
          setOpen(false)
        }
        function onKeyDown(event) {
          if (event.key === 'Escape') setOpen(false)
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown)
        return function () {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown)
        }
      }, [open])

      // Keep the panel anchored while the viewport changes.
      useEffect(function () {
        if (!open) {
          setPosition(null)
          return undefined
        }
        function place() {
          var root = rootRef.current
          if (root === null) return
          setPosition(positionFor(root.getBoundingClientRect()))
        }
        place()
        window.addEventListener('resize', place)
        window.addEventListener('scroll', place, true)
        return function () {
          window.removeEventListener('resize', place)
          window.removeEventListener('scroll', place, true)
        }
      }, [open])

      if (!available) return null

      var tint = tintFor(percent)
      return h('span', {
        className: 'dsh-pu-root',
        ref: rootRef,
        'data-open': open ? 'true' : 'false',
        'data-dsh-provider-usage': String(provider.id),
      },
      h('button', {
        type: 'button',
        className: 'dsh-pu-trigger',
        'aria-label': label,
        'aria-haspopup': 'dialog',
        'aria-expanded': open ? 'true' : 'false',
        onClick: function () { setOpen(!open) },
      },
      h(ProviderMark, {
        kind: mark === null || mark === undefined ? '' : mark.kind,
        name: mark === null || mark === undefined ? '' : mark.name,
        id: mark === null || mark === undefined ? '' : mark.id,
      }),
      h(Glyph, { percent: percent, tint: tint }),
      h('span', null, formatPercent(percent)),
      ),
      h('span', { className: 'dsh-pu-tip', 'aria-hidden': 'true' }, label),
      open && position !== null && provider !== null
        ? h(UsagePanel, {
          state: state,
          t: t,
          provider: provider,
          controlProvider: controlProvider,
          notice: notice,
          position: position,
          panelRef: panelRef,
          loading: current.loading,
          onOpenOverview: function () {
            setOpen(false)
            setOverviewOpen(true)
          },
          onRefresh: function () { probe(true) },
          onKeyChanged: function () { probe(true) },
        })
        : null,
      overviewOpen && state !== null && state !== undefined
        ? h(UsageOverviewDialog, {
          state: state,
          t: t,
          activeProviderId: activeProviderId,
          loading: current.loading,
          onRefresh: function () { probe(true) },
          onKeyChanged: function () { probe(true) },
          onClose: function () { setOverviewOpen(false) },
        })
        : null,
      )
    }

    /**
     * Wrap one component so a render failure hides the entry instead of
     * breaking the composer.
     * @param {Function} Inner - component.
     * @returns {Function} guarded component.
     */
    function guarded(Inner) {
      return class Guarded extends React.Component {
        constructor(props) {
          super(props)
          this.state = { failed: false }
        }

        static getDerivedStateFromError() {
          return { failed: true }
        }

        componentDidCatch(error) {
          try {
            console.error('[dsh-provider-usage] render failed', error)
          } catch (ignored) {
            // Logging must never throw.
          }
        }

        render() {
          if (this.state.failed) return null
          return h(Inner, this.props)
        }
      }
    }

    /**
     * Inject the bundle stylesheet once per page.
     * @param {Record<string, unknown>} ctx - plugin context.
     */
    function injectStyle(ctx) {
      if (typeof document === 'undefined') return
      if (document.getElementById(STYLE_ID) !== null) return
      var style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = CSS
      document.head.appendChild(style)
      if (ctx !== null && ctx !== undefined && typeof ctx.effect === 'function') {
        ctx.effect(function () {
          return function () {
            if (style.parentNode !== null) style.parentNode.removeChild(style)
          }
        }, 'provider-usage: stylesheet')
      }
    }

    var GuardedRing = guarded(UsageRing)

    return {
      inject: ['slots', 'locale'],
      apply: function (ctx) {
        if (ctx === null || ctx === undefined) return
        clientCtx = ctx
        try {
          injectStyle(ctx)
        } catch (error) {
          try { console.error('[dsh-provider-usage] stylesheet failed', error) } catch (ignored) { /* ignore */ }
        }
        try {
          var locale = ctx.locale
          if (locale !== null && locale !== undefined && typeof locale.register === 'function') {
            ctx.effect(function () {
              return locale.register(NS, { en: EN, zh: ZH })
            }, 'provider-usage: dictionaries')
          }
        } catch (error) {
          try { console.error('[dsh-provider-usage] locale registration failed', error) } catch (ignored) { /* ignore */ }
        }
        try {
          var slots = ctx.slots
          if (slots === null || slots === undefined || typeof slots.inject !== 'function' || typeof slots.register !== 'function') return
          slots.inject('conversation.input.right', function () {
            return slots.register({
              name: 'conversation.input.right',
              id: 'provider-usage',
              order: 20,
              locale: NS,
            }, GuardedRing)
          })
        } catch (error) {
          try { console.error('[dsh-provider-usage] slot registration failed', error) } catch (ignored) { /* ignore */ }
        }
      },
    }
  },
})
