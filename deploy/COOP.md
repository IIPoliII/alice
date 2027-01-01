# Co-op Worker

[`coop.toml`](coop.toml) serves the browser player and relays co-op games between two machines. Each invite code is a room in its own Durable Object, which forwards packets and stores nothing. Players bring their own game files, and none are uploaded.

It has only been run locally. Nothing in this repository deploys it.

## Run it locally

Build the web player, then install Wrangler once:

```sh
npm install --prefix build/wrangler wrangler
build/wrangler/node_modules/.bin/wrangler dev --config deploy/coop.toml --local --port 8083
```

Test the room rules against the local relay, then against the Worker:

```sh
just coop-test
COOP_URL=http://127.0.0.1:8083/ just coop-test
```

## Before deploying

The configuration has no public address: `workers_dev` and `preview_urls` are off and it has no route. To publish it, put a [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/) policy on a custom domain, then add that domain as a route. Both players must pass the policy. Without one, anyone with the address can open rooms on your account.

## Cost

A game sends the relay about 50 messages a second: 30 from the guest and 20 from the host. Cloudflare counts 20 incoming WebSocket messages as one Durable Object request and does not charge for outgoing ones. The free plan's 100,000 requests a day therefore last about 11 hours of play, shared by all rooms. Check the current [limits and prices](https://developers.cloudflare.com/durable-objects/platform/pricing/) first.
