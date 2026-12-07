import WebKit

/// A chat the user long-pressed in the site's chat list.
struct ChatTarget: Identifiable {
    let id = UUID()
    let href: String
    let title: String
}

/// Long-press-to-delete for Higgsfield chats.
///
/// The script runs in its own JavaScript world, so the site can neither see it
/// nor call it. It does two things:
/// 1. Spots a long-press on a chat link and tells the app, which shows a
///    native "Delete Chat" prompt.
/// 2. When you confirm, it deletes the chat through the site's own controls:
///    it opens the chat's "⋯" menu (or right-click menu), picks Delete, and
///    accepts the site's confirmation dialog.
///
/// If Higgsfield changes its page layout, `isChatLink` and `findMenuButton`
/// below are the places to adjust.
enum ChatTools {
    static let messageName = "hfChat"

    @MainActor static var world: WKContentWorld { .defaultClient }

    /// Called with `href` as an argument; resolves to a status string.
    static let deleteCall = "return await window.hfChatTools.deleteChat(href);"

    static let script = #"""
    (() => {
      if (window.hfChatTools) return;

      const HOLD_MS = 450;   // a little before iOS's own long-press menu
      const MOVE_PX = 10;    // moving more than this is a scroll, not a hold
      const CHAT_SECTIONS = /^(supercomputer|chat|chats|c|agent|assist|conversation|conversations)$/i;
      const NOT_CHATS = /^(projects?|apps?|games?|gaming|skills?|connectors?|memory|settings|faceless-channel)$/i;
      const ID_LIKE = /^(?=.*\d)[A-Za-z0-9_-]{8,}$/;

      // ---------- Which links are chats ----------

      function isChatLink(a) {
        if (!a || !a.getAttribute) return false;
        let url;
        try { url = new URL(a.getAttribute('href'), location.href); } catch (e) { return false; }
        if (url.origin !== location.origin) return false;
        const parts = url.pathname.split('/').filter(Boolean);
        if (parts.length < 2) return false;
        if (!parts.some(p => CHAT_SECTIONS.test(p))) return false;
        if (parts.some(p => NOT_CHATS.test(p))) return false;
        return ID_LIKE.test(parts[parts.length - 1]);
      }

      function chatLinkFrom(node) {
        const a = node && node.closest ? node.closest('a[href]') : null;
        return isChatLink(a) ? a : null;
      }

      function findLink(href) {
        return [...document.querySelectorAll('a[href]')].find(a => a.href === href && isChatLink(a)) || null;
      }

      function titleOf(a) {
        const text = (a.innerText || a.textContent || '').trim().split('\n')[0].trim();
        return text.length > 60 ? text.slice(0, 57) + '…' : text;
      }

      // ---------- Long-press detection ----------

      let timer = null, start = null, pressed = null, swallowClick = false;

      function cancelHold() {
        clearTimeout(timer);
        timer = null;
        pressed = null;
      }

      document.addEventListener('touchstart', e => {
        if (e.touches.length !== 1) { cancelHold(); return; }
        const a = chatLinkFrom(e.target);
        if (!a) return;
        // Stop iOS's link preview and text selection on chat rows.
        a.style.webkitTouchCallout = 'none';
        a.style.webkitUserSelect = 'none';
        const t = e.touches[0];
        start = { x: t.clientX, y: t.clientY };
        pressed = a;
        clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          if (!pressed) return;
          swallowClick = true;
          setTimeout(() => { swallowClick = false; }, 1000);
          window.webkit.messageHandlers.hfChat.postMessage({
            type: 'longPress',
            href: pressed.href,
            title: titleOf(pressed)
          });
          pressed = null;
        }, HOLD_MS);
      }, { capture: true, passive: true });

      document.addEventListener('touchmove', e => {
        if (!timer || !start || !e.touches.length) return;
        const t = e.touches[0];
        if (Math.hypot(t.clientX - start.x, t.clientY - start.y) > MOVE_PX) cancelHold();
      }, { capture: true, passive: true });

      document.addEventListener('touchend', () => { if (timer) cancelHold(); }, { capture: true, passive: true });
      document.addEventListener('touchcancel', cancelHold, { capture: true, passive: true });

      // Lifting the finger after a long-press must not also open the chat.
      document.addEventListener('click', e => {
        if (swallowClick && chatLinkFrom(e.target)) {
          e.preventDefault();
          e.stopPropagation();
          swallowClick = false;
        }
      }, true);

      // ---------- Driving the site's own delete controls ----------

      const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

      async function waitFor(find, ms) {
        const end = Date.now() + ms;
        while (Date.now() < end) {
          const found = find();
          if (found) return found;
          await sleep(80);
        }
        return null;
      }

      function isVisible(el) {
        if (!el || !el.isConnected) return false;
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
      }

      function textOf(el) {
        return (el.innerText || el.textContent || '').trim();
      }

      // A full mouse-style click: some menus open on pointerdown, others on click.
      function press(el) {
        const r = el.getBoundingClientRect();
        const base = {
          bubbles: true, cancelable: true, composed: true, view: window,
          button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2
        };
        const down = { ...base, buttons: 1 };
        el.dispatchEvent(new PointerEvent('pointerdown', { ...down, pointerType: 'mouse', isPrimary: true }));
        el.dispatchEvent(new MouseEvent('mousedown', down));
        el.dispatchEvent(new PointerEvent('pointerup', { ...base, buttons: 0, pointerType: 'mouse', isPrimary: true }));
        el.dispatchEvent(new MouseEvent('mouseup', { ...base, buttons: 0 }));
        el.dispatchEvent(new MouseEvent('click', { ...base, buttons: 0 }));
      }

      // Rows often reveal their "⋯" button only on hover.
      function hover(el) {
        const opts = { bubbles: true, view: window };
        el.dispatchEvent(new PointerEvent('pointerover', { ...opts, pointerType: 'mouse' }));
        el.dispatchEvent(new PointerEvent('pointerenter', { view: window, pointerType: 'mouse' }));
        el.dispatchEvent(new MouseEvent('mouseover', opts));
        el.dispatchEvent(new MouseEvent('mouseenter', { view: window }));
      }

      // The chat's "⋯" button: the nearest button in the same row, never
      // climbing high enough to reach another chat's row.
      function findMenuButton(a) {
        let node = a;
        while (node && node !== document.body) {
          const chatsHere = [...node.querySelectorAll('a[href]')].filter(isChatLink);
          if (chatsHere.length > 1) break;
          const buttons = [...node.querySelectorAll('button, [role="button"], [aria-haspopup]')]
            .filter(b => b !== a && !b.contains(a));
          if (buttons.length) {
            const label = b => `${b.getAttribute('aria-label') || ''} ${b.getAttribute('title') || ''}`;
            return buttons.find(b => b.hasAttribute('aria-haspopup'))
              || buttons.find(b => /more|option|menu|action|setting/i.test(label(b)))
              || buttons.find(b => !textOf(b))
              || buttons[buttons.length - 1];
          }
          node = node.parentElement;
        }
        return null;
      }

      const DELETE_WORDS = /^(delete|delete chat|delete conversation|remove|remove chat)$/i;
      const CONFIRM_WORDS = /^(delete|delete chat|delete conversation|yes|yes, delete|confirm|remove)$/i;

      // Most specific first, so the clickable element wins over its wrapper.
      const ITEM_GROUPS = [
        '[role="menuitem"], [role="option"]',
        'button, [role="button"]',
        '[role="menu"] *, [data-radix-popper-content-wrapper] *, li'
      ];

      function matching(words, root) {
        const scope = root || document;
        const found = [];
        for (const selector of ITEM_GROUPS) {
          for (const el of scope.querySelectorAll(selector)) {
            if (isVisible(el) && words.test(textOf(el))) found.push(el);
          }
        }
        return found;
      }

      // Only elements that appeared after we opened the menu count, so an
      // unrelated "Delete" button already on the page is never pressed.
      function snapshot() {
        return new Set([...matching(DELETE_WORDS), ...matching(CONFIRM_WORDS), ...document.querySelectorAll('[role="alertdialog"], [role="dialog"]')]);
      }

      function findDeleteItem(before) {
        return matching(DELETE_WORDS).find(el => !before.has(el)) || null;
      }

      function findConfirmButton(before) {
        const dialogs = [...document.querySelectorAll('[role="alertdialog"], [role="dialog"]')]
          .filter(d => isVisible(d) && !before.has(d));
        for (const dialog of dialogs) {
          const button = matching(CONFIRM_WORDS, dialog).find(el => !before.has(el));
          if (button) return button;
        }
        return null;
      }

      function closeMenus() {
        const target = document.activeElement || document.body;
        target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      }

      async function deleteChat(href) {
        const a = findLink(href);
        if (!a) return 'no-item';
        a.scrollIntoView({ block: 'nearest' });
        hover(a);
        if (a.parentElement) hover(a.parentElement);
        await sleep(150);

        let item = null;
        const before = snapshot();
        const menuButton = findMenuButton(a);
        if (menuButton) {
          press(menuButton);
          item = await waitFor(() => findDeleteItem(before), 1500);
        }
        if (!item) {
          // Some lists use a right-click menu instead of a "⋯" button.
          closeMenus();
          const r = a.getBoundingClientRect();
          a.dispatchEvent(new MouseEvent('contextmenu', {
            bubbles: true, cancelable: true, view: window, button: 2,
            clientX: r.left + 12, clientY: r.top + r.height / 2
          }));
          item = await waitFor(() => findDeleteItem(before), 1200);
        }
        if (!item) {
          closeMenus();
          return 'no-delete';
        }

        const beforeConfirm = snapshot();
        press(item);
        const confirm = await waitFor(() => findConfirmButton(beforeConfirm), 2500);
        if (confirm) press(confirm);

        const gone = await waitFor(() => !findLink(href), 4000);
        return gone ? 'deleted' : 'uncertain';
      }

      window.hfChatTools = { deleteChat };
    })();
    """#
}
