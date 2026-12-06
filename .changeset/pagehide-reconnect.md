---
'shared-worker-utils': minor
---

`SharedWorkerClient` disconnects on `pagehide` instead of `beforeunload`, so a
page restored from the back/forward cache no longer has a closed connection. The
constructor also accepts a function that creates the `SharedWorker`, which lets
the client disconnect when the page enters the cache and reconnect when it's
restored.
