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
// • Opening any <dialog> pushes one history entry → Back closes the top dialog.
// • Closing a dialog programmatically (X, Escape, backdrop click, code) removes
//   its entry by stepping the history back once, so no stale dead entries pile up.
// • Switching main tabs pushes an entry (duplicate consecutive tabs are ignored)
//   → Back returns to the previous tab.
// • At the guard entry, Back opens the exit-confirmation dialog. If the user
//   stays ("계속 집중하기"), history.forward() returns to the app entry ahead.

const ND_NAV = 'nd-nav';
const MAX_STACK = 80;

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
    reconciling = false;
    const st = event.state;
    if (!st || st.nd !== ND_NAV) {
      // Left the app (external history entry) — nothing to manage.
      return;
    }
    if (st.role === 'guard') {
      if (typeof onExitRequest === 'function') onExitRequest();
      return;
    }
    if (st.role !== 'app') return;
    if (forwardTimer) {
      clearTimeout(forwardTimer);
      forwardTimer = null;
    }
    const depth = Number(st.depth);
    if (!Number.isFinite(depth) || depth < 0) return;
    if (depth >= stack.length) {
      // Forward button / stale entry beyond the current stack: step back.
      reconcile();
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
      return result;
    };
    document.addEventListener(
      'close',
      (event) => {
        const target = event.target;
        if (target && target.tagName === 'DIALOG') handleDialogClose(target);
      },
      true
    );
    patched = true;
  }

  function pushModal(dialog) {
    if (!dialog || untrackedDialogs.has(dialog)) return;
    if (stack.some((entry) => entry.type === 'modal' && entry.dialog === dialog)) return;
    // A modal never sits below the base tab entry.
    if (!stack.length) stack.push({ type: 'tab', id: initialTab });
    stack.push({ type: 'modal', dialog });
    trimStack();
    pushStateEntry();
  }

  function pushTab(tabId) {
    const top = stack[stack.length - 1];
    if (top && top.type === 'tab' && top.id === tabId) return false;
    if (!stack.length) {
      stack.push({ type: 'tab', id: tabId });
      return false;
    }
    stack.push({ type: 'tab', id: tabId });
    trimStack();
    pushStateEntry();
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
    return true;
  }

  function removePlayer() {
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      if (stack[i].type === 'player') {
        stack.splice(i, 1);
        reconcile();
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
    return true;
  }

  function removeLayer(id) {
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      if (stack[i].type === 'layer' && stack[i].id === id) {
        stack.splice(i, 1);
        reconcile();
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
    try {
      history.forward();
    } catch (error) {
      /* ignore */
    }
    forwardTimer = setTimeout(() => {
      forwardTimer = null;
      const cur = history.state;
      if (!isAppState(cur)) pushStateEntry();
    }, 280);
  }

  /**
   * After the "종료" button tried to close the tab and the browser kept the
   * page open (Back at the first entry did nothing), make sure the app is
   * back on a live app entry so it remains usable and Back re-arms the dialog.
   */
  function ensureAppEntry() {
    const st = history.state;
    if (isAppState(st)) {
      if (Number(st.depth) < stack.length - 1) pushStateEntry();
      else reconcile();
      return;
    }
    // We are on the guard entry (or an unknown entry) — add the app entry again.
    pushStateEntry();
  }

  function markUntrackedDialog(dialog) {
    if (dialog) untrackedDialogs.add(dialog);
  }

  function arm() {
    stack.length = 0;
    stack.push({ type: 'tab', id: initialTab });
    reconciling = false;
    try {
      // The current (loaded) entry becomes the guard sentinel, then we push
      // the first real app entry on top of it.
      history.replaceState(guardState(), '');
      history.pushState(appState(0), '');
    } catch (error) {
      /* ignore */
    }
    window.addEventListener('popstate', handlePopState);
    patchDialogShowModal();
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
    ensureAppEntry,
    markUntrackedDialog,
    getStack: () => stack.map((entry) => ({ ...entry, dialog: undefined })),
  };
}
