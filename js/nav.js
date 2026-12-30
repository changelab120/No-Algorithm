// No Algorithm — History API back-button navigation manager (v1.5.5)
//
// Keeps a small in-memory stack in sync with the browser history so Android's
// system Back button (and the browser Back button) behaves the way a native
// app would:
//
//   guard  → a sentinel entry placed *before* the first app entry. Reaching it
//            with Back calls onExitRequest() (exit-confirmation dialog) instead
//            of leaving the app.
//   app    → an app state at a given depth: a main tab, the player view, an
//            open <dialog> (showModal is wrapped) or a custom overlay layer.
//
// v1.5.7 — Android close-request guard (CloseWatcher):
// Chrome for Android skips history entries that a page pushed before any user
// gesture (the history manipulation intervention), so the guard entry above is
// skipped on the very first Back press after a fresh open (popstate never
// fires and the tab/PWA closes). A free CloseWatcher receives that Back press
// as a close request instead, so the exit confirmation shows even with no
// interaction yet. It is armed only while the app sits at the base entry with
// no dialog open; pushing a tab/player/modal/layer disarms it so Back keeps
// walking the in-app history as before.
//
// • Opening any <dialog> pushes one history entry → Back closes the top dialog.
// • Closing a dialog programmatically (X, Escape, backdrop click, code) removes
//   its entry by stepping the history back once, so no stale dead entries pile up.
// • Switching main tabs pushes an entry (duplicate consecutive tabs are ignored)
//   → Back returns to the previous tab.
// • At the guard entry, Back opens the exit-confirmation dialog. If the user
//   stays ("계속 집중하기"), history.forward() returns to the app entry ahead.

const ND_NAV = 'nd-nav';
const MAX_STACK = 80;
const CLOSE_WATCHER = typeof window !== 'undefined' && typeof window.CloseWatcher === 'function';
const ANDROID_UA = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');

export function initNavManager({
  initialTab = 'watch',
  getActiveTab = () => initialTab,
  onTabApply,
  onPlayerExit,
  onExitRequest,
} = {}) {
  const stack = [];
  const untrackedDialogs = new WeakSet();
  let reconciling = false;
  let forwardTimer = null;
  let patched = false;
  let exitWatcher = null;
  let leavingIntentionally = false;
  // v1.6.0 — first-gesture re-arm (Samsung Internet / Chrome for Android history
  // manipulation intervention skips entries that were pushed before any user
  // gesture; the tab then closes on Back). On the first real touch/click/key we
  // push a fresh base entry that carries user activation, and re-arm the
  // CloseWatcher on every gesture so Back opens the exit confirmation.
  let refreshed = false;
  let extraBase = 0; // 1 while the gesture-pushed duplicate base entry sits behind us
  let forwarding = false;

  const guardState = () => ({ nd: ND_NAV, role: 'guard' });
  const appState = (depth) => ({ nd: ND_NAV, role: 'app', depth });
  const isAppState = (st) => Boolean(st && st.nd === ND_NAV && st.role === 'app');

  function trimStack() {
    // Safety cap: collapse the oldest tab entries if the stack grows unbounded.
    while (stack.length > MAX_STACK) {
      const firstTab = stack.findIndex((e) => e.type === 'tab');
      if (firstTab < 0 || firstTab >= stack.length - 1) break;
      stack.splice(firstTab, 1);
    }
  }

  function pushStateEntry() {
    try {
      history.pushState(appState(stack.length - 1), '');
    } catch (error) {
      /* history can be restricted in some embedded webviews */
    }
  }

  function undoEntry(entry) {
    if (!entry) return;
    if (entry.type === 'modal') {
      const dialog = entry.dialog;
      if (dialog && dialog.open) {
        try {
          dialog.close();
        } catch (error) {
          /* ignore */
        }
      }
    } else if (entry.type === 'player') {
      if (typeof onPlayerExit === 'function') {
        try {
          onPlayerExit();
        } catch (error) {
          /* ignore */
        }
      }
    } else if (entry.type === 'layer') {
      if (typeof entry.undo === 'function') {
        entry._undoing = true;
        try {
          entry.undo();
        } catch (error) {
          /* ignore */
        }
      }
    }
  }

  function syncTopTab() {
    let tabEntry = null;
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      if (stack[i].type === 'tab') {
        tabEntry = stack[i];
        break;
      }
    }
    if (!tabEntry) return;
    if (tabEntry.id === getActiveTab()) return;
    if (typeof onTabApply === 'function') {
      try {
        onTabApply(tabEntry.id);
      } catch (error) {
        /* ignore */
      }
    }
  }

  // Step the browser history back while it sits deeper than our stack.
  // One step at a time; popstate calls reconcile() again when it arrives.
  function reconcile() {
    if (reconciling) return;
    const st = history.state;
    if (!isAppState(st)) return;
    const cur = Number(st.depth);
    if (Number.isFinite(cur) && cur > stack.length - 1) {
      reconciling = true;
      try {
        history.back();
      } catch (error) {
        reconciling = false;
      }
    }
  }

  function handlePopState(event) {
    const wasReconcile = reconciling;
    reconciling = false;
    const st = event.state;
    if (!st || st.nd !== ND_NAV) {
      // Left the app (external history entry) — nothing to manage.
      return;
    }
    if (st.role === 'guard') {
      if (!leavingIntentionally && typeof onExitRequest === 'function') onExitRequest();
      return;
    }
    if (st.role !== 'app') return;
    if (forwardTimer) {
      clearTimeout(forwardTimer);
      forwardTimer = null;
    }
    if (forwarding) {
      // We stepped forward ourselves (leaveExit) — not a Back press.
      forwarding = false;
      extraBase = 0;
      syncExitWatcher();
      return;
    }
    const depth = Number(st.depth);
    if (!Number.isFinite(depth) || depth < 0) return;
    if (depth >= stack.length) {
      // Forward button / stale entry beyond the current stack: step back.
      reconcile();
      return;
    }
    if (depth === stack.length - 1) {
      // Back landed on the top app entry itself (the duplicate base entry pushed
      // on the first gesture sits behind it) → Back at the base: ask to exit.
      // A reconcile step (we stepped back ourselves) is not a Back press.
      extraBase = 0;
      if (!wasReconcile && !leavingIntentionally && typeof onExitRequest === 'function') onExitRequest();
      syncExitWatcher();
      return;
    }
    let popped = false;
    while (stack.length - 1 > depth) {
      const entry = stack.pop();
      undoEntry(entry);
      popped = true;
    }
    if (popped) syncTopTab();
    reconcile();
    syncExitWatcher();
  }

  function handleDialogClose(dialog) {
    let index = -1;
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      if (stack[i].type === 'modal' && stack[i].dialog === dialog) {
        index = i;
        break;
      }
    }
    if (index < 0) return;
    stack.splice(index, 1);
    reconcile();
    syncExitWatcher();
  }

  function patchDialogShowModal() {
    if (patched) return;
    const proto = typeof HTMLDialogElement !== 'undefined' ? HTMLDialogElement.prototype : null;
    if (!proto || typeof proto.showModal !== 'function') return;
    const nativeShowModal = proto.showModal;
    proto.showModal = function patchedShowModal(...args) {
      const wasOpen = this.open;
      const result = nativeShowModal.apply(this, args);
      if (!wasOpen) pushModal(this);
      syncExitWatcher();
      return result;
    };
    document.addEventListener(
      'close',
      (event) => {
        const target = event.target;
        if (target && target.tagName === 'DIALOG') {
          handleDialogClose(target);
          syncExitWatcher();
        }
      },
      true
    );
    patched = true;
  }

  function pushModal(dialog) {
    if (!dialog || untrackedDialogs.has(dialog)) {
      syncExitWatcher();
      return;
    }
    if (stack.some((entry) => entry.type === 'modal' && entry.dialog === dialog)) return;
    // A modal never sits below the base tab entry.
    if (!stack.length) stack.push({ type: 'tab', id: initialTab });
    stack.push({ type: 'modal', dialog });
    trimStack();
    pushStateEntry();
    syncExitWatcher();
  }

  function pushTab(tabId) {
    const top = stack[stack.length - 1];
    if (top && top.type === 'tab' && top.id === tabId) return false;
    if (!stack.length) {
      stack.push({ type: 'tab', id: tabId });
      syncExitWatcher();
      return false;
    }
    stack.push({ type: 'tab', id: tabId });
    trimStack();
    pushStateEntry();
    syncExitWatcher();
    return true;
  }

  function replaceTab(tabId) {
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      if (stack[i].type === 'tab') {
        stack[i].id = tabId;
        return;
      }
    }
    if (!stack.length) stack.push({ type: 'tab', id: tabId });
  }

  function pushPlayer() {
    const top = stack[stack.length - 1];
    if (top && top.type === 'player') return false;
    if (!stack.length) stack.push({ type: 'tab', id: 'watch' });
    stack.push({ type: 'player' });
    trimStack();
    pushStateEntry();
    syncExitWatcher();
    return true;
  }

  function removePlayer() {
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      if (stack[i].type === 'player') {
        stack.splice(i, 1);
        reconcile();
        syncExitWatcher();
        return true;
      }
    }
    return false;
  }

  function pushLayer(id, undo) {
    const top = stack[stack.length - 1];
    if (top && top.type === 'layer' && top.id === id) return false;
    if (!stack.length) stack.push({ type: 'tab', id: initialTab });
    stack.push({ type: 'layer', id, undo });
    trimStack();
    pushStateEntry();
    syncExitWatcher();
    return true;
  }

  function removeLayer(id) {
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      if (stack[i].type === 'layer' && stack[i].id === id) {
        stack.splice(i, 1);
        reconcile();
        syncExitWatcher();
        return true;
      }
    }
    return false;
  }

  /**
   * Dismissing the exit dialog while the history sits on the guard entry:
   * move forward back onto the app entry that is already ahead of it.
   */
  function leaveExit() {
    if (forwardTimer) {
      clearTimeout(forwardTimer);
      forwardTimer = null;
    }
    const st = history.state;
    if (isAppState(st)) {
      if (Number(st.depth) < stack.length - 1) pushStateEntry();
      else reconcile();
      return;
    }
    forwarding = true;
    setTimeout(() => {
      forwarding = false;
    }, 700);
    try {
      history.forward();
    } catch (error) {
      /* ignore */
    }
    forwardTimer = setTimeout(() => {
      forwardTimer = null;
      forwarding = false;
      const cur = history.state;
      if (!isAppState(cur)) pushStateEntry();
      else extraBase = 0;
    }, 280);
  }

  /**
   * v1.5.7 — Android close-request guard.
   * A CloseWatcher created while the app sits at its base entry receives the
   * Android Back press as a close request before the browser touches history,
   * so the exit confirmation shows even on the first Back press of a fresh open
   * (when Chrome skips history entries pushed without a user gesture).
   */
  function armExitWatcher() {
    if (exitWatcher || !CLOSE_WATCHER || !ANDROID_UA) return;
    try {
      const watcher = new window.CloseWatcher();
      watcher.addEventListener('close', () => {
        if (exitWatcher === watcher) exitWatcher = null;
        if (!leavingIntentionally && typeof onExitRequest === 'function') {
          try {
            onExitRequest();
          } catch (error) {
            /* ignore */
          }
        }
      });
      exitWatcher = watcher;
    } catch (error) {
      exitWatcher = null;
    }
  }

  function disarmExitWatcher() {
    if (!exitWatcher) return;
    const watcher = exitWatcher;
    exitWatcher = null;
    try {
      watcher.destroy();
    } catch (error) {
      /* ignore */
    }
  }

  function syncExitWatcher() {
    if (!CLOSE_WATCHER || !ANDROID_UA) return;
    const st = history.state;
    const atBase = stack.length === 1 && isAppState(st) && Number(st.depth) === 0;
    const dialogOpen =
      typeof document !== 'undefined' && Boolean(document.querySelector('dialog[open]'));
    if (atBase && !dialogOpen && !leavingIntentionally) armExitWatcher();
    else disarmExitWatcher();
  }

  /**
   * "종료" from the exit confirmation: leave the page when the browser allows it.
   * From the base app entry (close-request path) the browser must step past our
   * guard entry as well, so it goes back two entries; from the guard entry
   * (history path) one step reaches the page before the app. Any guard popstate
   * caused by this is ignored so the dialog does not reopen while leaving.
   */
  function leaveApp() {
    leavingIntentionally = true;
    disarmExitWatcher();
    const st = history.state;
    const onGuard = Boolean(st && st.nd === ND_NAV && st.role === 'guard');
    try {
      if (onGuard) {
        // At the guard entry: one step back reaches the page before the app.
        history.back();
      } else {
        // Same-document entries behind us: the original guard entry, an optional
        // gesture-pushed duplicate base entry, and every earlier tab/player/modal
        // entry on the stack. One more step leaves the app page.
        const steps = 2 + extraBase + Math.max(0, stack.length - 1);
        history.go(-steps);
      }
    } catch (error) {
      /* ignore */
    }
  }

  /**
   * After the "종료" button tried to close the tab and the browser kept the
   * page open (Back at the first entry did nothing), make sure the app is
   * back on a live app entry so it remains usable and Back re-arms the dialog.
   */
  function ensureAppEntry() {
    leavingIntentionally = false;
    forwarding = false;
    extraBase = 0;
    const st = history.state;
    if (isAppState(st)) {
      if (Number(st.depth) < stack.length - 1) pushStateEntry();
      else reconcile();
      syncExitWatcher();
      return;
    }
    // We are on the guard entry (or an unknown entry) — add the app entry again.
    pushStateEntry();
    syncExitWatcher();
  }

  function markUntrackedDialog(dialog) {
    if (dialog) untrackedDialogs.add(dialog);
  }

  /**
   * v1.6.0 — called on the first real user gesture. The base app entry pushed
   * at load has no user activation, so Android browsers may skip it (and the
   * guard behind it) when Back is pressed right after opening. A fresh base
   * entry pushed during the gesture is honoured, so Back always lands on the
   * guard (or this duplicate) and opens the exit confirmation.
   */
  function onUserGesture() {
    if (!refreshed) {
      refreshed = true;
      const st = history.state;
      const dialogOpen = typeof document !== 'undefined' && Boolean(document.querySelector('dialog[open]'));
      if (!dialogOpen && isAppState(st) && Number(st.depth) === stack.length - 1) {
        try {
          history.pushState(appState(stack.length - 1), '');
          extraBase = 1;
        } catch (error) {
          /* ignore */
        }
      }
    }
    // Re-create the CloseWatcher (it needs a user gesture once it was consumed).
    syncExitWatcher();
  }

  function arm() {
    stack.length = 0;
    stack.push({ type: 'tab', id: initialTab });
    reconciling = false;
    refreshed = false;
    extraBase = 0;
    try {
      // The current (loaded) entry becomes the guard sentinel, then we push
      // the first real app entry on top of it.
      history.replaceState(guardState(), '');
      history.pushState(appState(0), '');
    } catch (error) {
      /* ignore */
    }
    window.addEventListener('popstate', handlePopState);
    const gestureOpts = { capture: true, passive: true };
    // Activation-granting events (touch end / pointer up / click / key).
    for (const evt of ['pointerup', 'touchend', 'click', 'keydown']) {
      window.addEventListener(evt, onUserGesture, gestureOpts);
    }
    // Early wake-up: re-check the CloseWatcher as soon as the finger lands.
    for (const evt of ['pointerdown', 'touchstart']) {
      window.addEventListener(evt, syncExitWatcher, gestureOpts);
    }
    patchDialogShowModal();
    syncExitWatcher();
  }

  arm();

  return {
    pushTab,
    replaceTab,
    pushPlayer,
    removePlayer,
    pushLayer,
    removeLayer,
    leaveExit,
    leaveApp,
    ensureAppEntry,
    markUntrackedDialog,
    getStack: () => stack.map((entry) => ({ ...entry, dialog: undefined })),
  };
}
