/*
 * Daily Pace service worker (Batch 7 Phase 4 — Web Push).
 *
 * Deliberately minimal: it displays generic push notifications and routes
 * taps to allowlisted in-app destinations. There is NO fetch handler and
 * nothing is cached — authenticated API responses must never be stored,
 * and the app shell is served fresh by the network.
 */

const UUID = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}'
const DEEP_LINK = new RegExp(`^/(?:notifications|reminders|savings/plans)/${UUID}$`, 'i')

function safeDeepLink(value) {
  if (typeof value !== 'string') return '/notifications'
  if (value === '/notifications') return value
  return DEEP_LINK.test(value) ? value : '/notifications'
}

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

async function notifyClients(message) {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  clients.forEach((client) => client.postMessage(message))
}

self.addEventListener('push', (event) => {
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch {
    payload = {}
  }
  // Payloads are generic by contract (no financial details on the lock
  // screen); fall back to generic copy if anything is missing.
  const title = typeof payload.title === 'string' && payload.title ? payload.title : 'Daily Pace'
  const body = typeof payload.body === 'string' && payload.body
    ? payload.body
    : 'You have a new notification.'
  const deepLink = safeDeepLink(payload.deepLink)
  event.waitUntil((async () => {
    await self.registration.showNotification(title, {
      body,
      icon: '/icons/icon-192-v2.png',
      badge: '/icons/icon-192-v2.png',
      tag: typeof payload.tag === 'string' && payload.tag ? payload.tag : undefined,
      data: {
        id: typeof payload.id === 'string' ? payload.id : null,
        kind: typeof payload.kind === 'string' ? payload.kind : null,
        deepLink,
      },
    })
    // Refresh the badge/inbox in any open tab. Displaying the push does
    // not mark anything read; the page does that only after the user
    // opens it and the account check passes.
    await notifyClients({ type: 'inbox-refresh' })
  })())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const deepLink = safeDeepLink(event.notification.data && event.notification.data.deepLink)
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const sameOrigin = clients.filter((client) => new URL(client.url).origin === self.location.origin)
    // Prefer a signed-in dashboard tab: focus it and let the page route
    // the deep link through its existing resolution (which validates the
    // notification belongs to the account before marking it read).
    const dashboard = sameOrigin.find((client) => new URL(client.url).pathname === '/dashboard')
      || sameOrigin.find((client) => client.focused)
    if (dashboard) {
      await dashboard.focus()
      dashboard.postMessage({ type: 'inbox-refresh', deepLink })
      return
    }
    if (sameOrigin.length && 'navigate' in sameOrigin[0]) {
      const client = await sameOrigin[0].navigate(deepLink)
      if (client) await client.focus()
      return
    }
    await self.clients.openWindow(deepLink)
  })())
})

self.addEventListener('pushsubscriptionchange', (event) => {
  // The browser replaced (or dropped) the subscription. Re-subscribe with
  // the old options where possible, then tell any open page to
  // re-register with the backend — the worker has no bearer token, so it
  // cannot register by itself. If no page is open, the next sign-in
  // reconciles: the stored endpoint hash no longer matches, so the old
  // device row is deleted and the new endpoint registered.
  event.waitUntil((async () => {
    try {
      if (!event.newSubscription) {
        const options = (event.oldSubscription && event.oldSubscription.options)
          || { userVisibleOnly: true }
        await self.registration.pushManager.subscribe(options)
      }
    } catch {
      // The page-side reconcile on next open handles recovery.
    }
    await notifyClients({ type: 'push-subscription-changed' })
  })())
})
