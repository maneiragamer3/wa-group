/**
 * WA GROUP EXTRACTOR — Service Worker (Manifest V3)
 * Gerencia estado inicial de armazenamento local e roteamento leve de mensagens
 * entre popup, content script e painel lateral, sem tráfego externo.
 */

const DEFAULT_PREFERENCES = {
  sidebarOpen: false,
  exportMode: 'unique',
  lastUpdated: null
};

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    const existing = await chrome.storage.local.get(['preferences', 'groupsCache', 'processedContacts']);
    if (!existing.preferences) {
      await chrome.storage.local.set({ preferences: DEFAULT_PREFERENCES });
    }
    if (!existing.groupsCache) {
      await chrome.storage.local.set({ groupsCache: [] });
    }
    if (!existing.processedContacts) {
      await chrome.storage.local.set({ processedContacts: [] });
    }
  }
});

const attachedTabs = new Set();
const tabCursors = new Map();

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randBetween(min, max) {
  return min + Math.random() * (max - min);
}

function attachDebugger(tabId) {
  return new Promise((resolve) => {
    if (!chrome.debugger) {
      resolve({ ok: false, error: 'API debugger indisponível' });
      return;
    }
    if (attachedTabs.has(tabId)) {
      resolve({ ok: true, alreadyAttached: true });
      return;
    }
    chrome.debugger.attach({ tabId }, '1.3', () => {
      const err = chrome.runtime.lastError;
      if (err) {
        if (/already attached/i.test(err.message || '')) {
          attachedTabs.add(tabId);
          resolve({ ok: true, alreadyAttached: true });
        } else {
          resolve({ ok: false, error: err.message || 'Falha ao ativar toque real' });
        }
        return;
      }
      attachedTabs.add(tabId);
      resolve({ ok: true });
    });
  });
}

function detachDebugger(tabId) {
  return new Promise((resolve) => {
    if (!chrome.debugger || !attachedTabs.has(tabId)) {
      attachedTabs.delete(tabId);
      tabCursors.delete(tabId);
      resolve({ ok: true });
      return;
    }
    chrome.debugger.detach({ tabId }, () => {
      attachedTabs.delete(tabId);
      tabCursors.delete(tabId);
      resolve({ ok: true });
    });
  });
}

function sendCdp(tabId, method, params = {}) {
  return new Promise((resolve) => {
    if (!chrome.debugger || !attachedTabs.has(tabId)) {
      resolve({ ok: false, detached: true });
      return;
    }
    chrome.debugger.sendCommand({ tabId }, method, params, (result) => {
      const err = chrome.runtime.lastError;
      if (err) {
        if (/not attached|detached|target closed/i.test(err.message || '')) {
          attachedTabs.delete(tabId);
          tabCursors.delete(tabId);
        }
        resolve({ ok: false, error: err.message || 'CDP error' });
        return;
      }
      resolve({ ok: true, result });
    });
  });
}

async function performHumanTap(tabId, targetX, targetY) {
  if (!attachedTabs.has(tabId)) return { ok: false, detached: true };

  const prev = tabCursors.get(tabId) || {
    x: Math.max(20, targetX - randBetween(40, 140)),
    y: Math.max(20, targetY - randBetween(25, 90))
  };

  const steps = 4 + Math.floor(Math.random() * 4);
  const arcOffsetY = randBetween(-14, 14);
  const arcOffsetX = randBetween(-10, 10);

  for (let s = 1; s <= steps; s += 1) {
    const t = s / steps;
    const ease = 1 - Math.pow(1 - t, 2);
    const curve = Math.sin(t * Math.PI);
    const ix = Math.round(prev.x + (targetX - prev.x) * ease + arcOffsetX * curve);
    const iy = Math.round(prev.y + (targetY - prev.y) * ease + arcOffsetY * curve);
    const mv = await sendCdp(tabId, 'Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: ix,
      y: iy,
      pointerType: 'mouse'
    });
    if (!mv.ok) return mv;
    await sleepMs(Math.round(randBetween(12, 28)));
  }

  tabCursors.set(tabId, { x: Math.round(targetX), y: Math.round(targetY) });
  await sleepMs(Math.round(randBetween(35, 85)));

  const down = await sendCdp(tabId, 'Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: Math.round(targetX),
    y: Math.round(targetY),
    button: 'left',
    buttons: 1,
    clickCount: 1,
    pointerType: 'mouse'
  });
  if (!down.ok) return down;

  await sleepMs(Math.round(randBetween(58, 122)));

  const up = await sendCdp(tabId, 'Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: Math.round(targetX),
    y: Math.round(targetY),
    button: 'left',
    buttons: 0,
    clickCount: 1,
    pointerType: 'mouse'
  });
  return up;
}

async function performHumanType(tabId, text, clearFirst = true) {
  if (!attachedTabs.has(tabId)) return { ok: false, detached: true };

  if (clearFirst) {
    await sendCdp(tabId, 'Input.dispatchKeyEvent', {
      type: 'keyDown',
      modifiers: 2,
      key: 'a',
      code: 'KeyA',
      windowsVirtualKeyCode: 65
    });
    await sleepMs(Math.round(randBetween(20, 45)));
    await sendCdp(tabId, 'Input.dispatchKeyEvent', {
      type: 'keyUp',
      modifiers: 2,
      key: 'a',
      code: 'KeyA',
      windowsVirtualKeyCode: 65
    });
    await sleepMs(Math.round(randBetween(35, 70)));
    await sendCdp(tabId, 'Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Backspace',
      code: 'Backspace',
      windowsVirtualKeyCode: 8
    });
    await sleepMs(Math.round(randBetween(25, 50)));
    await sendCdp(tabId, 'Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Backspace',
      code: 'Backspace',
      windowsVirtualKeyCode: 8
    });
    await sleepMs(Math.round(randBetween(60, 120)));
  }

  const chars = Array.from(String(text || ''));
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    if (!attachedTabs.has(tabId)) return { ok: false, detached: true };
    if (/^\d$/.test(ch)) {
      const codeNum = 48 + Number.parseInt(ch, 10);
      await sendCdp(tabId, 'Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: ch,
        code: `Digit${ch}`,
        text: ch,
        unmodifiedText: ch,
        windowsVirtualKeyCode: codeNum
      });
      await sleepMs(Math.round(randBetween(18, 42)));
      await sendCdp(tabId, 'Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: ch,
        code: `Digit${ch}`,
        windowsVirtualKeyCode: codeNum
      });
    } else {
      const ins = await sendCdp(tabId, 'Input.insertText', { text: ch });
      if (!ins.ok) return ins;
    }
    const pause = Math.random() < 0.14 ? randBetween(135, 220) : randBetween(48, 108);
    await sleepMs(Math.round(pause));
  }

  return { ok: true };
}

if (chrome.debugger?.onDetach) {
  chrome.debugger.onDetach.addListener((source) => {
    if (source?.tabId) {
      attachedTabs.delete(source.tabId);
      tabCursors.delete(source.tabId);
    }
  });
}

chrome.tabs.onRemoved.addListener((tabId) => {
  attachedTabs.delete(tabId);
  tabCursors.delete(tabId);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) {
    return false;
  }

  if (message.type === 'FIND_WHATSAPP_TAB') {
    chrome.tabs.query({ url: 'https://web.whatsapp.com/*' }, (tabs) => {
      const activeTab = tabs.find((t) => t.active) || tabs[0] || null;
      sendResponse({ tab: activeTab });
    });
    return true;
  }

  if (message.type === 'FOCUS_WHATSAPP_TAB') {
    chrome.tabs.query({ url: 'https://web.whatsapp.com/*' }, (tabs) => {
      if (tabs.length > 0) {
        const target = tabs[0];
        chrome.tabs.update(target.id, { active: true }, () => {
          if (target.windowId) {
            chrome.windows.update(target.windowId, { focused: true });
          }
          sendResponse({ ok: true, tabId: target.id });
        });
      } else {
        chrome.tabs.create({ url: 'https://web.whatsapp.com/' }, (created) => {
          sendResponse({ ok: true, tabId: created.id, created: true });
        });
      }
    });
    return true;
  }

  const senderTabId = sender?.tab?.id;

  if (message.type === 'CDP_ATTACH') {
    if (!senderTabId) {
      sendResponse({ ok: false, error: 'Aba não identificada' });
      return false;
    }
    attachDebugger(senderTabId).then(sendResponse);
    return true;
  }

  if (message.type === 'CDP_DETACH') {
    if (!senderTabId) {
      sendResponse({ ok: true });
      return false;
    }
    detachDebugger(senderTabId).then(sendResponse);
    return true;
  }

  if (message.type === 'CDP_HUMAN_TAP') {
    if (!senderTabId || !attachedTabs.has(senderTabId)) {
      sendResponse({ ok: false, detached: true });
      return false;
    }
    performHumanTap(senderTabId, Number(message.x), Number(message.y)).then(sendResponse);
    return true;
  }

  if (message.type === 'CDP_HUMAN_TYPE') {
    if (!senderTabId || !attachedTabs.has(senderTabId)) {
      sendResponse({ ok: false, detached: true });
      return false;
    }
    performHumanType(senderTabId, message.text, message.clearFirst !== false).then(sendResponse);
    return true;
  }

  if (message.type === 'CDP_PRESS_ESCAPE') {
    if (!senderTabId || !attachedTabs.has(senderTabId)) {
      sendResponse({ ok: false, detached: true });
      return false;
    }
    (async () => {
      await sendCdp(senderTabId, 'Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'Escape',
        code: 'Escape',
        windowsVirtualKeyCode: 27
      });
      await sleepMs(45);
      const res = await sendCdp(senderTabId, 'Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Escape',
        code: 'Escape',
        windowsVirtualKeyCode: 27
      });
      sendResponse(res);
    })();
    return true;
  }

  if (message.type === 'CDP_KEEPALIVE') {
    sendResponse({ ok: true, attached: Boolean(senderTabId && attachedTabs.has(senderTabId)) });
    return false;
  }

  return false;
});
