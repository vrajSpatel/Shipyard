# Shipyard

A small, self-hosted version of Heroku. Push code to GitHub, and Shipyard builds it, checks that it works, and puts it online at its own URL.

![Shipyard dashboard after a deploy, with the build log](docs/dashboard.png)

## What it does, without the jargon

Writing an app is one job. Getting it onto a server so people can use it is another, and doing it by hand means a list of steps that is easy to get wrong. If the new version is broken, visitors see an error page until someone fixes it.

Shipyard does those steps automatically. Think of a restaurant changing its menu: the kitchen cooks and tastes the new dish while the old one is still being served. If the new dish is good, the waiters switch to it. If it isn't, it never leaves the kitchen, and guests don't notice anything.

- When a developer saves a new version to GitHub, Shipyard picks it up and prepares it.
- It tests that the new version responds before any visitor is sent to it.
- If the new version is broken, the old one stays online.
- If a problem only shows up later, one click brings the previous version back.

I built it to learn how platforms like Heroku, Render and Vercel work on the inside.

## How it works

```mermaid
flowchart LR
    push[git push] --> hook[GitHub webhook]
    hook -->|signature checked| queue[(Job queue)]
    queue --> build[Fetch commit and<br>build Docker image]
    build --> start[Start new container<br>next to the old one]
    start --> health{Healthy?}
    health -->|yes| switch[Traefik sends<br>traffic to it]
    switch --> stop[Stop the old container]
    health -->|no| keep[Remove it, the old<br>version keeps running]
```

1. GitHub calls a webhook, and Shipyard checks its HMAC signature. The "Deploy now" button starts the same process.
2. The deploy goes into a queue. Each app runs one deploy at a time.
3. Shipyard fetches the exact commit that was pushed. It uses the repo's Dockerfile, or writes one for Node, Python and static sites.
4. The build log is stored and streamed to the dashboard while the image builds.
5. The new container starts next to the old one. Docker calls its health check, and Traefik (the reverse proxy that maps `shop.localhost` to a container) ignores it until that passes.
6. Traffic moves to the new container, and the old one stops after finishing its open requests.

A rollback takes the same path with an image that already exists, so there is nothing to build.

## Stack

- **Server:** Node.js, Express, dockerode, BullMQ, Socket.io
- **Data:** PostgreSQL, Redis
- **Routing:** Traefik
- **Dashboard:** React, Vite
- **Tests:** Vitest, autocannon, GitHub Actions

## Run it

You need [Docker](https://docs.docker.com/get-started/get-docker/) and Node.js 22. Everything runs on your own machine and is free.

```sh
git clone https://github.com/vrajSpatel/Shipyard.git
cd Shipyard
npm install
npm run setup
docker compose up -d --build
```

Open http://localhost:4000 and create an app from a public GitHub repo. [samples/](samples) has an Express, a FastAPI and a static site to try. Copy one into a repo of its own first, because Shipyard builds from the root of a repo.

If port 80 is taken, change `HTTP_PORT` in `.env`.

### Deploy on every push

GitHub can't reach your laptop, so use [smee.io](https://smee.io), which is free, to pass the webhooks on:

1. Click "Start a new channel" on smee.io and copy the URL.
2. Run `npx smee-client -u <smee url> -t http://localhost:4000/webhooks/github`
3. In your app's repo on GitHub, go to Settings > Webhooks > Add webhook. Paste the smee URL, choose `application/json`, and use `WEBHOOK_SECRET` from `.env` as the secret.

### What your app needs

- It listens on the port in the `PORT` environment variable, on all interfaces. With your own Dockerfile, `EXPOSE` the port.
- It has a route that returns 200 when it's ready. The default is `/health`. Static sites get one automatically.
- With your own Dockerfile, the image includes `wget`, `curl`, `node` or `python` for the health check.

## Tests

```sh
npm test                  # unit tests
npm run test:integration  # deploys the sample apps, needs the platform running
npm run test:load         # redeploys an app 5 times under load
```

The integration tests deploy real containers, including versions that crash or fail their health check, and confirm that the old version keeps serving.

## Results

- 0 of 16,587 requests failed while an app was redeployed 5 times and rolled back once under constant load.
- All 33 unit tests and 8 integration tests pass.

[METRICS.md](METRICS.md) has the commands, the environment and the timings.

## Limits

- The dashboard has no login, so it only listens on `127.0.0.1`.
- Shipyard controls Docker on the machine it runs on. Only deploy code you trust.
- Only public repos work.

## What I'd build next

- Preview deploys for pull requests
- CPU and memory graphs for each app
- A command line tool for deploys, logs and rollbacks
- Cleanup of old images
