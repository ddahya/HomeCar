// Installed only in the projected dashboard on its configured HTTP(S) origin.
// All native-facing results belong to a fixed vocabulary. Never return page content.
(() => {
  if (window.homeCarController) return;
  let selected = null;
  let armed = null;
  let lastConfirmedText = "";
  let temporaryTab = false;
  let expectedKeyTarget = null;
  let keyExpiry = 0;
  let wheelEnabled = false;
  let wheelDiagnostics = false;
  // A native key pair is asynchronous relative to a Lit render. If the focused node
  // changes before Chromium receives the pair, block it before card listeners run.
  function checkKey(e) {
    if (!expectedKeyTarget || performance.now() > keyExpiry) return;
    if (selected !== expectedKeyTarget || !selected.isConnected ||
        !inside(e.composedPath()[0], selected) || !inside(active(), selected)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
    if (e.type === "keyup") expectedKeyTarget = null;
  }
  window.addEventListener("keydown", checkKey, true);
  window.addEventListener("keyup", checkKey, true);
  const ring = document.createElement("div");
  ring.setAttribute("aria-hidden", "true");
  ring.style.cssText = "display:none;position:fixed;pointer-events:none;z-index:2147483647;box-sizing:border-box;border:3px solid #54b9ff;box-shadow:inset 0 0 0 2px #102438;border-radius:6px";
  document.documentElement.appendChild(ring);

  function parent(el) {
    return el.assignedSlot || el.parentElement || el.getRootNode().host || null;
  }
  function inside(el, ancestor) {
    for (; el; el = parent(el)) if (el === ancestor) return true;
    return false;
  }
  function active() {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el;
  }
  let refreshFrame = 0;
  function schedulePaint() {
    if (!selected || refreshFrame) return;
    refreshFrame = requestAnimationFrame(() => { refreshFrame = 0; paint(); });
  }
  const changes = new MutationObserver(schedulePaint);
  const sizes = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedulePaint) : null;
  function watch(el) {
    changes.disconnect();
    sizes?.disconnect();
    sizes?.observe(el);
    // A document observer cannot see mutations inside a shadow root.
    for (let item = el; item; item = parent(item)) {
      changes.observe(item, {attributes:true, childList:true});
      const root = item.getRootNode();
      if (!item.parentElement && root.host) changes.observe(root, {childList:true});
    }
  }
  function clear() {
    changes.disconnect();
    sizes?.disconnect();
    if (temporaryTab && selected?.getAttribute("tabindex") === "-1") selected.removeAttribute("tabindex");
    selected = null;
    armed = null;
    temporaryTab = false;
    ring.style.display = "none";
    return "cleared";
  }
  function paint() {
    if (!selected?.isConnected || !selected.getClientRects().length) return clear();
    const r = selected.getBoundingClientRect();
    Object.assign(ring.style, {display:"block", left:r.left+"px", top:r.top+"px",
      width:r.width+"px", height:r.height+"px"});
  }
  function blocked(el) {
    return el.hidden || el.inert || el.matches(':disabled,[aria-disabled="true"],[aria-hidden="true"]');
  }
  const actionable = 'button,a[href],summary,select,textarea,input:not([type=hidden]),[contenteditable=true],[role=button],[role=switch],[role=checkbox],[role=tab],[role=menuitem],[role=link],[tabindex]';
  function collect() {
    const list = [];
    const containers = new Set();
    let modal = null;
    function walk(el, outer) {
      if (el === ring || blocked(el)) return;
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return;
      if (el.matches('dialog[open],[aria-modal="true"],ha-dialog[open]')) modal = el;
      let container = outer;
      if ((el.matches(actionable) && (el.tabIndex >= 0 || el === selected || el.matches('[role],button,input,a[href],summary,textarea,select,[contenteditable=true]'))) ||
          el.actionHandler?.options) {
        if (el instanceof HTMLElement && el.getClientRects().length && el.getBoundingClientRect().width > 0) {
          list.push(el);
          if (outer) containers.add(outer);
          container = el;
        }
      }
      const children = el.localName === "slot" ? el.assignedElements({flatten:true}) : null;
      for (const child of children?.length ? children : (el.shadowRoot || el).children) walk(child, container);
    }
    if (document.body) walk(document.body, null);
    return list.filter(el => !containers.has(el) && (!modal || inside(el, modal)));
  }
  function focus(el) {
    if (selected !== el) clear();
    if (!el.hasAttribute("tabindex") && el.tabIndex < 0) {
      el.setAttribute("tabindex", "-1");
      temporaryTab = true;
    }
    selected = el;
    watch(el);
    el.focus({preventScroll:true});
    if (!inside(active(), el)) { clear(); return "unfocused"; }
    el.scrollIntoView({block:"nearest", inline:"nearest", behavior:"instant"});
    paint();
    return "focused";
  }
  function labelOf(el) {
    return (el.innerText || el.getAttribute("aria-label") || el.getAttribute("title") || "").trim().toLowerCase();
  }
  function findAnchor(list) {
    const activeSel = '[aria-selected="true"],[aria-current="page"],[aria-current="true"],.active,.selected,.iron-selected';
    for (let i = 0; i < list.length; i++) {
      let cur = list[i];
      for (let d = 0; d < 4 && cur; d++, cur = parent(cur)) {
        if (cur instanceof Element && cur.matches(activeSel)) return i;
      }
    }
    const path = (location.pathname || "").toLowerCase().replace(/\/+$/, "");
    const slug = path.split("/").filter(Boolean).pop() || "";
    for (let i = 0; i < list.length; i++) {
      const href = (list[i].getAttribute("href") || "").toLowerCase().replace(/\/+$/, "");
      if (href && (href === path || (slug && href.endsWith("/" + slug)))) return i;
    }
    if (slug) {
      const normSlug = slug.replace(/[-_]+/g, " ");
      for (let i = 0; i < list.length; i++) {
        const t = labelOf(list[i]);
        if (t && (t === slug || t === normSlug)) return i;
      }
    }
    if (lastConfirmedText) {
      for (let i = 0; i < list.length; i++) {
        if (labelOf(list[i]) === lastConfirmedText) return i;
      }
    }
    return -1;
  }
  function scrollVertical(delta) {
    const roots = [document], seen = new Set();
    let best = document.scrollingElement;
    while (roots.length && seen.size < 40) {
      const r = roots.shift(); if (seen.has(r)) continue; seen.add(r);
      for (const e of r.querySelectorAll("home-assistant,home-assistant-main,partial-panel-resolver,ha-panel-lovelace,hui-root,ha-drawer,ha-app-layout,#view,#content,hui-view,hui-masonry-view,hui-sections-view,hui-panel-view")) {
        if (e.scrollHeight - e.clientHeight > 20 && (!best || (e.scrollHeight - e.clientHeight) > (best.scrollHeight - best.clientHeight))) best = e;
        if (e.shadowRoot) roots.push(e.shadowRoot);
      }
    }
    if (best && best.scrollHeight > best.clientHeight) {
      const before = best.scrollTop;
      best.scrollTop = Math.max(0, Math.min(best.scrollHeight - best.clientHeight, before + delta));
      return best.scrollTop !== before;
    }
    return false;
  }
  function move(direction) {
    const list = collect();
    if (!list.length) { clear(); return "empty"; }
    let index = list.indexOf(selected);
    let anchor = selected;
    if (index < 0) {
      const a = findAnchor(list);
      if (a >= 0) {
        if (direction === "NEXT") return focus(list[Math.min(list.length - 1, a + 1)]);
        if (direction === "PREVIOUS") return focus(list[Math.max(0, a - 1)]);
        index = a;
        anchor = list[a];
      } else {
        return focus(direction === "PREVIOUS" ? list[list.length-1] : list[0]);
      }
    }
    if (direction === "NEXT" || direction === "PREVIOUS") {
      const next = list[index + (direction === "NEXT" ? 1 : -1)];
      return next ? focus(next) : "edge";
    }
    const horizontal = direction === "LEFT" || direction === "RIGHT";
    const sign = direction === "LEFT" || direction === "UP" ? -1 : 1;
    const center = el => {
      const r = el.getBoundingClientRect();
      return [r.x + r.width/2, r.y + r.height/2];
    };
    const origin = center(anchor);
    let best = null, score = Infinity;
    let fallback = null, fallbackScore = Infinity;
    for (const el of list) {
      if (el === anchor) continue;
      const point = center(el);
      const forward = sign * (point[horizontal ? 0 : 1] - origin[horizontal ? 0 : 1]);
      const lateral = Math.abs(point[horizontal ? 1 : 0] - origin[horizontal ? 1 : 0]);
      if (forward <= 1) continue;
      if (lateral <= forward * 2) {
        const distance = forward + 3*lateral;
        if (distance < score) { best = el; score = distance; }
      } else {
        const distance = forward + 2*lateral;
        if (distance < fallbackScore) { fallback = el; fallbackScore = distance; }
      }
    }
    const target = best || fallback;
    if (target) return focus(target);
    if (!horizontal && scrollVertical(sign * 180)) {
      paint();
      return "scrolled";
    }
    return "edge";
  }
  function hit(el, x, y) {
    let top = document.elementFromPoint(x, y);
    while (top?.shadowRoot?.elementFromPoint) {
      const inner = top.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === top) break;
      top = inner;
    }
    return inside(top, el);
  }
  function confirm(strategy, requireArm) {
    const el = selected;
    const previous = armed;
    armed = null;
    if ((requireArm && previous !== el) || !el?.isConnected || !collect().includes(el) || !inside(active(), el)) {
      clear();
      return "stale";
    }
    const r = el.getBoundingClientRect();
    const x = (Math.max(0, r.left) + Math.min(innerWidth, r.right))/2;
    const y = (Math.max(0, r.top) + Math.min(innerHeight, r.bottom))/2;
    if (!hit(el, x, y)) return "obscured";
    if (strategy === "DOM") {
      lastConfirmedText = labelOf(el);
      el.click();
      return "click_sent";
    }
    if (strategy === "POINTER") {
      const options = {bubbles:true, composed:true, cancelable:true, pointerId:1,
        isPrimary:true, pointerType:"mouse", button:0, clientX:x, clientY:y};
      el.dispatchEvent(new PointerEvent("pointerdown", {...options, buttons:1}));
      if (!el.isConnected || !hit(el, x, y)) return "stale";
      el.dispatchEvent(new PointerEvent("pointerup", {...options, buttons:0}));
      return "pointer_sent";
    }
    expectedKeyTarget = el;
    keyExpiry = performance.now() + 500;
    return "key_ready";
  }
  window.addEventListener("scroll", () => { if (selected) paint(); }, true);
  window.addEventListener("resize", () => { if (selected) paint(); });
  window.addEventListener("pointerdown", e => { if (e.isTrusted) clear(); }, true);
  // Fallback for host rotation translated into Chromium wheel events.
  // Native ACTION_SCROLL consumed upstream never reaches this listener.
  window.addEventListener("wheel", e => {
    if (!wheelEnabled || !e.isTrusted || !e.cancelable || e.ctrlKey || e.altKey || e.metaKey) return;
    const target = e.composedPath()[0];
    if (target instanceof Element && target.closest("input,textarea,select,[contenteditable=true]")) return;
    const focused = active();
    if (focused?.matches("input,textarea,select,[contenteditable=true]") && focused !== selected) return;
    const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (!Number.isFinite(delta) || delta === 0) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const direction = delta > 0 ? "NEXT" : "PREVIOUS";
    const result = move(direction);
    if (wheelDiagnostics) console.debug("HomeCarWheel " + direction + " " + result);
  }, {capture:true, passive:false});
  window.homeCarController = {move, confirm, clear, arm() { armed = selected; },
    setWheelEnabled(enabled, diagnostics) {
      wheelEnabled = enabled === true;
      wheelDiagnostics = diagnostics === true;
    }};
})();
