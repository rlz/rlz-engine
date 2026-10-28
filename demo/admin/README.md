# Administration demo

This disposable Vite app previews the `rlz-engine` administration UI against the real audit-log RPC and SQLite storage. Every start recreates `.demo-data/logs.sqlite`, seeds it with 600 sample audit records over the last 50 minutes, including long structured fields for checking vertical and horizontal table scrolling, and writes a local admin-secret hash. The demo signs in automatically with the development credential `demo-admin-secret`.

Run the demo from the repository root:

```sh
npm run demo
```

Vite loads the administration components directly from `src/` and refreshes the page when they change. The Vite server proxies administrative RPC requests to a local Fastify server started by the same command. Generated state stays under the ignored `.demo-data/` directory and is wiped at each start, so it can also be removed manually at any time. Remove `demo/admin` to delete the demo; it is not included in the published package.
