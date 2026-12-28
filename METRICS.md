# Metrics

Measured on 2026-12-27 with Docker Engine 29.10 on Linux, in an emulated virtual machine without hardware acceleration (6 vCPUs, 2 GB RAM). Emulation makes everything many times slower than a normal machine, so read the times as a worst case. The request and test counts don't depend on speed.

| What | Result | Command |
| --- | --- | --- |
| Failed requests during 5 redeploys and a rollback | 0 of 16,587 | `npm run test:load` |
| First deploy, trigger to live | 47.4 s | `npm run test:load` |
| Average redeploy under load, trigger to live | 117.1 s | `npm run test:load` |
| Rollback under load | 49.2 s | `npm run test:load` |
| Unit tests | 33 of 33 passed | `npm test` |
| Integration tests | 8 of 8 passed | `npm run test:integration` |

The integration tests ran with `HEALTH_TIMEOUT=150` and longer test timeouts, because apps take around 20 seconds to boot under emulation.
