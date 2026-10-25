# Administration demo

This disposable Vite app previews the `rlz-engine` administration UI with in-memory audit records. It mocks the two administrative RPC routes in the browser, so it does not need a server, database, or admin-secret file. The demo credential is `demo-admin-secret`.

Run the demo from the repository root:

```sh
npm run demo
```

Vite loads the administration components directly from `src/` and refreshes the page when they change. The demo uses the root project's installed dependencies and mocked audit RPC, so it needs no separate install or backend. Remove `demo/admin` to delete the demo; it is not included in the published package.
