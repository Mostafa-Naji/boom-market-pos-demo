# Boom Market POS

A local checkout demo for a supermarket that accepts US dollars and Lebanese pounds. Ring up a basket, switch currencies, and inspect the saved receipt without connecting to a cloud service.

**TypeScript · Node.js 24 · SQLite · No npm dependencies**

## Run the register

With Node.js 24 installed, run these commands in the repository directory.

```sh
node --test register.test.ts
node server.ts
```

Open [127.0.0.1:4173](http://127.0.0.1:4173). Use the numeric address because the server checks the request origin.

## Try a sale

1. Select **Sourdough** twice. The total is **$4.50**.
2. Switch to **LBP**. The register shows **402,750 LBP** at the demo rate of 89,500 LBP per dollar.
3. Complete the sale, then expand the receipt under **Today**. Reload the page to check that the receipt and stock count persisted.

Prices, stock and the exchange rate are fictional. The register creates a local `demo.sqlite` file in the working directory. Set `DEMO_DB` to a different file path to start another register. Use `:memory:` for a disposable run.

## What happens at checkout

```mermaid
flowchart TD
  A[Validate basket] --> B{Receipt key used?}
  B -->|Same request| C[Return existing receipt]
  B -->|Different request| D[Reject conflict]
  B -->|New key| E[Allocate unexpired stock]
  E -->|Shortage| F[Roll back all lines]
  E -->|Available| G[Save receipt and commit stock]
```

- The server reads catalog prices from SQLite. It totals integer cents and rounds the full invoice once when converting to pounds.
- The earliest expiring batches sell first. Undated stock comes last. Trading days use the Beirut time zone.
- A single write transaction holds the stock changes and receipt. A retry with the same request key returns the original sale.

[Register logic](register.ts) · [HTTP interface](server.ts) · [Regression tests](register.test.ts)

## Scope

I adapted the currency and stock allocation rules from my desktop POS for this standalone edition. It uses a small web interface and synthetic stock. The commercial build's account management, cloud replication, customer records, payment hardware and private deployment configuration are excluded. Keep this single-user demo on loopback.
